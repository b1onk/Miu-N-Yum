import 'server-only';
import { createHash } from 'node:crypto';
// Luôn ghi vào database thật, kể cả khi đang chạy request của tài khoản trải nghiệm
import { realExecute as execute, realQuery as query, type RowDataPacket } from './db';

/* Giới hạn số lần thử, lưu trong bảng rate_limits để dùng chung cho mọi instance serverless
 * (bộ nhớ trong 1 instance sẽ mất khi cold start và không chia sẻ giữa các instance).
 * Đếm theo cửa sổ cố định: trong windowMs được tối đa `limit` lần.
 *
 * QUAN TRỌNG: luôn TĂNG bộ đếm trước rồi mới đọc lại. Nếu kiểm tra trước, tăng sau thì hàng trăm request
 * song song đều thấy bộ đếm còn thấp và cùng lọt qua giới hạn. */

export interface Rule { key: string; limit: number; windowMs: number }

/** Key lưu trong DB = SHA-256 (hex) của key gốc.
 *  Cột rate_limits.k dùng collation utf8mb4_unicode_ci: "login:u:pt_ówner" và "login:u:pt_owner" bị coi là TRÙNG
 *  (bỏ dấu, bỏ hoa/thường) nhưng giá trị đọc lại khác chuỗi gốc → dòng bị bỏ qua và giới hạn mất tác dụng.
 *  Băm ra chuỗi hex ASCII thì mỗi key gốc ứng đúng 1 dòng, collation nào cũng vậy. */
export const dbKey = (key: string) => 'h:' + createHash('sha256').update(key).digest('hex');

/** Thêm 1 lần cho mọi rule trong 1 câu lệnh (nguyên tử trên từng dòng). */
async function hit(rules: Rule[]): Promise<void> {
  const now = Date.now();
  // Hết cửa sổ cũ → đếm lại từ 1. (Vế phải dùng giá trị reset_at CŨ vì hits được gán trước.)
  await execute(
    `INSERT INTO rate_limits (k, hits, reset_at) VALUES ?
     ON DUPLICATE KEY UPDATE hits = IF(reset_at <= ?, 1, hits + 1),
                             reset_at = IF(reset_at <= ?, VALUES(reset_at), reset_at)`,
    [rules.map((r) => [dbKey(r.key), 1, now + r.windowMs]), now, now]);
  // Thỉnh thoảng dọn các dòng đã hết hạn
  if (Math.random() < 0.02) await execute('DELETE FROM rate_limits WHERE reset_at <= ?', [now]).catch(() => {});
}

/** Số giây phải chờ, 0 nếu còn được thử. over() quyết định bộ đếm hiện tại đã quá giới hạn chưa. */
async function waitFor(rules: Rule[], over: (hits: number, limit: number) => boolean): Promise<number> {
  if (!rules.length) return 0;
  const now = Date.now();
  const byKey = new Map(rules.map((r) => [dbKey(r.key), r]));
  const rows = await query<RowDataPacket>(
    'SELECT k, hits, reset_at FROM rate_limits WHERE k IN (?) AND reset_at > ?', [[...byKey.keys()], now]);
  let wait = 0;
  for (const row of rows) {
    const rule = byKey.get(String(row.k));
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

/** Ghi nhớ 1 key trong windowMs (vd. "IP này từng đăng nhập đúng tài khoản này"). */
export async function remember(key: string, windowMs: number): Promise<void> {
  const now = Date.now();
  await execute('INSERT INTO rate_limits (k, hits, reset_at) VALUES (?, 1, ?) ON DUPLICATE KEY UPDATE hits = 1, reset_at = VALUES(reset_at)',
    [dbKey(key), now + windowMs]);
}
export async function remembered(key: string): Promise<boolean> {
  const rows = await query<RowDataPacket>('SELECT 1 FROM rate_limits WHERE k = ? AND reset_at > ?', [dbKey(key), Date.now()]);
  return rows.length > 0;
}

/** Cộng dồn một lượng (vd. số tiền) vào bộ đếm của rule, nguyên tử: cộng trước rồi đọc lại.
 *  Tổng mới vượt rule.limit thì trả lại phần vừa cộng và trả về false. */
export async function consumeAmount(rule: Rule, amount: number): Promise<boolean> {
  const n = Math.max(0, Math.ceil(amount));
  if (!n) return true;
  const now = Date.now();
  const k = dbKey(rule.key);
  await execute(
    `INSERT INTO rate_limits (k, hits, reset_at) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE hits = IF(reset_at <= ?, VALUES(hits), hits + VALUES(hits)),
                             reset_at = IF(reset_at <= ?, VALUES(reset_at), reset_at)`,
    [k, n, now + rule.windowMs, now, now]);
  const [row] = await query<RowDataPacket>('SELECT hits FROM rate_limits WHERE k = ? AND reset_at > ?', [k, now]);
  if (row && Number(row.hits) > rule.limit) {
    await execute('UPDATE rate_limits SET hits = IF(hits > ?, hits - ?, 0) WHERE k = ?', [n, n, k]);
    return false;
  }
  return true;
}

/** Trả lại 1 lượt (thao tác thành công nên không tính là lần thử sai). */
export async function refund(rules: Rule[]): Promise<void> {
  if (!rules.length) return;
  await execute('UPDATE rate_limits SET hits = IF(hits > 0, hits - 1, 0) WHERE k IN (?)', [rules.map((r) => dbKey(r.key))]);
}

export function waitText(sec: number): string {
  return sec >= 60 ? `${Math.ceil(sec / 60)} phút` : `${sec} giây`;
}
