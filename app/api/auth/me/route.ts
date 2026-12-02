import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';

// Thông tin tài khoản đang đăng nhập (app mobile dùng để kiểm tra token còn hiệu lực)
export const GET = withAuth(async (_req, { user }) => {
  return NextResponse.json({ username: user.username, name: user.name, role: user.role, ...(user.guest ? { guest: true } : {}) });
});
