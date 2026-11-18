import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SESSION_COOKIE, verifySession } from '@/lib/session';
import { UiProvider } from '@/components/ui';
import { Nav, UserMenu } from '@/components/shell';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!session) redirect('/login');

  return (
    <UiProvider>
      <div className="wrap">
        <header className="top">
          <div className="brand">
            <div className="logo">✦</div>
            <div><div className="eyebrow">MiuNyum</div><h1>Sổ quản lý quán</h1></div>
          </div>
          <UserMenu name={session.name || session.username} />
        </header>
        <Nav />
        {children}
      </div>
    </UiProvider>
  );
}
