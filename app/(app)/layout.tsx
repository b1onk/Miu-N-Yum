import { UiProvider } from '@/components/ui';
import { Nav, PageTitle, UserMenu } from '@/components/shell';
import { TransferBell, TransferProvider } from '@/components/transfers';

// Layout tĩnh (không đọc cookie) để Next prerender + prefetch các trang → chuyển tab tức thì.
// Việc chặn người chưa đăng nhập do proxy.ts đảm nhiệm; tên người dùng tải qua /api/auth/me.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <UiProvider>
      <TransferProvider>
        <div className="app">
          <aside className="sidebar">
            <div className="wordmark">MiuNyum</div>
            <Nav variant="side" />
            <TransferBell variant="side" />
            <UserMenu />
          </aside>
          <div className="main">
            <header className="topbar">
              <PageTitle />
              <div className="mobile-only topbar-actions"><TransferBell variant="compact" /><UserMenu compact /></div>
            </header>
            <div className="content">{children}</div>
          </div>
          <Nav variant="bottom" />
        </div>
      </TransferProvider>
    </UiProvider>
  );
}
