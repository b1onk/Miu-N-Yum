import 'server-only';
import { realExecute, realQuery, type RowDataPacket } from '../db';
import { ApiError } from '../api';

/* Hạn mức AI của tài khoản trải nghiệm, đếm bằng TOKEN (không phải số câu hỏi), lưu trong bảng rate_limits
 * của database thật nên khách xoá localStorage hay đăng nhập lại cũng không reset được.
 * Ba mức, mức nào hết trước thì dừng:
 *  - mỗi phiên đăng nhập:          GUEST_AI_TOKENS          (mặc định 6.000 token ≈ 5–8 câu)
 *  - mỗi IP trong 24 giờ:          GUEST_AI_TOKENS_PER_IP   (mặc định 15.000)
 *  - tất cả khách trong 24 giờ:    GUEST_AI_TOKENS_PER_DAY  (mặc định 150.000) — bảo vệ hạn mức của quán
 * Mỗi câu hỏi cũng bị giới hạn: câu hỏi ≤ 200 ký tự, dữ liệu gửi kèm ít hơn, câu trả lời ≤ GUEST_AI_MAX_TOKENS. */

const DAY = 24 * 3600_000;
const envInt = (k: string, d: number) => {
  const n = Math.floor(Number(process.env[k]));
  return Number.isFinite(n) && n >= 0 ? n : d;
};

export const GUEST_AI = {
  /** Câu hỏi tối đa bao nhiêu ký tự. */
  maxQuestion: 200,
  /** Ngữ cảnh RAG gửi kèm (ký tự) và số đoạn tối đa — tài khoản thật: 3.000 / 5. */
  contextBudget: 1500,
  maxDocs: 3,
  /** Token trả lời tối đa mỗi câu (model gpt-oss tính cả phần suy nghĩ nên được thêm). */
  maxTokens: () => envInt('GUEST_AI_MAX_TOKENS', 300),
};

export const EXHAUSTED = 'Đã hết lượt trải nghiệm.';

function rules(sid: string, ip: string) {
  return [
    { key: `guestai:s:${sid}`, limit: envInt('GUEST_AI_TOKENS', 6000) },
    { key: `guestai:ip:${ip.slice(0, 64)}`, limit: envInt('GUEST_AI_TOKENS_PER_IP', 15000) },
    { key: 'guestai:all', limit: envInt('GUEST_AI_TOKENS_PER_DAY', 150000) },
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
  if (q.left <= 0) throw new ApiError(402, EXHAUSTED);
  return q;
}

/** Trừ số token đã dùng (theo usage nhà cung cấp AI trả về). */
export async function spendGuestTokens(sid: string, ip: string, tokens: number): Promise<void> {
  const n = Math.max(0, Math.ceil(tokens));
  if (!n) return;
  const now = Date.now();
  await realExecute(
    `INSERT INTO rate_limits (k, hits, reset_at) VALUES ?
     ON DUPLICATE KEY UPDATE hits = IF(reset_at <= ?, VALUES(hits), hits + VALUES(hits)),
                             reset_at = IF(reset_at <= ?, VALUES(reset_at), reset_at)`,
    [rules(sid, ip).map((r) => [r.key, n, now + DAY]), now, now]);
}
