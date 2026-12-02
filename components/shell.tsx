'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { usePathname } from 'next/navigation';
import { Cat, PetCat } from './cats';
import { Icon, type IconName } from './icons';
import { Modal, monthStartIso, prefetchApi, todayIso, useMe } from './ui';
import { installGuestDownloads, isGuestTab } from './guest';

// data(): các API trang đó gọi lúc mở, để tải trước khi rê chuột / chạm vào tab
const range = () => `from=${monthStartIso()}&to=${todayIso()}`;
interface Tab { href: string; label: string; short: string; icon: IconName; group: string; data: () => string[] }
const TABS: Tab[] = [
  { href: '/', label: 'Tổng quan', short: 'Tổng quan', icon: 'home', group: '', data: () => [`/api/reports/revenue?from=${todayIso()}&to=${todayIso()}`, '/api/orders', '/api/customers', '/api/menu', '/api/ingredients'] },
  { href: '/orders', label: 'Đơn hàng', short: 'Đơn hàng', icon: 'receipt', group: 'Bán hàng', data: () => ['/api/orders?view=active'] },
  { href: '/delivery', label: 'Giao hàng', short: 'Giao hàng', icon: 'route', group: 'Bán hàng', data: () => ['/api/delivery'] },
  { href: '/customers', label: 'Khách hàng', short: 'Khách', icon: 'users', group: 'Bán hàng', data: () => ['/api/customers'] },
  { href: '/promotions', label: 'Khuyến mãi', short: 'Khuyến mãi', icon: 'tag', group: 'Bán hàng', data: () => ['/api/promotions', '/api/menu'] },
  { href: '/menu', label: 'Thực đơn', short: 'Thực đơn', icon: 'menu', group: 'Bếp & kho', data: () => ['/api/menu'] },
  { href: '/inventory', label: 'Kho', short: 'Kho', icon: 'box', group: 'Bếp & kho', data: () => ['/api/ingredients'] },
  { href: '/reports', label: 'Báo cáo', short: 'Báo cáo', icon: 'chart', group: 'Phân tích', data: () => [`/api/reports/revenue?${range()}`, `/api/reports/analytics?${range()}`] },
  { href: '/advisor', label: 'Cố vấn', short: 'Cố vấn', icon: 'compass', group: 'Phân tích', data: () => ['/api/reports/advice'] },
];
const GROUPS = [...new Set(TABS.map((t) => t.group))];
const MOBILE_MAIN = ['/', '/orders', '/customers'];

const isActive = (path: string, href: string) => (href === '/' ? path === '/' : path.startsWith(href));
const warm = (t: Tab) => () => t.data().forEach(prefetchApi);

function NavLink({ t, size }: { t: Tab; size: number }) {
  const active = isActive(usePathname(), t.href);
  return (
    <Link href={t.href} className={active ? 'active' : undefined} aria-current={active ? 'page' : undefined} onMouseEnter={warm(t)} onTouchStart={warm(t)}>
      <Icon name={t.icon} size={size} /><span>{size < 20 ? t.label : t.short}</span>
    </Link>
  );
}

/** Menu dọc trong sidebar (máy tính), chia nhóm theo công việc. */
export function SideNav() {
  return (
    <nav className="side-nav" aria-label="Điều hướng chính">
      {GROUPS.flatMap((g) => [
        g && <div key={'g' + g} className="side-group">{g}</div>,
        ...TABS.filter((t) => t.group === g).map((t) => <NavLink key={t.href} t={t} size={18} />),
      ])}
    </nav>
  );
}

/** Thanh dưới đáy (điện thoại): 3 trang hay dùng, nút tạo đơn ở giữa, còn lại trong "Thêm". */
export function BottomNav() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const main = TABS.filter((t) => MOBILE_MAIN.includes(t.href));
  const rest = TABS.filter((t) => !MOBILE_MAIN.includes(t.href));
  const inMore = path.startsWith('/settings') || rest.some((t) => isActive(path, t.href));
  return (
    <>
      <nav className="bottom-nav" aria-label="Điều hướng chính">
        {main.slice(0, 2).map((t) => <NavLink key={t.href} t={t} size={22} />)}
        <Link href="/orders/new" className="nav-new" aria-label="Tạo đơn mới"><span><Icon name="plus" size={26} strokeWidth={2.6} /></span></Link>
        {main.slice(2).map((t) => <NavLink key={t.href} t={t} size={22} />)}
        <button type="button" className={inMore ? 'on' : undefined} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}><Icon name="grid" size={22} /><span>Thêm</span></button>
      </nav>
      {open && (
        <Modal title="Thêm" onClose={() => setOpen(false)} wide={false}>{() => (
          <div className="more-grid">
            {[...new Set(rest.map((t) => t.group))].flatMap((g) => [
              <div key={'g' + g} className="more-group">{g}</div>,
              ...rest.filter((t) => t.group === g).map((t) => (
                <Link key={t.href} href={t.href} className={isActive(path, t.href) ? 'active' : undefined} onClick={() => setOpen(false)} onTouchStart={warm(t)}>
                  <Icon name={t.icon} size={24} />{t.label}
                </Link>
              )),
            ])}
            <div className="more-group">Hệ thống</div>
            <Link href="/settings" className={path.startsWith('/settings') ? 'active' : undefined} onClick={() => setOpen(false)}><Icon name="gear" size={24} />Cài đặt</Link>
            <div className="more-cat"><Cat pose="sleep" coat="cam" size={96} /></div>
          </div>
        )}</Modal>
      )}
    </>
  );
}

