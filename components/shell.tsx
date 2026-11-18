'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { api, useUi } from './ui';

const TABS = [
  { href: '/customers', label: '👥 Khách hàng' },
  { href: '/menu', label: '🍽️ Thực đơn' },
  { href: '/orders', label: '🧾 Đơn hàng' },
  { href: '/inventory', label: '📦 Nhập kho' },
  { href: '/reports', label: '📊 Báo cáo' },
];

export function Nav() {
  const path = usePathname();
  return (
    <nav className="tabs">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} className={'tab' + (path.startsWith(t.href) ? ' active' : '')}>{t.label}</Link>
      ))}
    </nav>
  );
}

export function UserMenu({ name }: { name: string }) {
  const router = useRouter();
  const { form, notify } = useUi();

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
    router.replace('/login');
    router.refresh();
  }

  return (
    <div className="user-box">
      <span className="tag">👤 {name}</span>
      <button className="btn ghost small" onClick={changePassword}>Đổi mật khẩu</button>
      <button className="btn danger small" onClick={logout}>Đăng xuất</button>
    </div>
  );
}
