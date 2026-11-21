import { SignJWT, jwtVerify } from 'jose';

export const SESSION_COOKIE = 'miu_session';
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7 ngày

export interface SessionPayload {
  uid: number;
  username: string;
  name: string;
  /** Phiên bản token: tăng lên khi đổi mật khẩu → mọi token cũ hết hiệu lực. */
  tv: number;
}

function secretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error('Thiếu AUTH_SECRET (ít nhất 16 ký tự) trong biến môi trường.');
  }
  return new TextEncoder().encode(secret);
}

export async function signSession(payload: SessionPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE}s`)
    .sign(secretKey());
}

export async function verifySession(token: string | undefined): Promise<SessionPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ['HS256'] });
    if (typeof payload.uid !== 'number' || typeof payload.username !== 'string') return null;
    // Token cũ (trước khi có tv) coi như tv = 0
    const tv = typeof payload.tv === 'number' ? payload.tv : 0;
    return { uid: payload.uid, username: payload.username, name: String(payload.name ?? ''), tv };
  } catch {
    return null;
  }
}

/** Lấy token từ header "Authorization: Bearer <token>" (dùng cho app mobile). */
export function bearerToken(header: string | null | undefined): string | undefined {
  const m = /^Bearer\s+(.+)$/i.exec(header?.trim() ?? '');
  return m?.[1];
}

/** Tuỳ chọn cookie phiên dùng chung cho đăng nhập / đổi mật khẩu. */
export function sessionCookie(token: string) {
  return {
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_MAX_AGE,
  };
}

/** Cookie rỗng để xoá phiên (đăng xuất / token đã bị thu hồi). */
export function clearedSessionCookie() {
  return { ...sessionCookie(''), maxAge: 0 };
}
