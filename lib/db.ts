import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';
import { isLocalDb, sslConfig } from './ssl';
import mysql, { type Pool, type PoolConnection, type RowDataPacket, type ResultSetHeader } from 'mysql2/promise';

export const TIMEZONE = process.env.DB_TIMEZONE || '+07:00';

declare global {
  // Giữ 1 pool duy nhất khi hot-reload (dev) và giữa các lần gọi trong cùng 1 function (Netlify)
  var __miuPool: Pool | undefined;
  var __miuPoolKey: string | undefined;
  var __miuGuestPool: Pool | undefined;
  var __miuGuestPoolKey: string | undefined;
}

// Đổi .env khi đang chạy dev thì tạo pool mới thay vì giữ kết nối cũ
const poolKey = () =>
  [process.env.DB_HOST, process.env.DB_PORT, process.env.DB_USER, process.env.DB_PASSWORD,
    process.env.DB_NAME, process.env.DB_SSL, process.env.DB_SSL_CA].join('|');

function createPool(): Pool {
  // Máy dev không được dùng database thật: 1 thao tác thử (tạo đơn, npm run transfer:test…) là ghi thẳng vào dữ liệu quán
  // (xem db/app-user.sql). Chặn hẳn; chỉ chạy khi đặt ALLOW_REMOTE_DB=1 (vd. cần xem nhanh dữ liệu thật, biết mình đang làm gì).
  if (process.env.NODE_ENV !== 'production' && !isLocalDb() && !/dev|test/i.test(process.env.DB_NAME || '')) {
    const where = `${process.env.DB_HOST}/${process.env.DB_NAME || 'miunyum'}`;
    if (process.env.ALLOW_REMOTE_DB !== '1') {
      throw new Error(`Đang chạy dev trên database thật (${where}). Hãy dùng database riêng (vd. DB_NAME=miunyum_dev, xem db/app-user.sql) `
        + 'hoặc đặt ALLOW_REMOTE_DB=1 nếu thật sự muốn.');
    }
    console.warn(`⚠ ĐANG CHẠY DEV TRÊN DATABASE THẬT (${where}) vì ALLOW_REMOTE_DB=1.`);
  }
  if (/(^|\.)root$/i.test(process.env.DB_USER || '') && !isLocalDb()) {
    console.warn('⚠ App đang kết nối bằng tài khoản root. Hãy tạo tài khoản ít quyền theo db/app-user.sql.');
  }
  const pool = mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'miunyum',
    // Serverless: mỗi instance chỉ cần vài kết nối
    connectionLimit: Number(process.env.DB_POOL_SIZE || 3),
    maxIdle: 1,
    idleTimeout: 30_000,
    enableKeepAlive: true,
    dateStrings: true,
    decimalNumbers: true,
    supportBigNumbers: true,
    charset: 'utf8mb4',
    ssl: sslConfig(),
  });
  pool.pool.on('connection', (conn) => {
    conn.query(`SET time_zone = ${mysql.escape(TIMEZONE)}`);
  });
  return pool;
}

export function db(): Pool {
  const key = poolKey();
  if (!globalThis.__miuPool || globalThis.__miuPoolKey !== key) {
    globalThis.__miuPool?.end().catch(() => {});
    globalThis.__miuPool = createPool();
    globalThis.__miuPoolKey = key;
  }
  return globalThis.__miuPool;
}

/* ---------- Tài khoản trải nghiệm ----------
 * Mỗi phiên trải nghiệm có một database MySQL tạm riêng (lib/guest/provision.ts), không dùng chung database của quán.
 * Trong lúc chạy request của khách (withAuth → runInGuestDb), mọi query()/execute()/transaction() đi vào database đó
 * qua pool riêng (GUEST_DB_*: nên là tài khoản MySQL chỉ có quyền trên các database tạm, xem db/app-user.sql).
 * Chỉ realQuery()/realExecute() (giới hạn lượt, hạn mức AI) đi tới database thật. */
const guestEnv = (k: string) => process.env[`GUEST_DB_${k}`] || process.env[`DB_${k}`];

export function guestConnOptions() {
  return {
    host: guestEnv('HOST') || '127.0.0.1',
    port: Number(guestEnv('PORT') || 3306),
    user: guestEnv('USER') || 'root',
    password: guestEnv('PASSWORD') || '',
    dateStrings: true as const,
    decimalNumbers: true,
    supportBigNumbers: true,
    charset: 'utf8mb4',
    ssl: sslConfig(),
  };
}

function guestPool(): Pool {
  const key = JSON.stringify(guestConnOptions());
  if (!globalThis.__miuGuestPool || globalThis.__miuGuestPoolKey !== key) {
    globalThis.__miuGuestPool?.end().catch(() => {});
    const pool = mysql.createPool({ ...guestConnOptions(), connectionLimit: Number(process.env.DB_POOL_SIZE || 3), maxIdle: 1,
      idleTimeout: 30_000, enableKeepAlive: true });
    pool.pool.on('connection', (conn) => { conn.query(`SET time_zone = ${mysql.escape(TIMEZONE)}`); });
    globalThis.__miuGuestPool = pool;
    globalThis.__miuGuestPoolKey = key;
  }
  return globalThis.__miuGuestPool;
}

interface GuestCtx { database: string; conn?: Promise<PoolConnection> }
const guestStore = new AsyncLocalStorage<GuestCtx>();
export const inGuestDb = () => !!guestStore.getStore();

async function guestConn(database: string): Promise<PoolConnection> {
  const conn = await guestPool().getConnection();
  try {
    await conn.query(`USE ${mysql.escapeId(database)}`);
  } catch (err) {
    conn.release();
    throw err;
  }
  return conn;
}

/** Chạy fn với mọi query trỏ vào database tạm `database`; 1 kết nối dùng chung cho cả request, trả lại khi xong. */
export async function runInGuestDb<T>(database: string, fn: () => Promise<T>): Promise<T> {
  const ctx: GuestCtx = { database };
  try {
    return await guestStore.run(ctx, fn);
  } finally {
    if (ctx.conn) (await ctx.conn.catch(() => null))?.release();
  }
}

function guestShared(ctx: GuestCtx): Promise<PoolConnection> {
  ctx.conn ??= guestConn(ctx.database);
  return ctx.conn;
}

export async function query<T extends RowDataPacket>(sql: string, params: unknown[] = []): Promise<T[]> {
  const g = guestStore.getStore();
  if (g) return (await (await guestShared(g)).query<T[]>(sql, params))[0];
  return realQuery<T>(sql, params);
}

export async function execute(sql: string, params: unknown[] = []): Promise<ResultSetHeader> {
  const g = guestStore.getStore();
  if (g) return (await (await guestShared(g)).query<ResultSetHeader>(sql, params))[0];
  return realExecute(sql, params);
}

/** Luôn dùng database thật, kể cả trong request của khách trải nghiệm. */
export async function realQuery<T extends RowDataPacket>(sql: string, params: unknown[] = []): Promise<T[]> {
  const [rows] = await db().query<T[]>(sql, params);
  return rows;
}

export async function realExecute(sql: string, params: unknown[] = []): Promise<ResultSetHeader> {
  const [res] = await db().query<ResultSetHeader>(sql, params);
  return res;
}

export async function transaction<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const g = guestStore.getStore();
  // Giao dịch dùng kết nối riêng: query song song khác trong cùng request không lẫn vào giao dịch
  const conn = g ? await guestConn(g.database) : await db().getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export type { RowDataPacket, PoolConnection };
