'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import { Icon, type IconName } from './icons';
import { api, clearApiCache, monthStartIso, prefetchApi, todayIso, useApi, useUi } from './ui';

// data(): các API trang đó gọi lúc mở, để tải trước khi rê chuột / chạm vào tab
const range = () => `from=${monthStartIso()}&to=${todayIso()}`;
const TABS: { href: string; label: string; short: string; icon: IconName; data: () => string[] }[] = [
  { href: '/orders', label: 'Đơn hàng', short: 'Đơn hàng', icon: 'receipt', data: () => ['/api/orders', '/api/menu', '/api/customers'] },
  { href: '/customers', label: 'Khách hàng', short: 'Khách', icon: 'users', data: () => ['/api/customers'] },
  { href: '/menu', label: 'Thực đơn', short: 'Thực đơn', icon: 'menu', data: () => ['/api/menu'] },
  { href: '/inventory', label: 'Nhập kho', short: 'Kho', icon: 'box', data: () => [`/api/imports?${range()}`, '/api/ingredients'] },
  { href: '/reports', label: 'Báo cáo', short: 'Báo cáo', icon: 'chart', data: () => [`/api/reports/revenue?${range()}`, `/api/reports/analytics?${range()}`] },
  { href: '/advisor', label: 'Cố vấn', short: 'Cố vấn', icon: 'compass', data: () => ['/api/reports/advice'] },
];

const warm = (t: (typeof TABS)[number]) => () => t.data().forEach(prefetchApi);

/** Menu điều hướng: dọc trong sidebar (máy tính), thanh dưới đáy (điện thoại). */
export function Nav({ variant }: { variant: 'side' | 'bottom' }) {
  const path = usePathname();
  return (
    <nav className={variant === 'side' ? 'side-nav' : 'bottom-nav'}>
      {TABS.map((t) => {
        const active = path.startsWith(t.href);
        return (
          <Link key={t.href} href={t.href} className={active ? 'active' : undefined} aria-current={active ? 'page' : undefined}
            onMouseEnter={warm(t)} onTouchStart={warm(t)}>
            <Icon name={t.icon} size={variant === 'side' ? 18 : 22} />
            <span>{variant === 'side' ? t.label : t.short}</span>
          </Link>
        );
      })}
    </nav>
  );
}

export function PageTitle() {
  const path = usePathname();
  const label = TABS.find((t) => path.startsWith(t.href))?.label ?? '';
  return <h1 key={label} className="page-title">{label}</h1>;
}

export function UserMenu({ compact }: { compact?: boolean }) {
  const router = useRouter();
  const { form, notify } = useUi();
  const me = useApi<{ username: string; name: string }>('/api/auth/me');
  const name = me.data ? me.data.name || me.data.username : '';

  async function changePassword() {
    const v = await form({
      title: 'Đổi mật khẩu',
      confirmText: 'Lưu mật khẩu',
      fields: [
        { name: 'current', label: 'Mật khẩu hiện tại', type: 'password', required: true },
        { name: 'next', label: 'Mật khẩu mới (tối thiểu 8 ký tự)', type: 'password', required: true },
        { name: 'again', label: 'Nhập lại mật khẩu mới', type: 'password', required: true },
      ],
    });
    if (!v) return;
    if (v.next !== v.again) return notify('Mật khẩu nhập lại không khớp.');
    try {
      await api('/api/auth/password', { method: 'POST', json: { current: v.current, next: v.next } });
      notify('Đã đổi mật khẩu.');
    } catch (e) {
      notify((e as Error).message);
    }
  }

  async function logout() {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    clearApiCache();
    router.replace('/login');
    router.refresh();
  }

  if (compact) {
    return (
      <div className="user-compact">
        <button className="icon-btn" onClick={changePassword} aria-label="Đổi mật khẩu" title="Đổi mật khẩu"><Icon name="key" /></button>
        <button className="icon-btn" onClick={logout} aria-label="Đăng xuất" title="Đăng xuất"><Icon name="logout" /></button>
      </div>
    );
  }

  return (
    <div className="user-box">
      <div className="user-row">
        <div className="avatar" aria-hidden="true">{name.trim().charAt(0).toUpperCase() || '·'}</div>
        <div className="user-name" title={name}>{name || ' '}</div>
      </div>
      <button className="side-link" onClick={changePassword}><Icon name="key" size={16} />Đổi mật khẩu</button>
      <button className="side-link" onClick={logout}><Icon name="logout" size={16} />Đăng xuất</button>
    </div>
  );
}

/** Công tắc sáng / tối. Lưu lựa chọn vào localStorage; lần đầu theo cài đặt hệ thống (xem app/layout.tsx). */
export function ThemeToggle({ compact }: { compact?: boolean }) {
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.dataset.theme === 'dark'), []);

  function set(next: boolean) {
    if (next === dark) return;
    const apply = () => {
      flushSync(() => setDark(next));
      document.documentElement.dataset.theme = next ? 'dark' : 'light';
    };
    try { localStorage.setItem('theme', next ? 'dark' : 'light'); } catch {}
    // Chuyển màu cả trang bằng cross-fade khi trình duyệt hỗ trợ View Transitions
    const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (doc.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) doc.startViewTransition(apply);
    else apply();
  }

  if (compact) {
    const label = dark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối';
    return (
      <button className="icon-btn" onClick={() => set(!dark)} aria-label={label} title={label}>
        <Icon name={dark ? 'sun' : 'moon'} />
      </button>
    );
  }
  return (
    <div className="theme-seg" role="group" aria-label="Giao diện">
      <button type="button" aria-pressed={!dark} onClick={() => set(false)}><Icon name="sun" size={14} />Sáng</button>
      <button type="button" aria-pressed={dark} onClick={() => set(true)}><Icon name="moon" size={14} />Tối</button>
    </div>
  );
}