export function PageTitle() {
  const path = usePathname();
  if (path === '/orders/new' || path.endsWith('/edit')) {
    const title = path === '/orders/new' ? 'Tạo đơn' : 'Sửa đơn';
    return (
      <div className="title-row">
        <Link href="/orders" className="icon-btn" aria-label="Về danh sách đơn"><Icon name="back" /></Link>
        <h1 key={title} className="page-title">{title}</h1>
      </div>
    );
  }
  const label = path.startsWith('/settings') ? 'Cài đặt' : TABS.find((t) => isActive(path, t.href))?.label ?? '';
  return <h1 key={label} className="page-title">{label}</h1>;
}

/** Nút tạo đơn trên thanh đầu trang (máy tính). */
export function NewOrderButton() {
  const path = usePathname();
  if (path === '/orders/new' || path.endsWith('/edit')) return null;
  return <Link href="/orders/new" className="btn primary desktop-only"><Icon name="plus" size={17} strokeWidth={2.6} />Tạo đơn</Link>;
}

/** Dải thông báo của tài khoản trải nghiệm + cho link tải file (Excel, JSON) chạy trên dữ liệu của khách. */
export function GuestBanner() {
  const me = useMe();
  const [tab, setTab] = useState(false);
  useEffect(() => {
    if (!isGuestTab()) return;
    setTab(true);
    return installGuestDownloads();
  }, []);
  if (!tab || !me?.guest) return null;
  return (
    <div className="guest-banner" role="note">
      <Icon name="star" size={16} />
      <span><b>Tài khoản trải nghiệm.</b> Dữ liệu mẫu chỉ lưu trên trình duyệt này, tự xoá khi đăng xuất hoặc đóng trang.</span>
    </div>
  );
}

/** Chân sidebar: mèo ngủ + tài khoản, bấm để vào Cài đặt. */
export function UserBox() {
  const path = usePathname();
  const me = useMe();
  const name = me ? me.name || me.username : '';
  return (
    <div className="side-foot">
      <PetCat coat="cam" pose="sleep" size={112} className="side-cat" />
      <Link href="/settings" className={'user-link' + (path.startsWith('/settings') ? ' active' : '')}>
        <span className="avatar" aria-hidden="true">{name.trim().charAt(0).toUpperCase() || '·'}</span>
        <span className="user-link-text"><b title={name}>{name || ' '}</b><small>Cài đặt & tài khoản</small></span>
        <Icon name="gear" size={17} />
      </Link>
    </div>
  );
}

/** Công tắc sáng / tối. Lưu lựa chọn vào localStorage; lần đầu theo cài đặt hệ thống (xem app/layout.tsx). */
export function ThemeToggle({ compact }: { compact?: boolean }) {
  const [dark, setDark] = useState(false);
  // Có 2 công tắc (đầu trang và Cài đặt): cùng theo dõi data-theme để luôn khớp nhau
  useEffect(() => {
    const read = () => setDark(document.documentElement.dataset.theme === 'dark');
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => mo.disconnect();
  }, []);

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

/** Bật / tắt chuyển động và hiệu ứng mèo (lưu trên máy này). */
export function FxToggle() {
  const [on, setOn] = useState(true);
  useEffect(() => setOn(document.documentElement.dataset.fx !== 'off'), []);
  const set = (next: boolean) => {
    setOn(next);
    if (next) delete document.documentElement.dataset.fx;
    else document.documentElement.dataset.fx = 'off';
    try { localStorage.setItem('fx', next ? 'on' : 'off'); } catch {}
  };
  return (
    <div className="theme-seg" role="group" aria-label="Chuyển động">
      <button type="button" aria-pressed={on} onClick={() => set(true)}>Bật</button>
      <button type="button" aria-pressed={!on} onClick={() => set(false)}>Tắt</button>
    </div>
  );
}
