import { SignJWT, jwtVerify } from 'jose';

export const SESSION_COOKIE = 'miu_session';
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7 ngày
export const DEVICE_COOKIE = 'miu_device';
const DEVICE_MAX_AGE = 60 * 60 * 24 * 180; // 180 ngày

const ISSUER = 'miunyum';
const SESSION_AUD = 'session';
const DEVICE_AUD = 'device';

export interface SessionPayload {
  uid: number;
  username: string;
  name: string;
  /** Phiên bản token: tăng lên khi đổi mật khẩu → mọi token cũ hết hiệu lực. */
  tv: number;
  /** Mã phiên trong bảng sessions. Đăng xuất = xoá dòng này → token hết hiệu lực ngay. */
  sid: string;
}

function secretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error('Thiếu AUTH_SECRET (ít nhất 16 ký tự) trong biến môi trường.');
  }
  return new TextEncoder().encode(secret);
}

function sign(payload: Record<string, unknown>, audience: string, seconds: number): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ISSUER)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime(`${seconds}s`)
    .sign(secretKey());
}

async function verify(token: string | undefined, audience: string) {
  if (!token) return null;
  try {
    // audience tách riêng token phiên và token thiết bị: không dùng lẫn cho nhau được
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ['HS256'], issuer: ISSUER, audience });
    return payload;
  } catch {
    return null;
  }
}

export const signSession = (payload: SessionPayload) => sign({ ...payload }, SESSION_AUD, SESSION_MAX_AGE);

export async function verifySession(token: string | undefined): Promise<SessionPayload | null> {
  const p = await verify(token, SESSION_AUD);
  if (!p || typeof p.uid !== 'number' || typeof p.username !== 'string' || typeof p.tv !== 'number' || typeof p.sid !== 'string') return null;
  return { uid: p.uid, username: p.username, name: String(p.name ?? ''), tv: p.tv, sid: p.sid };
}

/* ---------- Thiết bị tin cậy ----------
 * Máy từng đăng nhập thành công được cấp cookie riêng, có bộ đếm đăng nhập sai riêng.
 * Nhờ vậy người lạ cố tình thử sai để khoá tài khoản thì chủ quán vẫn vào được từ máy quen.
 * Cookie này KHÔNG thay mật khẩu. Đổi mật khẩu (tv tăng) thì hết hiệu lực. */
export interface DevicePayload { uid: number; tv: number; id: string }

export const signDevice = (p: DevicePayload) => sign({ ...p }, DEVICE_AUD, DEVICE_MAX_AGE);

export async function verifyDevice(token: string | undefined): Promise<DevicePayload | null> {
  const p = await verify(token, DEVICE_AUD);
  if (!p || typeof p.uid !== 'number' || typeof p.tv !== 'number' || typeof p.id !== 'string') return null;
  return { uid: p.uid, tv: p.tv, id: p.id };
}

/** Lấy token từ header "Authorization: Bearer <token>" (dùng cho app mobile). */
export function bearerToken(header: string | null | undefined): string | undefined {
  const m = /^Bearer\s+(.+)$/i.exec(header?.trim() ?? '');
  return m?.[1];
}

const base = () => ({ httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production' });

/** Tuỳ chọn cookie phiên dùng chung cho đăng nhập / đổi mật khẩu. */
export function sessionCookie(token: string) {
  return { ...base(), name: SESSION_COOKIE, value: token, path: '/', maxAge: SESSION_MAX_AGE };
}

/** Cookie rỗng để xoá phiên (đăng xuất / token đã bị thu hồi). */
export function clearedSessionCookie() {
  return { ...sessionCookie(''), maxAge: 0 };
}

/** Cookie thiết bị tin cậy, chỉ gửi kèm các request đăng nhập / đổi mật khẩu. */
export function deviceCookie(token: string) {
  return { ...base(), name: DEVICE_COOKIE, value: token, path: '/api/auth', maxAge: DEVICE_MAX_AGE };
}
