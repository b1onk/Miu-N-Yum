/* Tên database tạm của tài khoản trải nghiệm (không phụ thuộc server-only để test được).
 *
 * Mỗi lượt bấm "Trải nghiệm" có một database MySQL riêng: <tiền tố><hạn base36>_<20 hex>,
 * vd. miunyum_g_tnq1k0_3f9c…  Hạn (giây Unix) nằm ngay trong tên nên dọn database hết hạn
 * chỉ cần đọc tên, không cần bảng ghi chép nào trong database thật.
 * sid của phiên trải nghiệm: g-<hạn base36>-<20 hex> → suy ra được tên database, không ai tự chọn tên khác được
 * (sid nằm trong JWT có ký số). */

const SID_RE = /^g-([0-9a-z]{6,8})-([0-9a-f]{20})$/;

/** Tiền tố tên database tạm. Chỉ chữ thường, số, gạch dưới; luôn kết thúc bằng "_g_". */
export function guestPrefix(env: Record<string, string | undefined> = process.env): string {
  const raw = (env.GUEST_DB_PREFIX || (env.DB_NAME || 'miunyum')).toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 30) || 'miunyum';
  return raw.replace(/_g_$/, '') + '_g_';
}

export function newGuestSid(expiresAtMs: number, hex: string): string {
  return `g-${Math.floor(expiresAtMs / 1000).toString(36)}-${hex.slice(0, 20)}`;
}

/** sid → tên database; null nếu sid không đúng dạng. */
export function guestDbName(sid: string, env: Record<string, string | undefined> = process.env): string | null {
  const m = SID_RE.exec(sid);
  return m ? `${guestPrefix(env)}${m[1]}_${m[2]}` : null;
}

/** Tên database tạm → thời điểm hết hạn (ms); null nếu không phải database tạm của app (không bao giờ đụng tới). */
export function guestDbExpiry(name: string, env: Record<string, string | undefined> = process.env): number | null {
  const prefix = guestPrefix(env);
  if (!name.startsWith(prefix) || name === env.DB_NAME) return null;
  const m = /^([0-9a-z]{6,8})_([0-9a-f]{20})$/.exec(name.slice(prefix.length));
  if (!m) return null;
  const sec = parseInt(m[1], 36);
  return Number.isFinite(sec) ? sec * 1000 : null;
}

/** Chuỗi LIKE tìm mọi database tạm (gạch dưới là ký tự đại diện của LIKE nên phải escape). */
export const guestLike = (env: Record<string, string | undefined> = process.env) => guestPrefix(env).replace(/_/g, '\\_') + '%';

/** Route cố ý không mở cho khách trải nghiệm, kèm lời nhắn. */
export const GUEST_BLOCKED: Record<string, string> = {
  '/api/auth/password': 'Tài khoản trải nghiệm không đổi được mật khẩu.',
};

/** Số liên hệ khi khách muốn có tài khoản thật. */
export const guestContact = (env: Record<string, string | undefined> = process.env) => env.GUEST_CONTACT || '0899342904';
