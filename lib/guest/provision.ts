import 'server-only';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import mysql from 'mysql2/promise';
import { ApiError } from '../api';
import { TIMEZONE, guestConnOptions } from '../db';
import { generate } from '../demo-data';
import { GUEST_NAME, GUEST_UID, GUEST_USERNAME } from './account';
import { guestDbExpiry, guestDbName, guestLike, newGuestSid } from './names';

/* Tạo / xoá database tạm của tài khoản trải nghiệm.
 *  - Bấm "Trải nghiệm" → tạo database riêng, nạp db/schema.sql + dữ liệu mẫu (~6.000 dòng, vài trăm KB).
 *  - Đăng xuất → xoá ngay. Đóng trang / bỏ đó → hết hạn sau GUEST_SESSION_HOURS giờ và bị dọn ở lần dọn kế tiếp
 *    (mỗi lần có người bấm "Trải nghiệm" và thỉnh thoảng trong lúc khách dùng app).
 *  - Tối đa GUEST_MAX_ACTIVE database cùng lúc (mặc định 20) → database không phình ra dù nhiều người bấm. */

const maxActive = () => Math.max(1, Math.floor(Number(process.env.GUEST_MAX_ACTIVE)) || 20);

async function connect(multipleStatements = false) {
  const conn = await mysql.createConnection({ ...guestConnOptions(), multipleStatements });
  await conn.query('SET time_zone = ?', [TIMEZONE]);
  return conn;
}

async function listGuestDbs(conn: mysql.Connection): Promise<{ name: string; expires: number }[]> {
  const [rows] = await conn.query<mysql.RowDataPacket[]>('SHOW DATABASES LIKE ?', [guestLike()]);
  return rows.map((r) => String(Object.values(r)[0]))
    .map((name) => ({ name, expires: guestDbExpiry(name) ?? NaN }))
    .filter((d) => Number.isFinite(d.expires));
}

/** Xoá các database tạm đã hết hạn. Trả về số database còn hiệu lực. */
async function sweepWith(conn: mysql.Connection): Promise<number> {
  const now = Date.now();
  const all = await listGuestDbs(conn);
  for (const d of all.filter((x) => x.expires <= now).slice(0, 30)) {
    await conn.query(`DROP DATABASE IF EXISTS ${mysql.escapeId(d.name)}`).catch((e) => console.error('Không xoá được', d.name, e));
  }
  return all.filter((x) => x.expires > now).length;
}

export async function sweepGuestDbs(): Promise<void> {
  const conn = await connect();
  try { await sweepWith(conn); } finally { await conn.end(); }
}

const schemaSql = () => readFileSync(join(process.cwd(), 'db', 'schema.sql'), 'utf8');

/** Tạo database tạm + dữ liệu mẫu cho một phiên mới, hết hạn lúc expiresAt (ms). Trả về sid của phiên. */
export async function createGuestDb(expiresAt: number): Promise<string> {
  const sid = newGuestSid(expiresAt, randomBytes(10).toString('hex'));
  const name = guestDbName(sid)!;
  const conn = await connect(true);
  try {
    if (await sweepWith(conn) >= maxActive()) {
      throw new ApiError(503, 'Đang có nhiều người trải nghiệm cùng lúc. Bạn thử lại sau ít phút nhé.');
    }
    await conn.query(`CREATE DATABASE ${mysql.escapeId(name)} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    try {
      await conn.query(`USE ${mysql.escapeId(name)}`);
      await conn.query(schemaSql());
      await seed(conn);
    } catch (err) {
      await conn.query(`DROP DATABASE IF EXISTS ${mysql.escapeId(name)}`).catch(() => {});
      throw err;
    }
    return sid;
  } finally {
    await conn.end();
  }
}

/** Xoá database tạm của phiên (đăng xuất). */
export async function dropGuestDb(sid: string): Promise<void> {
  const name = guestDbName(sid);
  if (!name) return;
  const conn = await connect();
  try { await conn.query(`DROP DATABASE IF EXISTS ${mysql.escapeId(name)}`); } finally { await conn.end(); }
}

/** Dữ liệu khởi đầu: bộ dữ liệu mẫu 200 ngày (như npm run db:seed) + vài đơn đang làm hôm nay. */
async function seed(conn: mysql.Connection): Promise<void> {
  const { tables } = generate();
  for (const [t, cols, rows] of tables) {
    for (let i = 0; i < rows.length; i += 500) await conn.query(`INSERT INTO ${t} (${cols}) VALUES ?`, [rows.slice(i, i + 500)]);
  }
  await conn.query("INSERT INTO users (id, username, password_hash, display_name, role) VALUES (?, ?, '', ?, 'owner')",
    [GUEST_UID, GUEST_USERNAME, GUEST_NAME]);
  await conn.query("UPDATE orders SET status = 'done', paid_at = created_at, paid_amount = total");
  // 3 đơn mới nhất: đang chờ / đang làm / đang giao, chưa trả tiền → trang Đơn hàng, Giao hàng có việc để thử
  const [latest] = await conn.query<mysql.RowDataPacket[]>('SELECT id FROM orders ORDER BY created_at DESC, id DESC LIMIT 3');
  const status = ['new', 'cooking', 'shipping'];
  for (const [i, r] of latest.entries()) {
    await conn.query("UPDATE orders SET status = ?, paid_at = NULL, paid_amount = 0, paid_method = '' WHERE id = ?", [status[i], r.id]);
  }
}
