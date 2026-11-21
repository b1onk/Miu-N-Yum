import { UiProvider } from '@/components/ui';
import { Nav, PageTitle, ThemeToggle, UserMenu } from '@/components/shell';
import { TransferBell, TransferProvider } from '@/components/transfers';
import { AiChatProvider } from '@/components/ai-chat';

// Layout tĩnh (không đọc cookie) để Next prerender + prefetch các trang → chuyển tab tức thì.
// Việc chặn người chưa đăng nhập do proxy.ts đảm nhiệm; tên người dùng tải qua /api/auth/me.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <UiProvider>
      <TransferProvider>
        <AiChatProvider>
        <div className="app">
          <aside className="sidebar">
            <div className="wordmark">MiuNyum</div>
            <div className="wordmark-sub">Sổ quản lý quán</div>
            <Nav variant="side" />
            <UserMenu />
          </aside>
          <div className="main">
            <header className="topbar">
              <PageTitle />
              <div className="topbar-actions"><TransferBell variant="compact" /><ThemeToggle compact /><span className="mobile-only"><UserMenu compact /></span></div>
            </header>
            <div className="content">{children}</div>
          </div>
          <Nav variant="bottom" />
        </div>
        </AiChatProvider>
      </TransferProvider>
    </UiProvider>
  );
}
