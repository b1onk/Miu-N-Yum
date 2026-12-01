'use client';

import Link from 'next/link';
import type { Customer, Ingredient, MenuItem, Order, RevenueReport } from '@/lib/types';
import { STATUS_LABEL } from '@/lib/order-status';
import { withSize } from '@/lib/sizes';
import { CountUp, PetCat } from '@/components/cats';
import { BarList } from '@/components/charts';
import { Icon, type IconName } from '@/components/icons';
import { Empty, dateTimeVi, money, todayIso, useApi, useMounted } from '@/components/ui';

// Số liệu theo ngày hôm nay nên chỉ vẽ ở trình duyệt (trang được prerender lúc build)
export default function HomeGate() {
  return useMounted() ? <Home /> : <Empty title="Đang tải…" />;
}

// Tạo đơn đã có nút riêng trên mọi trang nên không lặp lại ở đây
const QUICK: { href: string; label: string; icon: IconName; tone: string }[] = [
  { href: '/customers?add=1', label: 'Thêm khách', icon: 'users', tone: 'peach' },
  { href: '/inventory?add=1', label: 'Nhập hàng', icon: 'box', tone: 'sky' },
  { href: '/delivery', label: 'Lộ trình giao', icon: 'route', tone: 'green' },
  { href: '/reports', label: 'Báo cáo', icon: 'chart', tone: 'pink' },
];

function hello() {
  const h = new Date().getHours();
  return h < 11 ? 'Chào buổi sáng' : h < 14 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
}

