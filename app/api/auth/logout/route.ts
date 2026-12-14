import { NextResponse } from 'next/server';
import { clientIp, getSession } from '@/lib/api';
import { writeAudit } from '@/lib/audit';
import { clearedSessionCookie } from '@/lib/session';
import { revokeSession } from '@/lib/sessions-db';
import { dropGuestDb } from '@/lib/guest/provision';

// Đăng xuất: xoá phiên phía máy chủ nên token cũ (kể cả bản bị sao chép) hết hiệu lực, không chỉ xoá cookie.
export async function POST(req: Request) {
  let res: NextResponse = NextResponse.json({ ok: true });
  try {
    const user = await getSession();
    // Tài khoản trải nghiệm: xoá luôn database tạm của phiên
    if (user?.guest) await dropGuestDb(user.sid);
    if (user && !user.guest) {
      await revokeSession(user.sid);
      await writeAudit({ userId: user.uid, username: user.username, action: 'ĐĂNG XUẤT', ip: clientIp(req) });
    }
  } catch (err) {
    // DB lỗi: vẫn xoá cookie trên máy này, nhưng báo để người dùng biết phiên chưa bị thu hồi
    console.error(err);
    res = NextResponse.json({ error: 'Đã thoát trên máy này nhưng chưa thu hồi được phiên trên máy chủ.' }, { status: 503 });
  }
  res.cookies.set(clearedSessionCookie());
  return res;
}
