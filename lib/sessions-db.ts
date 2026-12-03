import 'server-only';
import { randomBytes } from 'node:crypto';
import { execute, query, type RowDataPacket } from './db';
import { SESSION_MAX_AGE, signSession } from './session';
import type { Role } from './types';

/* Phiên đăng nhập phía máy chủ. JWT chỉ là "thẻ"; thẻ còn dùng được khi còn dòng tương ứng trong bảng sessions. */

export interface LiveUser { tv: number; role: Role }

/** Nhớ kết quả kiểm tra phiên trong thời gian ngắn cho các request CHỈ ĐỌC thông thường, để không phải
 *  query thêm cho mỗi request. Thao tác ghi và dữ liệu nhạy cảm luôn đọc lại DB (fresh = true). */
const TTL = 10_000;
const seen = new Map<string, LiveUser & { at: number; uid: number }>();

/** Hết hạn khi không dùng (I-03): bỏ máy (máy dùng chung ở quầy) quá thời gian này thì phải đăng nhập lại.
 *  sessions.expires_at là hạn "không hoạt động", được dời tới mỗi khi phiên còn được dùng.
 *  Hạn tuyệt đối vẫn là SESSION_MAX_AGE (7 ngày, nằm trong JWT). Đổi bằng SESSION_IDLE_HOURS. */
export const SESSION_IDLE_MS = (() => {
  const h = Number(process.env.SESSION_IDLE_HOURS);
  return (Number.isFinite(h) && h > 0 ? Math.min(h, SESSION_MAX_AGE / 3600) : 48) * 3_600_000;
})();
/** Chỉ ghi lại hạn khi đã trôi qua ít nhất chừng này, để không UPDATE ở mọi request. */
const TOUCH_MS = Math.min(15 * 60_000, SESSION_IDLE_MS / 4);

export async function liveSession(uid: number, tv: number, sid: string, fresh: boolean): Promise<LiveUser | null> {
  const c = seen.get(sid);
  if (!fresh && c && c.uid === uid && c.tv === tv && Date.now() - c.at < TTL) return c;
  // Không có trong cache hoặc cache không khớp → hỏi DB (không bao giờ từ chối chỉ dựa vào cache cũ)
  const now = Date.now();
  const [row] = await query<RowDataPacket>(
    `SELECT u.token_version, u.role, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.user_id = ? AND s.expires_at > ?`, [sid, uid, now]);
  if (!row || Number(row.token_version) !== tv) {
    seen.delete(sid);
    return null;
  }
  if (Number(row.expires_at) - now < SESSION_IDLE_MS - TOUCH_MS) {
    await execute('UPDATE sessions SET expires_at = ? WHERE id = ?', [now + SESSION_IDLE_MS, sid]).catch(() => {});
  }
  const live = { tv, role: (row.role === 'owner' ? 'owner' : 'staff') as Role, uid, at: Date.now() };
  if (seen.size > 500) seen.clear();
  seen.set(sid, live);
  return live;
}

export async function createSession(u: { uid: number; username: string; name: string; tv: number }): Promise<string> {
  const sid = randomBytes(24).toString('base64url');
  await execute('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)',
    [sid, u.uid, Date.now() + SESSION_IDLE_MS]);
  if (Math.random() < 0.1) await execute('DELETE FROM sessions WHERE expires_at <= ?', [Date.now()]).catch(() => {});
  return signSession({ ...u, sid });
}

export async function revokeSession(sid: string): Promise<void> {
  seen.delete(sid);
  await execute('DELETE FROM sessions WHERE id = ?', [sid]);
}

export async function revokeAllSessions(uid: number): Promise<void> {
  for (const [k, v] of seen) if (v.uid === uid) seen.delete(k);
  await execute('DELETE FROM sessions WHERE user_id = ?', [uid]);
}
