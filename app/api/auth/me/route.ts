import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';
import { guestContact, guestDbExpiry, guestDbName } from '@/lib/guest/names';

// Thông tin tài khoản đang đăng nhập (app mobile dùng để kiểm tra token còn hiệu lực)
export const GET = withAuth(async (_req, { user }) => {
  // Tài khoản trải nghiệm: kèm giờ dữ liệu thử bị xoá và số liên hệ để có tài khoản riêng
  const guest = user.guest ? { guest: true, guest_expires: guestDbExpiry(guestDbName(user.sid) ?? ''), contact: guestContact() } : {};
  return NextResponse.json({ username: user.username, name: user.name, role: user.role, ...guest });
});
