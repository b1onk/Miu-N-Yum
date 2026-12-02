import Link from 'next/link';
import { UiProvider } from '@/components/ui';
import { BottomNav, GuestBanner, NewOrderButton, PageTitle, SideNav, ThemeToggle, UserBox } from '@/components/shell';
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
            <Link href="/" className="brand">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icons/icon-192.png" alt="" width={50} height={50} />
              <span><b className="wordmark">MiuNyum</b><small>Sổ quản lý quán</small></span>
            </Link>
            <SideNav />
            <UserBox />
          </aside>
          <div className="main">
            <header className="topbar">
              <PageTitle />
              <div className="topbar-actions"><TransferBell variant="compact" /><span className="desktop-only"><ThemeToggle compact /></span><NewOrderButton /></div>
            </header>
            <GuestBanner />
            <div className="content">{children}</div>
          </div>
          <BottomNav />
        </div>
        </AiChatProvider>
      </TransferProvider>
    </UiProvider>
  );
}