function Home() {
  const today = todayIso();
  const me = useApi<{ username: string; name: string }>('/api/auth/me');
  const rev = useApi<RevenueReport>(`/api/reports/revenue?from=${today}&to=${today}`);
  const orders = useApi<{ orders: Order[]; pending: { count: number; total: number }; counts: { active: number; unpaid: number; unpaid_total: number } }>('/api/orders');
  const customers = useApi<Customer[]>('/api/customers');
  const menu = useApi<MenuItem[]>('/api/menu');
  const stock = useApi<Ingredient[]>('/api/ingredients');

  const name = me.data ? me.data.name || me.data.username : '';
  const ready = (customers.data ?? []).filter((c) => c.pending > 0).length;
  const noRecipe = (menu.data ?? []).filter((m) => !m.recipe_count).length;
  const pending = orders.data?.pending.count ?? 0;
  const error = rev.error || orders.error || customers.error || menu.error || stock.error;
  const r = rev.data;

  const counts = orders.data?.counts;
  const low = (stock.data ?? []).filter((i) => i.level !== 'ok');

  // Việc gấp: luôn ở cùng một chỗ, kể cả khi bằng 0, để quen tay
  const urgent = [
    { n: counts?.active, href: '/orders', icon: 'receipt' as const, tone: 'peach', label: 'Đơn cần làm', hint: '' },
    { n: counts?.unpaid, href: '/orders?filter=unpaid', icon: 'bank' as const, tone: 'pink', label: 'Đơn chưa trả', hint: counts?.unpaid_total ? money(counts.unpaid_total) : '' },
    { n: stock.data ? low.length : undefined, href: '/inventory', icon: 'box' as const, tone: 'sky', label: 'Nguyên liệu sắp hết', hint: low.slice(0, 2).map((i) => i.name).join(', ') },
  ];
  // Việc sổ sách, làm lúc rảnh
  const todo = [
    { n: ready, href: '/customers?filter=ready', icon: 'gift' as const, tone: 'peach', title: `${ready} khách chờ đổi quà`, hint: 'Xác nhận khi đã trao quà' },
    { n: pending, href: '/orders?filter=pending', icon: 'star' as const, tone: 'green', title: `${pending} đơn chưa tích điểm`, hint: `Tổng ${money(orders.data?.pending.total)}` },
    { n: noRecipe, href: '/menu?filter=norecipe', icon: 'menu' as const, tone: 'sky', title: `${noRecipe} món chưa định lượng`, hint: 'Thêm để tính đúng giá vốn' },
  ].filter((x) => x.n > 0);
  const loaded = orders.data && customers.data && menu.data;

  return (
    <>
      <section className="hero">
        <div className="hero-text">
          <h2>{hello()}{name && `, ${name}`}!</h2>
          <p>{!r ? 'Boss đang kiểm sổ…' : r.orders ? `Hôm nay quán đã có ${r.orders} đơn. Boss rất hài lòng.` : 'Chưa có đơn nào hôm nay. Boss đang ngồi đợi đơn mở hàng.'}</p>
        </div>
        <div className="hero-cats">
          <PetCat coat="den" pose="wave" size={108} />
          <PetCat coat="ca" pose="sit" size={124} />
          <PetCat coat="moi" pose="eat" size={104} />
        </div>
      </section>

      {error && <div className="error-box">{error}</div>}

      <nav className="urgent" aria-label="Việc cần làm ngay">
        {urgent.map((x) => (
          <Link key={x.href} href={x.href} className={'urgent-item' + (x.n ? '' : ' none')}>
            <span className={'todo-icon ' + x.tone}><Icon name={x.icon} size={20} /></span>
            <span className="urgent-text"><b>{x.n ?? '…'}</b><span>{x.label}</span>{x.hint && <small>{x.hint}</small>}</span>
          </Link>
        ))}
      </nav>

      <section className="stats">
        <div className="stat"><div className="stat-label">Doanh thu hôm nay</div><div className="stat-value">{r ? <CountUp value={r.revenue} format={money} /> : '…'}</div></div>
        <div className="stat"><div className="stat-label">Số đơn</div><div className="stat-value">{r ? <CountUp value={r.orders} /> : '…'}</div></div>
        <div className="stat"><div className="stat-label">Trung bình / đơn</div><div className="stat-value">{r ? <CountUp value={r.avg_order} format={money} /> : '…'}</div></div>
      </section>

      {loaded && todo.length > 0 && (
        <section className="todo-row" aria-label="Cần làm">
          {todo.map((x) => (
            <Link key={x.href} href={x.href} className="todo-item">
              <span className={'todo-icon ' + x.tone}><Icon name={x.icon} size={18} /></span>
              <span><b>{x.title}</b><small>{x.hint}</small></span>
            </Link>
          ))}
        </section>
      )}

      <nav className="quick" aria-label="Việc hay làm">
        {QUICK.map((x) => <Link key={x.href} href={x.href} className={'quick-item ' + x.tone}><span><Icon name={x.icon} size={22} /></span>{x.label}</Link>)}
      </nav>

      <div className={r?.top_items.length ? 'layout report' : undefined}>
        <section className="panel">
          <div className="section-title"><h2>Đơn mới nhất</h2><Link className="text-link" href="/orders">Tất cả đơn</Link></div>
          {!orders.data ? <Empty title="Đang tải…" /> : !orders.data.orders.length ? (
            <Empty title="Chưa có đơn nào" hint="Tạo đơn đầu tiên để boss có pate." coat="ca" pose="sit"><Link className="btn primary" href="/orders/new">Tạo đơn</Link></Empty>
          ) : (
            <ul className="mini-list">
              {orders.data.orders.filter((o) => o.status !== 'cancelled').slice(0, 6).map((o) => (
                <li key={o.id}>
                  <div><b>{o.customer_name}</b><small>{dateTimeVi(o.created_at)} · {STATUS_LABEL[o.status]} · {o.items.map((i) => `${withSize(i.name, i.size)} × ${i.qty}`).join(', ') || o.custom_note || 'Món ngoài thực đơn'}</small></div>
                  <span className="money">{money(o.total)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <div className="stack">
          {!!r?.top_items.length && (
            <section className="panel">
              <h2>Món bán hôm nay</h2>
              <p className="sub">Xếp theo doanh thu.</p>
              <BarList format={money} rows={r.top_items.slice(0, 5).map((t) => ({ label: t.name, value: t.revenue, note: `${t.qty} phần` }))} />
            </section>
          )}
        </div>
      </div>
    </>
  );
}
