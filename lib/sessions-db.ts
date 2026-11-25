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

export async function liveSession(uid: number, tv: number, sid: string, fresh: boolean): Promise<LiveUser | null> {
  const c = seen.get(sid);
  if (!fresh && c && c.uid === uid && c.tv === tv && Date.now() - c.at < TTL) return c;
  // Không có trong cache hoặc cache không khớp → hỏi DB (không bao giờ từ chối chỉ dựa vào cache cũ)
  const [row] = await query<RowDataPacket>(
    `SELECT u.token_version, u.role FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.user_id = ? AND s.expires_at > ?`, [sid, uid, Date.now()]);
  if (!row || Number(row.token_version) !== tv) {
    seen.delete(sid);
    return null;
  }
  const live = { tv, role: (row.role === 'owner' ? 'owner' : 'staff') as Role, uid, at: Date.now() };
  if (seen.size > 500) seen.clear();
  seen.set(sid, live);
  return live;
}

export async function createSession(u: { uid: number; username: string; name: string; tv: number }): Promise<string> {
  const sid = randomBytes(24).toString('base64url');
  await execute('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)',
    [sid, u.uid, Date.now() + SESSION_MAX_AGE * 1000]);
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
