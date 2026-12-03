import { NextResponse } from 'next/server';
import { errorResponse, getSession, rateIp, readBytes } from '@/lib/api';
import { runInSandbox } from '@/lib/db';
import { seedGuest } from '@/lib/guest/account';
import { GUEST_BLOCKED, matchRoute } from '@/lib/guest/routes';
import { MAX_SNAPSHOT_CHARS, Sandbox, SnapshotError } from '@/lib/guest/sandbox';
import { consume, waitText } from '@/lib/ratelimit';
import { clearedSessionCookie } from '@/lib/session';

/* POST /api/guest — cổng API của tài khoản trải nghiệm (xem lib/guest).
 * Gửi lên (multipart): meta = {"method","url"} hoặc {"init":true}, db = dữ liệu từ localStorage, body = nội dung request gốc.
 * Trả về (multipart): status, headers, body = phản hồi của route gốc; db = dữ liệu mới nếu có thay đổi.
 * Route gốc chạy y nguyên, chỉ khác là query() đi vào SQLite tạm thay cho MySQL. */

const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const PASS_REQ = ['x-nf-client-connection-ip', 'x-forwarded-for', 'user-agent', 'accept-language'];
const PASS_RES = ['content-type', 'content-disposition', 'retry-after'];
/** Tối đa cả request: snapshot + nội dung gốc (ghi âm giọng nói tối đa 8 MB) + phần đầu multipart. */
const MAX_BODY = MAX_SNAPSHOT_CHARS + 8 * 1024 * 1024 + 64 * 1024;
/** Mỗi request phải giải nén + nạp cả snapshot vào SQLite → giới hạn tần suất để không bị dùng làm công cụ DoS. */
const GATEWAY_LIMITS = (ip: string, sid: string) => [
  { key: `guestgw:ip:${ip}`, limit: 240, windowMs: 60_000 },
  { key: `guestgw:s:${sid}`, limit: 120, windowMs: 60_000 },
];

function reply(status: number, body: BodyInit | Blob, headers: Record<string, string>, db?: string): Response {
  const out = new FormData();
  out.set('status', String(status));
  out.set('headers', JSON.stringify(headers));
  out.set('body', body instanceof Blob ? body : new Blob([body as string]));
  if (db) out.set('db', db);
  return new Response(out, { headers: { 'Cache-Control': 'no-store' } });
}
const jsonReply = (status: number, data: unknown, db?: string) =>
  reply(status, JSON.stringify(data), { 'content-type': 'application/json' }, db);

export async function POST(req: Request) {
  let sb: Sandbox | null = null;
  try {
    const user = await getSession(false);
    if (!user) {
      const res = NextResponse.json({ error: 'Bạn cần đăng nhập.' }, { status: 401 });
      res.cookies.set(clearedSessionCookie());
      return res;
    }
    if (!user.guest) return NextResponse.json({ error: 'Chỉ dành cho tài khoản trải nghiệm.' }, { status: 403 });
    const wait = await consume(GATEWAY_LIMITS(rateIp(req), user.sid));
    if (wait) {
      return NextResponse.json({ error: `Thao tác quá nhanh, đợi ${waitText(wait)} rồi thử lại.` },
        { status: 429, headers: { 'Retry-After': String(wait) } });
    }
    // Đọc body có giới hạn (req.formData() đọc hết dù lớn cỡ nào)
    const raw = await readBytes(req, MAX_BODY);
    const form = await new Response(new Uint8Array(raw), { headers: { 'content-type': req.headers.get('content-type') ?? '' } })
      .formData().catch(() => null);
    if (!form) return NextResponse.json({ error: 'Dữ liệu gửi lên không hợp lệ.' }, { status: 400 });
    let meta: { init?: boolean; method?: string; url?: string };
    try { meta = JSON.parse(String(form.get('meta') ?? '{}')); } catch { meta = {}; }
    const snap = form.get('db');

    // Dữ liệu hỏng / sai phiên bản → tạo lại dữ liệu mẫu thay vì báo lỗi mãi
    try {
      sb = Sandbox.open(typeof snap === 'string' && snap ? snap : null, seedGuest);
    } catch (e) {
      if (!(e instanceof SnapshotError)) throw e;
      sb = Sandbox.open(null, seedGuest);
    }
    if (meta.init) return jsonReply(200, { ok: true }, sb.changed ? sb.dump() : undefined);

    const method = String(meta.method || 'GET').toUpperCase();
    const url = new URL(String(meta.url || ''), req.url);
    if (!METHODS.has(method) || url.origin !== new URL(req.url).origin || !url.pathname.startsWith('/api/')) {
      return jsonReply(400, { error: 'Yêu cầu không hợp lệ.' });
    }
    const blocked = GUEST_BLOCKED[url.pathname.replace(/\/+$/, '')];
    if (blocked) return jsonReply(403, { error: blocked });
    const route = matchRoute(url.pathname);
    const handler = route?.mod[method as 'GET'];
    if (!route || !handler) return jsonReply(route ? 405 : 404, { error: 'Không tìm thấy chức năng này.' });

    const headers = new Headers();
    for (const h of PASS_REQ) { const v = req.headers.get(h); if (v) headers.set(h, v); }
    const body = form.get('body');
    let payload: Blob | undefined;
    if (body instanceof Blob && method !== 'GET') {
      payload = body;
      if (body.type) headers.set('content-type', body.type);
      headers.set('content-length', String(body.size));
    }
    const inner = new Request(url, { method, headers, body: payload });
    const open = sb;
    const res = await runInSandbox(open, () => handler(inner, { params: Promise.resolve(route.params) }));
    const resHeaders: Record<string, string> = {};
    for (const h of PASS_RES) { const v = res.headers.get(h); if (v) resHeaders[h] = v; }
    const blob = await res.blob();
    return reply(res.status, blob, resHeaders, open.changed ? open.dump() : undefined);
  } catch (err) {
    return errorResponse(err);
  } finally {
    sb?.close();
  }
}
