import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { transaction, type RowDataPacket } from '@/lib/db';
import { ApiError, forgetUser, readJson, withAuth } from '@/lib/api';
import { bearerToken, sessionCookie, signSession } from '@/lib/session';

// Đổi mật khẩu cho tài khoản đang đăng nhập.
// token_version tăng lên → mọi phiên khác (máy khác, điện thoại, token bị lộ) đăng xuất ngay;
// thiết bị đang dùng được cấp token mới nên không bị đăng xuất.
export const POST = withAuth(async (req, { user }) => {
  const body = await readJson(req);
  const current = typeof body.current === 'string' ? body.current : '';
  const next = typeof body.next === 'string' ? body.next : '';
  if (next.length < 8) throw new ApiError(400, 'Mật khẩu mới tối thiểu 8 ký tự.');
  if (next.length > 72) throw new ApiError(400, 'Mật khẩu mới tối đa 72 ký tự.'); // bcrypt bỏ qua phần sau 72 byte

  const tv = await transaction(async (conn) => {
    const [[row]] = await conn.query<RowDataPacket[]>(
      'SELECT password_hash, token_version FROM users WHERE id = ? FOR UPDATE', [user.uid]);
    if (!row || !(await bcrypt.compare(current, row.password_hash))) throw new ApiError(400, 'Mật khẩu hiện tại không đúng.');
    const newTv = Number(row.token_version) + 1;
    await conn.query('UPDATE users SET password_hash = ?, token_version = ? WHERE id = ?',
      [await bcrypt.hash(next, 10), newTv, user.uid]);
    return newTv;
  });
  forgetUser(user.uid);

  const token = await signSession({ uid: user.uid, username: user.username, name: user.name, tv });
  // App mobile gửi token qua header → trả token mới trong body để app tự lưu lại
  const isMobile = !!bearerToken((await headers()).get('authorization'));
  const res = NextResponse.json(isMobile ? { ok: true, token } : { ok: true });
  if (!isMobile) res.cookies.set(sessionCookie(token));
  return res;
});
