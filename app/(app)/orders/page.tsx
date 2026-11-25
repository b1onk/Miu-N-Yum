'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { Order } from '@/lib/types';
import { withSize } from '@/lib/sizes';
import { Icon } from '@/components/icons';
import { Empty, FilterChips, MoreMenu, api, dateVi, money, todayIso, useApi, useOpenParams, useUi } from '@/components/ui';
import { OrderFeedbackModal } from '@/components/feedback';

interface OrdersResponse { orders: Order[]; pending: { count: number; total: number } }
interface Earned { customerName: string; created: boolean; pending: number; amount: number }
type Filter = 'all' | 'pending' | 'feedback';

const isPending = (o: Order) => !o.points_added && o.total > 0;

function dayLabel(iso: string) {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const y = new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  return iso === todayIso() ? 'Hôm nay' : iso === y ? 'Hôm qua' : dateVi(iso);
}
export default function OrdersPage() {
  const { notify, confirm } = useUi();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const orders = useApi<OrdersResponse>('/api/orders' + (q ? `?q=${encodeURIComponent(q)}` : ''));
  const [filter, setFilter] = useState<Filter>('all');
  useOpenParams((p) => { if (p.get('filter') === 'pending') setFilter('pending'); });
  const [fbOrder, setFbOrder] = useState<Order | null>(null);

  const reloadAll = () => orders.reload();

  const earnOne = async (o: Order) => {
    try {
      const r = await api<Earned>(`/api/orders/${o.id}/earn`, { method: 'POST' });
      notify((r.created ? 'Đã tạo khách mới và cộng ' : 'Đã cộng ') + money(r.amount) + ' cho ' + r.customerName, 'love');
      await reloadAll();
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const earnAll = async () => {
    const p = orders.data?.pending;
    if (!p?.count) return;
    if (!(await confirm({ title: 'Tích điểm hàng loạt', text: `Cộng điểm cho ${p.count} đơn chưa tích điểm (tổng ${money(p.total)}) vào sổ khách hàng?`, confirmText: 'Tích điểm' }))) return;
    try {
      const r = await api<{ count: number }>('/api/orders/earn-all', { method: 'POST' });
      notify(`Đã tích điểm cho ${r.count} đơn.`, 'love');
      await reloadAll();
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const remove = async (o: Order) => {
    if (!(await confirm({ title: 'Xoá đơn', text: `Xoá đơn của ${o.customer_name} (${money(o.total)})?`, confirmText: 'Xoá đơn', danger: true }))) return;
    let revert = false;
    if (o.points_added > 0 && o.customer_id) {
      revert = await confirm({
        title: 'Trừ lại điểm?',
        text: `Đơn này đã được cộng ${money(o.points_added)} vào sổ tích điểm. Trừ lại số tiền này khỏi khách?`,
        confirmText: 'Trừ lại điểm', cancelText: 'Giữ điểm',
      });
    }
    try {
      const r = await api<{ reverted: boolean }>(`/api/orders/${o.id}${revert ? '?revert=1' : ''}`, { method: 'DELETE' });
      notify(r.reverted ? 'Đã xoá đơn và trừ lại điểm.' : 'Đã xoá đơn.');
      await reloadAll();
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const list = orders.data?.orders ?? [];
  const pending = orders.data?.pending;
  const shown = list.filter((o) => (filter === 'pending' ? isPending(o) : filter === 'feedback' ? !!o.feedback?.length : true));
  const days = new Map<string, Order[]>();
  for (const o of shown) {
    const k = o.created_at.slice(0, 10);
    days.set(k, [...(days.get(k) ?? []), o]);
  }

  return (
    <>
      <div className="toolbar">
        <input className="search" type="search" placeholder="Tìm tên / sđt…" aria-label="Tìm đơn" value={search} onChange={(e) => setSearch(e.target.value)} />
        <FilterChips label="Lọc đơn" value={filter} onChange={setFilter} options={[
          { key: 'all', label: 'Tất cả' },
          { key: 'pending', label: 'Chưa tích điểm', count: pending?.count },
          { key: 'feedback', label: 'Có feedback' },
        ]} />
        <span className="toolbar-note">{shown.length} đơn{list.length >= 200 ? ' (trong 200 đơn gần nhất)' : ''}</span>
      </div>

      {filter === 'pending' && !!pending?.count && (
        <div className="callout">
          <span>{pending.count} đơn chưa tích, tổng <b>{money(pending.total)}</b></span>
          <button className="btn secondary small" type="button" onClick={earnAll}>Tích điểm tất cả</button>
        </div>
      )}
      {orders.error && <div className="error-box">{orders.error}</div>}
      {!orders.data ? !orders.error && <Empty title="Đang tải…" /> : !shown.length ? (
        <Empty coat="ca" pose={q || filter !== 'all' ? 'sit' : 'sleep'} title={q || filter !== 'all' ? 'Không có đơn nào khớp' : 'Chưa có đơn nào'}
          hint={q ? 'Thử tìm bằng tên hoặc sđt khác.' : filter !== 'all' ? 'Chọn “Tất cả” để xem mọi đơn.' : 'Tạo đơn đầu tiên, mèo sẽ dậy làm việc ngay.'}>
          {!q && filter === 'all' && <Link className="btn primary" href="/orders/new"><Icon name="plus" />Tạo đơn đầu tiên</Link>}
        </Empty>
      ) : [...days].map(([day, rows]) => (
        <section className="day" key={day}>
          <div className="day-head"><h2>{dayLabel(day)}</h2><span>{rows.length} đơn · <b>{money(rows.reduce((s, o) => s + o.total, 0))}</b></span></div>
          <div className="cards">
            {rows.map((o) => (
              <article className="card" key={o.id}>
                <div className="order-top">
                  <div>
                    <div className="customer-name">{o.customer_name}</div>
                    <div className="customer-meta">{o.created_at.slice(11, 16)}{o.phone && <> · <a className="tel" href={`tel:${o.phone.replace(/[^\d+]/g, '')}`}>{o.phone}</a></>}{o.address && <><br />{o.address}</>}</div>
                  </div>
                  <div className="money">{money(o.total)}</div>
                </div>
                <div className="order-items">
                  {o.items.map((l, i) => <div className="oi" key={i}><span>{withSize(l.name, l.size)} <span className="muted">× {l.qty}</span></span><span>{money(l.price * l.qty)}</span></div>)}
                  {o.custom_amount > 0 && <div className="oi"><span>Custom{o.custom_note ? ` · ${o.custom_note}` : ''}</span><span>{money(o.custom_amount)}</span></div>}
                  {o.custom_amount > 0 && o.items_total > 0 && <div className="muted">(Tiền món {money(o.items_total)} không tính vì đã nhập custom)</div>}
                </div>
                {o.feedback?.some((f) => f.comment) && (
                  <div className="order-fb">
                    {o.feedback.filter((f) => f.comment).map((f, i) => <div key={i}><b>{f.item_name || 'Cả đơn'}</b> {f.rating}★ · “{f.comment}”</div>)}
                  </div>
                )}
                <div className="card-foot">
                  {isPending(o) ? <button className="btn secondary small" onClick={() => earnOne(o)}><Icon name="star" size={14} />Tích điểm</button>
                    : o.points_added > 0 && <span className="badge ok">Đã tích điểm</span>}
                  <button className="btn ghost small" onClick={() => setFbOrder(o)}>
                    {o.feedback?.length ? `★ ${Math.round((o.feedback.reduce((s, f) => s + f.rating, 0) / o.feedback.length) * 10) / 10}` : 'Feedback'}
                  </button>
                  <MoreMenu label={`Thao tác với đơn của ${o.customer_name}`} items={[
                    { label: o.feedback?.length ? 'Sửa feedback' : 'Ghi feedback', icon: 'chat', onClick: () => setFbOrder(o) },
                    { label: 'Xoá đơn', icon: 'x', danger: true, owner: true, onClick: () => remove(o) },
                  ]} />
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
      {fbOrder && <OrderFeedbackModal order={fbOrder} onClose={() => setFbOrder(null)} onSaved={() => orders.reload()} />}
    </>
  );
}