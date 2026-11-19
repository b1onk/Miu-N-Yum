import { UiProvider } from '@/components/ui';
import { Nav, UserMenu } from '@/components/shell';

// Layout tĩnh (không đọc cookie) để Next prerender + prefetch các trang → chuyển tab tức thì.
// Việc chặn người chưa đăng nhập do proxy.ts đảm nhiệm; tên người dùng tải qua /api/auth/me.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <UiProvider>
      <div className="wrap">
        <header className="top">
          <div className="brand">
            <div className="logo">✦</div>
            <div><div className="eyebrow">MiuNyum</div><h1>Sổ quản lý quán</h1></div>
          </div>
          <UserMenu />
        </header>
        <Nav />
        {children}
      </div>
    </UiProvider>
  );
}
