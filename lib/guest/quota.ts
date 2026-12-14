import 'server-only';
import { realExecute, realQuery, type RowDataPacket } from '../db';
import { ApiError } from '../api';
import { guestContact } from './names';

/* Hạn mức AI của tài khoản trải nghiệm, đếm bằng TOKEN (không phải số câu hỏi), lưu trong bảng rate_limits
 * của database thật (không phải database tạm của khách) nên mở phiên trải nghiệm mới cũng không reset được.
 * Ba mức, mức nào hết trước thì dừng:
 *  - mỗi phiên đăng nhập:          GUEST_AI_TOKENS          (mặc định 2.500 token ≈ 2–4 câu)
 *  - mỗi IP trong 24 giờ:          GUEST_AI_TOKENS_PER_IP   (mặc định 5.000)
 *  - tất cả khách trong 24 giờ:    GUEST_AI_TOKENS_PER_DAY  (mặc định 40.000) — bảo vệ hạn mức của quán
 * Mỗi câu hỏi cũng bị giới hạn: câu hỏi ≤ 150 ký tự, dữ liệu gửi kèm ít hơn, câu trả lời ≤ GUEST_AI_MAX_TOKENS. */

const DAY = 24 * 3600_000;
const envInt = (k: string, d: number) => {
  const n = Math.floor(Number(process.env[k]));
  return Number.isFinite(n) && n >= 0 ? n : d;
};

export const GUEST_AI = {
  /** Câu hỏi tối đa bao nhiêu ký tự. */
  maxQuestion: 150,
  /** Ngữ cảnh RAG gửi kèm (ký tự) và số đoạn tối đa — tài khoản thật: 3.000 / 5. */
  contextBudget: 1200,
  maxDocs: 3,
  /** Token trả lời tối đa mỗi câu (model gpt-oss tính cả phần suy nghĩ nên được thêm). */
  maxTokens: () => envInt('GUEST_AI_MAX_TOKENS', 250),
};

/** Lời nhắn khi hết hạn mức: mời liên hệ để có tài khoản riêng. */
export const exhausted = (what = 'AI') =>
  `Đã hết lượt dùng ${what} của tài khoản trải nghiệm. Liên hệ ${guestContact()} để được tạo tài khoản riêng.`;

function rules(sid: string, ip: string) {
  return [
    { key: `guestai:s:${sid}`, limit: envInt('GUEST_AI_TOKENS', 2500) },
    { key: `guestai:ip:${ip.slice(0, 64)}`, limit: envInt('GUEST_AI_TOKENS_PER_IP', 5000) },
    { key: 'guestai:all', limit: envInt('GUEST_AI_TOKENS_PER_DAY', 40000) },
  ];
}

export interface GuestQuota { limit: number; used: number; left: number }

/** Số token còn lại = mức thấp nhất trong 3 mức. limit/used hiển thị theo mức của phiên. */
export async function guestQuota(sid: string, ip: string): Promise<GuestQuota> {
  const rs = rules(sid, ip);
  const rows = await realQuery<RowDataPacket>('SELECT k, hits FROM rate_limits WHERE k IN (?) AND reset_at > ?', [rs.map((r) => r.key), Date.now()]);
  const usedOf = (k: string) => Number(rows.find((r) => String(r.k) === k)?.hits ?? 0);
  const left = Math.max(0, Math.min(...rs.map((r) => r.limit - usedOf(r.key))));
  const session = rs[0];
  return { limit: session.limit, used: Math.min(session.limit, usedOf(session.key)), left };
}

/** Chặn trước khi gọi AI nếu đã hết. */
export async function assertGuestQuota(sid: string, ip: string): Promise<GuestQuota> {
  const q = await guestQuota(sid, ip);
  if (q.left <= 0) throw new ApiError(402, exhausted());
  return q;
}

/** Cộng (n > 0) hoặc trả lại (n < 0) token cho cả 3 mức, nguyên tử trên từng dòng. */
async function addTokens(sid: string, ip: string, n: number): Promise<void> {
  if (!n) return;
  const now = Date.now();
  const keys = rules(sid, ip).map((r) => r.key);
  if (n < 0) {
    // hits là INT UNSIGNED: "hits - x" âm là lỗi tràn số trên MySQL/TiDB → so sánh trước khi trừ
    await realExecute('UPDATE rate_limits SET hits = IF(hits > ?, hits - ?, 0) WHERE k IN (?) AND reset_at > ?', [-n, -n, keys, now]);
    return;
  }
  await realExecute(
    `INSERT INTO rate_limits (k, hits, reset_at) VALUES ?
     ON DUPLICATE KEY UPDATE hits = IF(reset_at <= ?, VALUES(hits), hits + VALUES(hits)),
                             reset_at = IF(reset_at <= ?, VALUES(reset_at), reset_at)`,
    [keys.map((k) => [k, n, now + DAY]), now, now]);
}

/** Giữ chỗ TRƯỚC khi gọi AI: cộng ngay số token tối đa câu này có thể tốn rồi mới đọc lại.
 *  (Kiểm rồi mới trừ sau khi AI trả lời thì nhiều câu gửi cùng lúc đều thấy còn hạn mức và cùng lọt.)
 *  Được đi tiếp nếu trước lần cộng này mức đó còn chưa hết → vượt tối đa 1 câu, kể cả khi gửi song song.
 *  Trả về số token đã giữ; gọi settleGuestTokens sau khi xong (kể cả khi lỗi). */
export async function reserveGuestTokens(sid: string, ip: string, tokens: number): Promise<number> {
  const n = Math.max(1, Math.ceil(tokens));
  await addTokens(sid, ip, n);
  const rs = rules(sid, ip);
  const rows = await realQuery<RowDataPacket>('SELECT k, hits FROM rate_limits WHERE k IN (?) AND reset_at > ?', [rs.map((r) => r.key), Date.now()]);
  const used = (k: string) => Number(rows.find((r) => String(r.k) === k)?.hits ?? 0);
  if (rs.some((r) => used(r.key) - n >= r.limit)) {
    await addTokens(sid, ip, -n);
    throw new ApiError(402, exhausted());
  }
  return n;
}

/** Chốt số token thật (usage nhà cung cấp AI trả về; 0 nếu lỗi) so với số đã giữ chỗ. */
export async function settleGuestTokens(sid: string, ip: string, reserved: number, used: number): Promise<void> {
  await addTokens(sid, ip, Math.max(0, Math.ceil(used)) - reserved);
}
