import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, bearerToken, verifySession } from '@/lib/session';
import { crossSiteWrite } from '@/lib/csrf';

const dev = process.env.NODE_ENV !== 'production';

// Content-Security-Policy với nonce riêng cho mỗi request: chỉ script do Next.js render (có nonce)
// và script do chúng nạp tiếp ('strict-dynamic') được chạy; script chèn vào HTML bị chặn.
// Style vẫn cần 'unsafe-inline' vì React dùng thuộc tính style.
// Dev cần thêm 'unsafe-eval' (React dev tools) và ws: (hot reload).
function csp(nonce: string) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://tile.openstreetmap.org", // nền bản đồ trang Giao hàng
    "font-src 'self' data:",
    `connect-src 'self'${dev ? ' ws: wss:' : ''}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'", // chống clickjacking: không trang nào được nhúng app vào iframe
  ].join('; ');
}

// Kiểm tra lạc quan: chưa đăng nhập thì chuyển về /login.
// Route API vẫn tự kiểm tra lại phiên trong withAuth().
export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const nonce = btoa(crypto.randomUUID());
  const policy = csp(nonce);
  const done = (res: NextResponse) => { res.headers.set('Content-Security-Policy', policy); return res; };
  const next = () => {
    const headers = new Headers(req.headers);
    headers.set('x-nonce', nonce);
    headers.set('Content-Security-Policy', policy);
    return done(NextResponse.next({ request: { headers } }));
  };

  if (pathname.startsWith('/api/')) {
    // Webhook ngân hàng không có phiên đăng nhập – route tự kiểm tra API key/chữ ký
    if (pathname === '/api/webhooks/sepay') return next();
    const bad = crossSiteWrite(req.method, req.headers, [req.nextUrl.host, req.headers.get('host') ?? '']);
    if (bad) return done(NextResponse.json({ error: 'Yêu cầu không đến từ trang của ứng dụng.' }, { status: 403 }));
  }

  const session = await verifySession(
    bearerToken(req.headers.get('authorization')) ?? req.cookies.get(SESSION_COOKIE)?.value);

  if (pathname === '/login') {
    return session ? done(NextResponse.redirect(new URL('/', req.url))) : next();
  }
  if (pathname.startsWith('/api/')) {
    return session || pathname === '/api/auth/login' || pathname === '/api/auth/guest'
      ? next()
      : done(NextResponse.json({ error: 'Bạn cần đăng nhập.' }, { status: 401 }));
  }
  if (!session) {
    const url = new URL('/login', req.url);
    if (pathname !== '/') url.searchParams.set('next', pathname);
    return done(NextResponse.redirect(url));
  }
  return next();
}

export const config = {
  // Icon + manifest phải tải được khi chưa đăng nhập (iOS lấy icon lúc "Thêm vào MH chính")
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|manifest.webmanifest|icons/).*)'],
};
