import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { execute, query, type RowDataPacket } from '@/lib/db';
import { ApiError, clientIp, readJson, withAuth } from '@/lib/api';
import { writeAudit } from '@/lib/audit';
import { passwordProblem } from '@/lib/password';
import { consume, refund, waitText, type Rule } from '@/lib/ratelimit';
import { bearerToken, deviceCookie, sessionCookie, signDevice } from '@/lib/session';
import { createSession, revokeAllSessions } from '@/lib/sessions-db';

// Đổi mật khẩu cho tài khoản đang đăng nhập.
// token_version tăng lên → mọi phiên khác (máy khác, điện thoại, token bị lộ) đăng xuất ngay;
// thiết bị đang dùng được cấp token mới nên không bị đăng xuất.
export const POST = withAuth(async (req, { user }) => {
  const body = await readJson(req);
  const current = typeof body.current === 'string' ? body.current : '';
  const next = typeof body.next === 'string' ? body.next : '';
  const problem = passwordProblem(next, user.username);
  if (problem) throw new ApiError(400, problem);
  if (next === current) throw new ApiError(400, 'Mật khẩu mới phải khác mật khẩu hiện tại.');

  // Giới hạn số lần đoán mật khẩu hiện tại: kẻ cầm được phiên bị lộ cũng không dò được mật khẩu
  const limit: Rule[] = [{ key: `pw:${user.uid}`, limit: 5, windowMs: 15 * 60_000 }];
  const wait = await consume(limit);
  if (wait) throw new ApiError(429, `Nhập sai mật khẩu quá nhiều lần. Thử lại sau ${waitText(wait)}.`);

  const [row] = await query<RowDataPacket>('SELECT password_hash FROM users WHERE id = ?', [user.uid]);
  if (!row || !(await bcrypt.compare(current, row.password_hash))) {
    await writeAudit({ userId: user.uid, username: user.username, action: 'ĐỔI MẬT KHẨU: SAI MẬT KHẨU CŨ', ip: clientIp(req) });
    throw new ApiError(400, 'Mật khẩu hiện tại không đúng.');
  }
  await refund(limit);

  // Chỉ ghi nếu mật khẩu chưa bị đổi ở nơi khác trong lúc kiểm tra
  const tv = user.tv + 1;
  const updated = await execute('UPDATE users SET password_hash = ?, token_version = ? WHERE id = ? AND token_version = ?',
    [await bcrypt.hash(next, 10), tv, user.uid, user.tv]);
  if (!updated.affectedRows) throw new ApiError(409, 'Mật khẩu vừa được đổi ở nơi khác. Hãy đăng nhập lại.');
  await revokeAllSessions(user.uid);

  const token = await createSession({ uid: user.uid, username: user.username, name: user.name, tv });
  // App mobile gửi token qua header → trả token mới trong body để app tự lưu lại
  const isMobile = !!bearerToken((await headers()).get('authorization'));
  const res = NextResponse.json(isMobile ? { ok: true, token } : { ok: true });
  if (!isMobile) {
    res.cookies.set(sessionCookie(token));
    res.cookies.set(deviceCookie(await signDevice({ uid: user.uid, tv, id: randomBytes(16).toString('hex') })));
  }
  return res;
});
