import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { query, type RowDataPacket } from '@/lib/db';
import { clientIp, errorResponse, ipBucket, readJson, str } from '@/lib/api';
import { writeAudit } from '@/lib/audit';
import { DEVICE_COOKIE, deviceCookie, guestSessionCookie, sessionCookie, signDevice, signGuestSession, verifyDevice } from '@/lib/session';
import { GUEST_NAME, GUEST_UID, isGuestLogin } from '@/lib/guest/account';
import { createSession } from '@/lib/sessions-db';
import { consume, refund, remember, remembered, waitText, type Rule } from '@/lib/ratelimit';

interface UserRow extends RowDataPacket { id: number; username: string; password_hash: string; display_name: string; token_version: number }

// Hash giả để thời gian phản hồi giống nhau khi sai tên đăng nhập
const DUMMY_HASH = '$2b$10$AVQ8H7sfFhufjWoTvNqf.uTHZME88JFgXTbwf2XLs2xzUw9wCTWnW';

const MIN = 60_000;
/** Tên đăng nhập hợp lệ (giống scripts/create-user.ts). Tên khác — vd. có dấu "pt_ówner" — vẫn được database
 *  (collation không phân biệt dấu) coi là trùng tên thật, nên phải chặn trước khi tra cứu. */
const USERNAME_RE = /^[a-z0-9_.-]{3,50}$/;

const tooMany = (wait: number) => NextResponse.json({ error: `Đăng nhập sai quá nhiều lần. Thử lại sau ${waitText(wait)}.` },
  { status: 429, headers: { 'Retry-After': String(wait) } });

/** Chống dò mật khẩu, lưu trong DB nên dùng chung cho mọi instance:
 *  - cùng IP + tài khoản: 5 lần sai / 5 phút
 *  - cùng IP (mọi tài khoản — chống thử nhiều tên đăng nhập): 30 lần / 15 phút
 *  - cùng tài khoản (mọi IP — chống đổi IP liên tục hoặc giả X-Forwarded-For): 30 lần / 15 phút
 *  Hai giới hạn theo IP được xét TRƯỚC giới hạn theo tài khoản, nên 1 IP tối đa 20 lần / 15 phút cho 1 tài khoản
 *  → người lạ từ 1 IP không tự mình làm khoá tài khoản được.
 *  - máy quen (có cookie thiết bị tin cậy): bộ đếm riêng 10 lần / 15 phút, không bị ảnh hưởng khi người lạ thử sai.
 *  - mạng quen (IP từng đăng nhập đúng tài khoản này trong 30 ngày, vd. wifi quán): cũng có bộ đếm riêng như máy quen,
 *    nên kẻ lạ đẩy giới hạn theo tài khoản lên trần cũng không khoá được nhân viên đăng nhập bằng máy mới tại quán. */
const KNOWN_IP_DAYS = 30;
const knownKey = (uid: number, ip: string) => `login:okip:${uid}|${ip}`;
function stages(ip: string, username: string, deviceId: string | null, knownIpOf?: number): Rule[][] {
  if (deviceId) return [[{ key: `login:dev:${deviceId}`, limit: 10, windowMs: 15 * MIN }]];
  if (knownIpOf) return [[{ key: `login:kip:${knownIpOf}|${ip}`, limit: 10, windowMs: 15 * MIN }]];
  return [
    [
      { key: `login:ipu:${ip}|${username}`, limit: 5, windowMs: 5 * MIN },
      { key: `login:ip:${ip}`, limit: 30, windowMs: 15 * MIN },
    ],
    [{ key: `login:u:${username}`, limit: 30, windowMs: 15 * MIN }],
  ];
}

