import { SignJWT, jwtVerify } from 'jose';

export const SESSION_COOKIE = 'miu_session';
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7 ngày

export interface SessionPayload {
  uid: number;
  username: string;
  name: string;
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
    return { uid: payload.uid, username: payload.username, name: String(payload.name ?? '') };
  } catch {
    return null;
  }
}

/** Lấy token từ header "Authorization: Bearer <token>" (dùng cho app mobile). */
export function bearerToken(header: string | null | undefined): string | undefined {
  const m = /^Bearer\s+(.+)$/i.exec(header?.trim() ?? '');
  return m?.[1];
}
