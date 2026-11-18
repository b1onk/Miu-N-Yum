import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import { execute, query, type RowDataPacket } from '@/lib/db';
import { ApiError, readJson, withAuth } from '@/lib/api';

// Đổi mật khẩu cho tài khoản đang đăng nhập
export const POST = withAuth(async (req, { user }) => {
  const body = await readJson(req);
  const current = typeof body.current === 'string' ? body.current : '';
  const next = typeof body.next === 'string' ? body.next : '';
  if (next.length < 8) throw new ApiError(400, 'Mật khẩu mới tối thiểu 8 ký tự.');
  const [row] = await query<RowDataPacket>('SELECT password_hash FROM users WHERE id = ?', [user.uid]);
  if (!row || !(await bcrypt.compare(current, row.password_hash))) throw new ApiError(400, 'Mật khẩu hiện tại không đúng.');
  await execute('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(next, 10), user.uid]);
  return NextResponse.json({ ok: true });
});
