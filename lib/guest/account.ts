import 'server-only';
import { timingSafeEqual } from 'node:crypto';
import { generate } from '../demo-data';
import { Sandbox } from './sandbox';

/* Tài khoản trải nghiệm cho khách xem thử app:
 *  - Mặc định TẮT. Bật: GUEST_LOGIN=1 và đặt GUEST_PASSWORD (không có mật khẩu mặc định — mật khẩu viết sẵn trong mã
 *    thì ai đọc mã cũng biết). Tên đăng nhập: GUEST_USERNAME (mặc định tester).
 *  - Toàn quyền như chủ quán nhưng dữ liệu nằm trong localStorage của trình duyệt (xem lib/guest/sandbox.ts).
 *  - Đóng tab / đăng xuất là mất phiên và xoá dữ liệu trên trình duyệt.
 *  - Trợ lý AI bị giới hạn token (lib/guest/quota.ts). */

/** uid giả, không trùng tài khoản thật (INT UNSIGNED tự tăng sẽ không bao giờ tới số này). */
export const GUEST_UID = 2_000_000_000;
export const GUEST_NAME = 'Khách trải nghiệm';

export const guestEnabled = () => process.env.GUEST_LOGIN === '1' && !!process.env.GUEST_PASSWORD;
export const guestUsername = () => (process.env.GUEST_USERNAME || 'tester').toLowerCase();

const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export function isGuestLogin(username: string, password: string): boolean {
  if (!guestEnabled() || username !== guestUsername()) return false;
  return same(password, process.env.GUEST_PASSWORD!);
}

/** Dữ liệu khởi đầu của khách: bộ dữ liệu mẫu 200 ngày + vài đơn đang làm hôm nay. */
export function seedGuest(sb: Sandbox): void {
  const { tables } = generate();
  for (const [table, cols, rows] of tables) {
    const names = cols.split(',').map((c) => c.trim());
    const stmt = sb.db.prepare(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`);
    for (const r of rows) stmt.run(...(r as never[]));
  }
  sb.db.prepare(`INSERT INTO users (id, username, display_name, role) VALUES (?, ?, ?, 'owner')`).run(GUEST_UID, guestUsername(), GUEST_NAME);
  sb.db.exec("UPDATE orders SET status = 'done', paid_at = created_at, paid_amount = total");
  // 3 đơn mới nhất: đang chờ / đang làm / đang giao, chưa trả tiền → trang Đơn hàng, Giao hàng có việc để thử
  const latest = sb.db.prepare('SELECT id FROM orders ORDER BY created_at DESC, id DESC LIMIT 3').all() as { id: number }[];
  const status = ['new', 'cooking', 'shipping'];
  latest.forEach(({ id }, i) => {
    sb.db.prepare("UPDATE orders SET status = ?, paid_at = NULL, paid_amount = 0, paid_method = '' WHERE id = ?").run(status[i], id);
  });
}
