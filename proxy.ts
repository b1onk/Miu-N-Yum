import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, bearerToken, verifySession } from '@/lib/session';

// Kiểm tra lạc quan: chưa đăng nhập thì chuyển về /login.
// Route API vẫn tự kiểm tra lại phiên trong withAuth().
export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const session = await verifySession(
    bearerToken(req.headers.get('authorization')) ?? req.cookies.get(SESSION_COOKIE)?.value);

  if (pathname === '/login') {
    return session ? NextResponse.redirect(new URL('/', req.url)) : NextResponse.next();
  }
  if (pathname.startsWith('/api/')) {
    return session || pathname === '/api/auth/login'
      ? NextResponse.next()
      : NextResponse.json({ error: 'Bạn cần đăng nhập.' }, { status: 401 });
  }
  if (!session) {
    const url = new URL('/login', req.url);
    if (pathname !== '/') url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg).*)'],
};
