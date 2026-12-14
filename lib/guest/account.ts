/* Tài khoản trải nghiệm cho khách xem thử app (nút "Trải nghiệm" ở trang đăng nhập, không cần mật khẩu):
 *  - Mặc định TẮT. Bật: GUEST_LOGIN=1.
 *  - Toàn quyền như chủ quán nhưng trên database MySQL tạm của riêng phiên đó (lib/guest/provision.ts),
 *    không bao giờ chạm database của quán. Đăng xuất hoặc hết hạn là database bị xoá.
 *  - Trợ lý AI bị giới hạn token (lib/guest/quota.ts). */

/** uid giả, không trùng tài khoản thật (INT UNSIGNED tự tăng sẽ không bao giờ tới số này). */
export const GUEST_UID = 2_000_000_000;
export const GUEST_NAME = 'Khách trải nghiệm';
export const GUEST_USERNAME = 'trai-nghiem';

export const guestEnabled = () => process.env.GUEST_LOGIN === '1';
