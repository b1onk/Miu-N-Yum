import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import { query, type RowDataPacket } from '@/lib/db';
import { clientIp, errorResponse, readJson, str } from '@/lib/api';
import { sessionCookie, signSession } from '@/lib/session';
import { blockedFor, hit, reset, waitText, type Rule } from '@/lib/ratelimit';

interface UserRow extends RowDataPacket { id: number; username: string; password_hash: string; display_name: string; token_version: number }

// Hash giả để thời gian phản hồi giống nhau khi sai tên đăng nhập
const DUMMY_HASH = '$2b$10$AVQ8H7sfFhufjWoTvNqf.uTHZME88JFgXTbwf2XLs2xzUw9wCTWnW';

const MIN = 60_000;
/** Chống dò mật khẩu, lưu trong DB nên dùng chung cho mọi instance:
 *  - cùng IP + tài khoản: 5 lần sai / 5 phút
 *  - cùng tài khoản (mọi IP — chống đổi IP liên tục hoặc giả X-Forwarded-For): 20 lần / 15 phút
 *  - cùng IP (mọi tài khoản — chống thử nhiều tên đăng nhập): 30 lần / 15 phút */
function rules(ip: string, username: string): Rule[] {
  return [
    { key: `login:ipu:${ip}|${username}`, limit: 5, windowMs: 5 * MIN },
    { key: `login:u:${username}`, limit: 20, windowMs: 15 * MIN },
    { key: `login:ip:${ip}`, limit: 30, windowMs: 15 * MIN },
  ];
}

export async function POST(req: Request) {
  try {
    const body = await readJson(req, { maxBytes: 4096 });
    const username = str(body.username, 'Tên đăng nhập', { max: 50, required: true }).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    if (!password) return NextResponse.json({ error: 'Vui lòng nhập mật khẩu.' }, { status: 400 });
    if (password.length > 200) return NextResponse.json({ error: 'Sai tên đăng nhập hoặc mật khẩu.' }, { status: 401 });

    const ip = clientIp(req).slice(0, 64);
    const limits = rules(ip, username);
    const wait = await blockedFor(limits);
    if (wait) {
      return NextResponse.json({ error: `Đăng nhập sai quá nhiều lần. Thử lại sau ${waitText(wait)}.` },
        { status: 429, headers: { 'Retry-After': String(wait) } });
    }

    const [user] = await query<UserRow>(
      'SELECT id, username, password_hash, display_name, token_version FROM users WHERE username = ?', [username]);
    const ok = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
    if (!user || !ok) {
      await hit(limits);
      return NextResponse.json({ error: 'Sai tên đăng nhập hoặc mật khẩu.' }, { status: 401 });
    }
    await reset([limits[0].key]);

    const sessionUser = { uid: user.id, username: user.username, name: user.display_name || user.username, tv: Number(user.token_version) };
    const token = await signSession(sessionUser);
    // App mobile (client: 'mobile') nhận token trong body để tự lưu và gửi qua header Authorization
    if (body.client === 'mobile') {
      return NextResponse.json({ ok: true, token, user: { username: sessionUser.username, name: sessionUser.name } });
    }
    const res = NextResponse.json({ ok: true });
    res.cookies.set(sessionCookie(token));
    return res;
  } catch (err) {
    return errorResponse(err);
  }
}
