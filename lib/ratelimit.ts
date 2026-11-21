import 'server-only';
import { execute, query, type RowDataPacket } from './db';

/* Giới hạn số lần thử, lưu trong bảng rate_limits để dùng chung cho mọi instance serverless
 * (bộ nhớ trong 1 instance sẽ mất khi cold start và không chia sẻ giữa các instance).
 * Đếm theo cửa sổ cố định: trong windowMs được tối đa `limit` lần. */

export interface Rule { key: string; limit: number; windowMs: number }

/** Thêm 1 lần cho mỗi rule. */
export async function hit(rules: Rule[]): Promise<void> {
  const now = Date.now();
  for (const r of rules) {
    // Hết cửa sổ cũ → đếm lại từ 1. (Vế phải dùng giá trị reset_at CŨ vì hits được gán trước.)
    await execute(
      `INSERT INTO rate_limits (k, hits, reset_at) VALUES (?, 1, ?)
       ON DUPLICATE KEY UPDATE hits = IF(reset_at <= ?, 1, hits + 1),
                               reset_at = IF(reset_at <= ?, ?, reset_at)`,
      [r.key, now + r.windowMs, now, now, now + r.windowMs]);
  }
  // Thỉnh thoảng dọn các dòng đã hết hạn
  if (Math.random() < 0.02) await execute('DELETE FROM rate_limits WHERE reset_at <= ?', [now]).catch(() => {});
}

/** Số giây phải chờ nếu có rule đã chạm giới hạn, 0 nếu còn được thử. */
export async function blockedFor(rules: Rule[]): Promise<number> {
  if (!rules.length) return 0;
  const now = Date.now();
  const rows = await query<RowDataPacket>(
    'SELECT k, hits, reset_at FROM rate_limits WHERE k IN (?) AND reset_at > ?', [rules.map((r) => r.key), now]);
  let wait = 0;
  for (const row of rows) {
    const rule = rules.find((r) => r.key === row.k);
    if (rule && Number(row.hits) >= rule.limit) wait = Math.max(wait, Math.ceil((Number(row.reset_at) - now) / 1000));
  }
  return wait;
}

/** Kiểm tra rồi tính luôn lần này (dùng cho thao tác tốn tiền/quota như hỏi AI). */
export async function consume(rules: Rule[]): Promise<number> {
  const wait = await blockedFor(rules);
  if (wait) return wait;
  await hit(rules);
  return 0;
}

export async function reset(keys: string[]): Promise<void> {
  if (keys.length) await execute('DELETE FROM rate_limits WHERE k IN (?)', [keys]);
}

export function waitText(sec: number): string {
  return sec >= 60 ? `${Math.ceil(sec / 60)} phút` : `${sec} giây`;
}
