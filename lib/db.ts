import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';
import { isLocalDb, sslConfig } from './ssl';
import type { Sandbox } from './guest/sandbox';
import mysql, { type Pool, type PoolConnection, type RowDataPacket, type ResultSetHeader } from 'mysql2/promise';

export const TIMEZONE = process.env.DB_TIMEZONE || '+07:00';

declare global {
  // Giữ 1 pool duy nhất khi hot-reload (dev) và giữa các lần gọi trong cùng 1 function (Netlify)
  var __miuPool: Pool | undefined;
  var __miuPoolKey: string | undefined;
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
 * Trong lúc chạy request của khách trải nghiệm (app/api/guest), mọi query()/execute()/transaction()
 * chạy trên database SQLite tạm dựng từ localStorage của khách (lib/guest/sandbox.ts), không chạm MySQL.
 * Chỉ realQuery()/realExecute() (giới hạn lượt, lượt AI) đi thẳng tới database thật. */
const sandboxStore = new AsyncLocalStorage<Sandbox>();
export const runInSandbox = <T>(sb: Sandbox, fn: () => Promise<T>) => sandboxStore.run(sb, fn);
export const inSandbox = () => !!sandboxStore.getStore();

/** Kết nối giả giống PoolConnection (query trả [rows, fields]) cho code viết theo mysql2. */
function sandboxConn(sb: Sandbox): PoolConnection {
  const q = async (sql: string | { sql: string }, params?: unknown[]) =>
    [sb.run(typeof sql === 'string' ? sql : sql.sql, params ?? []), []];
  return { query: q, execute: q, beginTransaction: async () => sb.begin(), commit: async () => sb.commit(),
    rollback: async () => sb.rollback(), release: () => {} } as unknown as PoolConnection;
}

export async function query<T extends RowDataPacket>(sql: string, params: unknown[] = []): Promise<T[]> {
  const sb = sandboxStore.getStore();
  if (sb) return sb.run(sql, params) as T[];
  return realQuery<T>(sql, params);
}

export async function execute(sql: string, params: unknown[] = []): Promise<ResultSetHeader> {
  const sb = sandboxStore.getStore();
  if (sb) return sb.run(sql, params) as unknown as ResultSetHeader;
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
  const sb = sandboxStore.getStore();
  if (sb) {
    sb.begin();
    try {
      const result = await fn(sandboxConn(sb));
      sb.commit();
      return result;
    } catch (err) {
      sb.rollback();
      throw err;
    }
  }
  const conn = await db().getConnection();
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
