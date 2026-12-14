import { NextResponse } from 'next/server';
import { ApiError, clientIp, errorResponse, ipBucket } from '@/lib/api';
import { GUEST_NAME, GUEST_UID, GUEST_USERNAME, guestEnabled } from '@/lib/guest/account';
import { createGuestDb } from '@/lib/guest/provision';
import { GUEST_MAX_AGE, guestSessionCookie, signGuestSession } from '@/lib/session';
import { consume, waitText } from '@/lib/ratelimit';

const MIN = 60_000;

// GET /api/auth/guest — trang đăng nhập hỏi có hiện nút "Trải nghiệm" không
export function GET() {
  return NextResponse.json({ enabled: guestEnabled() });
}

// POST /api/auth/guest — bấm "Trải nghiệm": tạo database tạm riêng (dữ liệu mẫu) và đăng nhập vào đó
export async function POST(req: Request) {
  try {
    if (!guestEnabled()) throw new ApiError(404, 'Chưa mở chế độ trải nghiệm.');
    // Mỗi phiên = 1 database + hạn mức AI riêng → giới hạn số phiên tạo ra, kẻo bấm liên tục để lách hạn mức
    const wait = await consume([
      { key: `guest:login:ip:${ipBucket(clientIp(req))}`, limit: 6, windowMs: 60 * MIN },
      { key: 'guest:login:all', limit: 120, windowMs: 60 * MIN },
    ]);
    if (wait) {
      return NextResponse.json({ error: `Bạn đã mở quá nhiều phiên trải nghiệm. Thử lại sau ${waitText(wait)}.` },
        { status: 429, headers: { 'Retry-After': String(wait) } });
    }
    const sid = await createGuestDb(Date.now() + GUEST_MAX_AGE * 1000);
    const token = await signGuestSession({ uid: GUEST_UID, username: GUEST_USERNAME, name: GUEST_NAME, tv: 0, sid });
    const res = NextResponse.json({ ok: true, guest: true });
    res.cookies.set(guestSessionCookie(token));
    return res;
  } catch (err) {
    return errorResponse(err);
  }
}