export async function POST(req: Request) {
  try {
    const body = await readJson(req, { maxBytes: 4096 });
    const username = str(body.username, 'Tên đăng nhập', { max: 50, required: true }).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    if (!password) return NextResponse.json({ error: 'Vui lòng nhập mật khẩu.' }, { status: 400 });
    if (password.length > 200) return NextResponse.json({ error: 'Sai tên đăng nhập hoặc mật khẩu.' }, { status: 401 });

    const ip = clientIp(req); // ghi nhật ký
    const rip = ipBucket(ip); // key giới hạn (IPv6 gom theo /64)

    // Tài khoản trải nghiệm: không đụng database, dữ liệu nằm ở trình duyệt (lib/guest)
    if (isGuestLogin(username, password)) {
      if (body.client === 'mobile') {
        return NextResponse.json({ error: 'Tài khoản trải nghiệm chỉ dùng được trên trình duyệt web.' }, { status: 403 });
      }
      // Giới hạn số phiên khách tạo ra: mỗi phiên có hạn mức AI / lượt gọi riêng, tạo vô hạn phiên là lách được hết
      const wait = await consume([
        { key: `guest:login:ip:${rip}`, limit: 20, windowMs: 60 * MIN },
        { key: 'guest:login:all', limit: 600, windowMs: 60 * MIN },
      ]);
      if (wait) {
        return NextResponse.json({ error: `Đã tạo quá nhiều phiên trải nghiệm. Thử lại sau ${waitText(wait)}.` },
          { status: 429, headers: { 'Retry-After': String(wait) } });
      }
      const token = await signGuestSession({ uid: GUEST_UID, username, name: GUEST_NAME, tv: 0, sid: 'g-' + randomBytes(16).toString('hex') });
      const res = NextResponse.json({ ok: true, guest: true });
      res.cookies.set(guestSessionCookie(token));
      return res;
    }

    // Tên sai định dạng: trả lời y như sai mật khẩu (vẫn tính lượt theo IP và chạy bcrypt để thời gian phản hồi như nhau)
    if (!USERNAME_RE.test(username)) {
      const wait = await consume(stages(rip, '', null)[0].filter((r) => r.key.startsWith('login:ip:')));
      if (wait) return tooMany(wait);
      await bcrypt.compare(password, DUMMY_HASH);
      return NextResponse.json({ error: 'Sai tên đăng nhập hoặc mật khẩu.' }, { status: 401 });
    }

    const [user] = await query<UserRow>(
      'SELECT id, username, password_hash, display_name, token_version FROM users WHERE username = ?', [username]);
    const dev = await verifyDevice((await cookies()).get(DEVICE_COOKIE)?.value);
    const trusted = dev && user && dev.uid === user.id && dev.tv === Number(user.token_version) ? dev.id : null;

    // Trừ lượt TRƯỚC khi so mật khẩu (bcrypt chậm): gửi hàng trăm request song song cũng không lọt qua giới hạn
    const known = !trusted && user ? await remembered(knownKey(user.id, rip)) : false;
    const limits = stages(rip, username, trusted, known ? user.id : undefined);
    for (const stage of limits) {
      const wait = await consume(stage);
      if (wait) return tooMany(wait);
    }

    const ok = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
    if (!user || !ok) {
      await writeAudit({ userId: user?.id, username, action: 'ĐĂNG NHẬP SAI', ip });
      return NextResponse.json({ error: 'Sai tên đăng nhập hoặc mật khẩu.' }, { status: 401 });
    }
    // Đúng mật khẩu: trả lại lượt vừa trừ
    await refund(limits.flat());
    await remember(knownKey(user.id, rip), KNOWN_IP_DAYS * 24 * 60 * MIN);

    const tv = Number(user.token_version);
    const sessionUser = { uid: user.id, username: user.username, name: user.display_name || user.username, tv };
    const token = await createSession(sessionUser);
    await writeAudit({ userId: user.id, username: user.username, action: 'ĐĂNG NHẬP', ip });
    // App mobile (client: 'mobile') nhận token trong body để tự lưu và gửi qua header Authorization
    if (body.client === 'mobile') {
      return NextResponse.json({ ok: true, token, user: { username: sessionUser.username, name: sessionUser.name } });
    }
    const res = NextResponse.json({ ok: true });
    res.cookies.set(sessionCookie(token));
    res.cookies.set(deviceCookie(await signDevice({ uid: user.id, tv, id: trusted ?? randomBytes(16).toString('hex') })));
    return res;
  } catch (err) {
    return errorResponse(err);
  }
}
