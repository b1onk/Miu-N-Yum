import 'server-only';
// Luôn ghi vào database thật, kể cả khi đang chạy request của tài khoản trải nghiệm
import { realExecute as execute, realQuery as query, type RowDataPacket } from './db';

/* Giới hạn số lần thử, lưu trong bảng rate_limits để dùng chung cho mọi instance serverless
 * (bộ nhớ trong 1 instance sẽ mất khi cold start và không chia sẻ giữa các instance).
 * Đếm theo cửa sổ cố định: trong windowMs được tối đa `limit` lần.
 *
 * QUAN TRỌNG: luôn TĂNG bộ đếm trước rồi mới đọc lại. Nếu kiểm tra trước, tăng sau thì hàng trăm request
 * song song đều thấy bộ đếm còn thấp và cùng lọt qua giới hạn. */

export interface Rule { key: string; limit: number; windowMs: number }

/** Thêm 1 lần cho mọi rule trong 1 câu lệnh (nguyên tử trên từng dòng). */
async function hit(rules: Rule[]): Promise<void> {
  const now = Date.now();
  // Hết cửa sổ cũ → đếm lại từ 1. (Vế phải dùng giá trị reset_at CŨ vì hits được gán trước.)
  await execute(
    `INSERT INTO rate_limits (k, hits, reset_at) VALUES ?
     ON DUPLICATE KEY UPDATE hits = IF(reset_at <= ?, 1, hits + 1),
                             reset_at = IF(reset_at <= ?, VALUES(reset_at), reset_at)`,
    [rules.map((r) => [r.key, 1, now + r.windowMs]), now, now]);
  // Thỉnh thoảng dọn các dòng đã hết hạn
  if (Math.random() < 0.02) await execute('DELETE FROM rate_limits WHERE reset_at <= ?', [now]).catch(() => {});
}

/** Số giây phải chờ, 0 nếu còn được thử. over() quyết định bộ đếm hiện tại đã quá giới hạn chưa. */
async function waitFor(rules: Rule[], over: (hits: number, limit: number) => boolean): Promise<number> {
  if (!rules.length) return 0;
  const now = Date.now();
  const rows = await query<RowDataPacket>(
    'SELECT k, hits, reset_at FROM rate_limits WHERE k IN (?) AND reset_at > ?', [rules.map((r) => r.key), now]);
  let wait = 0;
  for (const row of rows) {
    const rule = rules.find((r) => r.key.toLowerCase() === String(row.k).toLowerCase());
    if (rule && over(Number(row.hits), rule.limit)) wait = Math.max(wait, Math.ceil((Number(row.reset_at) - now) / 1000), 1);
  }
  return wait;
}

/** Dùng 1 lượt. Trả về 0 nếu được phép, ngược lại là số giây phải chờ.
 *  Đã bị chặn từ trước thì không tăng bộ đếm nữa, để 1 IP bị chặn không làm khoá luôn cả tài khoản. */
export async function consume(rules: Rule[]): Promise<number> {
  const blocked = await waitFor(rules, (hits, limit) => hits >= limit);
  if (blocked) return blocked;
  await hit(rules);
  return waitFor(rules, (hits, limit) => hits > limit);
}

/** Trả lại 1 lượt (thao tác thành công nên không tính là lần thử sai). */
export async function refund(rules: Rule[]): Promise<void> {
  if (!rules.length) return;
  await execute('UPDATE rate_limits SET hits = IF(hits > 0, hits - 1, 0) WHERE k IN (?)', [rules.map((r) => r.key)]);
}

export function waitText(sec: number): string {
  return sec >= 60 ? `${Math.ceil(sec / 60)} phút` : `${sec} giây`;
}
