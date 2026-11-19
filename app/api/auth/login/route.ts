import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import { query, type RowDataPacket } from '@/lib/db';
import { errorResponse, readJson, str } from '@/lib/api';
import { SESSION_COOKIE, SESSION_MAX_AGE, signSession } from '@/lib/session';

// Chống dò mật khẩu đơn giản (theo từng instance serverless)
const attempts = new Map<string, { count: number; until: number }>();
const MAX_ATTEMPTS = 5;
const LOCK_MS = 5 * 60_000;

interface UserRow extends RowDataPacket { id: number; username: string; password_hash: string; display_name: string }

// Hash giả để thời gian phản hồi giống nhau khi sai tên đăng nhập
const DUMMY_HASH = '$2b$10$AVQ8H7sfFhufjWoTvNqf.uTHZME88JFgXTbwf2XLs2xzUw9wCTWnW';

export async function POST(req: Request) {
  try {
    const body = await readJson(req);
    const username = str(body.username, 'Tên đăng nhập', { max: 50, required: true }).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    if (!password) return NextResponse.json({ error: 'Vui lòng nhập mật khẩu.' }, { status: 400 });

    const ip = req.headers.get('x-nf-client-connection-ip') || req.headers.get('x-forwarded-for')?.split(',')[0] || 'local';
    const key = `${ip}|${username}`;
    const a = attempts.get(key);
    if (a && a.count >= MAX_ATTEMPTS && a.until > Date.now()) {
      return NextResponse.json({ error: 'Đăng nhập sai quá nhiều lần. Thử lại sau 5 phút.' }, { status: 429 });
    }

    const [user] = await query<UserRow>('SELECT id, username, password_hash, display_name FROM users WHERE username = ?', [username]);
    const ok = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
    if (!user || !ok) {
      const count = a && a.until > Date.now() ? a.count + 1 : 1;
      attempts.set(key, { count, until: Date.now() + LOCK_MS });
      return NextResponse.json({ error: 'Sai tên đăng nhập hoặc mật khẩu.' }, { status: 401 });
    }
    attempts.delete(key);

    const sessionUser = { uid: user.id, username: user.username, name: user.display_name || user.username };
    const token = await signSession(sessionUser);
    // App mobile (client: 'mobile') nhận token trong body để tự lưu và gửi qua header Authorization
    if (body.client === 'mobile') {
      return NextResponse.json({ ok: true, token, user: { username: sessionUser.username, name: sessionUser.name } });
    }
    const res = NextResponse.json({ ok: true });
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: SESSION_MAX_AGE,
    });
    return res;
  } catch (err) {
    return errorResponse(err);
  }
}
