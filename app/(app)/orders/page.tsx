'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { Order } from '@/lib/types';
import { ACTIVE, STATUS_LABEL, nextStep, orderCode, orderParts, prevStep, type OrderStatus } from '@/lib/order-status';
import { withSize } from '@/lib/sizes';
import { Icon } from '@/components/icons';
import { Empty, FilterChips, MoreMenu, api, dateVi, money, todayIso, useApi, useMounted, useOpenParams, useUi } from '@/components/ui';
import { useTransfers } from '@/components/transfers';

// Hộp thoại thu tiền (mã QR) / feedback chỉ tải khi mở
const OrderFeedbackModal = dynamic(() => import('@/components/feedback').then((m) => m.OrderFeedbackModal), { ssr: false });
const PayModal = dynamic(() => import('@/components/pay').then((m) => m.PayModal), { ssr: false });

interface OrdersResponse {
  orders: Order[]; pending: { count: number; total: number };
  counts: { active: number; unpaid: number; unpaid_total: number };
}
interface Earned { customerName: string; created: boolean; pending: number; amount: number }
type Filter = 'active' | 'unpaid' | 'all' | 'pending' | 'feedback';
const FILTERS: Filter[] = ['active', 'unpaid', 'all', 'pending', 'feedback'];
const REFRESH_MS = 30_000;

const canEarn = (o: Order) => o.status !== 'cancelled' && !o.points_added && o.total > o.ship_fee;
const isUnpaid = (o: Order) => o.status !== 'cancelled' && !o.paid_at && o.total > 0;

function dayLabel(iso: string) {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const y = new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  return iso === todayIso() ? 'Hôm nay' : iso === y ? 'Hôm qua' : dateVi(iso);
}

// Phụ thuộc ngày hôm nay nên chỉ vẽ ở trình duyệt
export default function OrdersGate() {
  return useMounted() ? <OrdersPage /> : <Empty title="Đang tải…" />;
}

function OrdersPage() {
  const { notify, confirm } = useUi();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  const [filter, setFilter] = useState<Filter>('active');
  useOpenParams((p) => {
    const f = p.get('filter') as Filter;
    if (FILTERS.includes(f)) setFilter(f);
  });

  const url = '/api/orders' + (filter === 'all' ? (q ? `?q=${encodeURIComponent(q)}` : '') : `?view=${filter}${q ? `&q=${encodeURIComponent(q)}` : ''}`);
  const [info, setInfo] = useState<OrdersResponse | null>(null);
  return (
    <>
      <div className="toolbar">
        <input className="search" type="search" placeholder="Tên, SĐT, mã đơn…" aria-label="Tìm đơn" value={search}
          onChange={(e) => { setSearch(e.target.value); if (filter === 'active') setFilter('all'); }} />
        <FilterChips label="Lọc đơn" value={filter} onChange={setFilter} options={[
          { key: 'active', label: 'Cần làm', count: info?.counts.active },
          { key: 'unpaid', label: 'Chưa trả', count: info?.counts.unpaid },
          { key: 'all', label: 'Tất cả' },
          { key: 'pending', label: 'Chưa tích điểm', count: info?.pending.count },
          { key: 'feedback', label: 'Có feedback' },
        ]} />
        {(q || filter === 'all') && <span className="toolbar-note">{info?.orders.length ?? 0} đơn{(info?.orders.length ?? 0) >= 200 ? ' (200 đơn gần nhất)' : ''}</span>}
      </div>
      {/* key: đổi bộ lọc thì vẽ lại từ đầu, không hiện nhầm đơn của bộ lọc trước */}
      <OrderList key={url} {...{ url, q, filter, notify, confirm, router }} onData={setInfo} />
    </>
  );
}

function OrderList({ url, q, filter, notify, confirm, router, onData }: {
  url: string; q: string; filter: Filter;
  notify: ReturnType<typeof useUi>['notify']; confirm: ReturnType<typeof useUi>['confirm']; router: ReturnType<typeof useRouter>;
  onData: (d: OrdersResponse) => void;
}) {
  const orders = useApi<OrdersResponse>(url);
  const [fbOrder, setFbOrder] = useState<Order | null>(null);
  const [payId, setPayId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const reload = orders.reload;

  // Nhiều máy cùng xem: tự cập nhật, và cập nhật ngay khi có chuyển khoản
  const newest = useTransfers()[0]?.id ?? 0;
  const firstTransfer = useRef(newest);
  useEffect(() => {
    if (newest !== firstTransfer.current) { firstTransfer.current = newest; reload(); }
  }, [newest, reload]);
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) reload(); }, REFRESH_MS);
    return () => clearInterval(t);
  }, [reload]);

  const run = async (o: Order, fn: () => Promise<string>, kind?: 'love') => {
    setBusyId(o.id);
    try {
      const msg = await fn();
      await reload();
      notify(msg, kind);
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setBusyId(null);
    }
  };

  const move = (o: Order, status: OrderStatus) => run(o, async () => {
    await api(`/api/orders/${o.id}`, { method: 'PATCH', json: { status } });
    return status === 'done' && isUnpaid(o) ? `Đơn của ${o.customer_name} đã xong nhưng chưa trả tiền.`
      : o.status === 'cancelled' ? `Đã mở lại đơn của ${o.customer_name}.` : `${o.customer_name}: ${STATUS_LABEL[status].toLocaleLowerCase('vi')}.`;
  });

  const cancel = async (o: Order) => {
    if (!(await confirm({
      title: 'Huỷ đơn', danger: true, confirmText: 'Huỷ đơn', cancelText: 'Giữ đơn',
      text: `Huỷ đơn của ${o.customer_name} (${money(o.total)})? Đơn vẫn được lưu nhưng không tính vào doanh thu${o.points_added > 0 ? ', điểm đã cộng sẽ bị trừ lại' : ''}.${o.paid_amount > 0 ? ' Khách đã trả tiền, nhớ hoàn lại.' : ''}`,
    }))) return;
    run(o, async () => {
      const r = await api<{ giftAlreadyTaken: number }>(`/api/orders/${o.id}`, { method: 'PATCH', json: { status: 'cancelled' } });
      return r.giftAlreadyTaken ? `Đã huỷ. Không trừ lại được ${money(r.giftAlreadyTaken)} điểm vì khách đã đổi quà.` : 'Đã huỷ đơn.';
    });
  };

  const unpay = async (o: Order) => {
    if (!(await confirm({ title: 'Bỏ đánh dấu đã trả', text: `Chuyển đơn của ${o.customer_name} về chưa trả tiền?`, confirmText: 'Chưa trả tiền' }))) return;
    run(o, async () => { await api(`/api/orders/${o.id}/pay`, { method: 'DELETE' }); return 'Đã chuyển về chưa trả tiền.'; });
  };

  const earnOne = (o: Order) => run(o, async () => {
    const r = await api<Earned>(`/api/orders/${o.id}/earn`, { method: 'POST' });
    return (r.created ? 'Đã tạo khách mới và cộng ' : 'Đã cộng ') + money(r.amount) + ' cho ' + r.customerName;
  }, 'love');

  const earnAll = async () => {
    const p = orders.data?.pending;
    if (!p?.count) return;
    if (!(await confirm({ title: 'Tích điểm hàng loạt', text: `Cộng điểm cho ${p.count} đơn chưa tích điểm (tổng ${money(p.total)}) vào sổ khách hàng?`, confirmText: 'Tích điểm' }))) return;
    try {
      const r = await api<{ count: number }>('/api/orders/earn-all', { method: 'POST' });
      notify(`Đã tích điểm cho ${r.count} đơn.`, 'love');
      await reload();
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const remove = async (o: Order) => {
    if (!(await confirm({ title: 'Xoá hẳn đơn', text: `Xoá hẳn đơn của ${o.customer_name} (${money(o.total)})? Nếu khách đổi ý, nên dùng Huỷ đơn để còn lưu lại.`, confirmText: 'Xoá hẳn', danger: true }))) return;
    let revert = false;
    if (o.status !== 'cancelled' && o.points_added > 0 && o.customer_id) {
      revert = await confirm({
        title: 'Trừ lại điểm?',
        text: `Đơn này đã được cộng ${money(o.points_added)} vào sổ tích điểm. Trừ lại số tiền này khỏi khách?`,
        confirmText: 'Trừ lại điểm', cancelText: 'Giữ điểm',
      });
    }
    run(o, async () => {
      const r = await api<{ reverted: boolean }>(`/api/orders/${o.id}${revert ? '?revert=1' : ''}`, { method: 'DELETE' });
      return r.reverted ? 'Đã xoá đơn và trừ lại điểm.' : 'Đã xoá đơn.';
    });
  };

  const list = orders.data?.orders ?? [];
  useEffect(() => { if (orders.data) onData(orders.data); }, [orders.data, onData]);
  const pending = orders.data?.pending;

  // Cần làm: nhóm theo bước, đơn cũ trước. Còn lại: nhóm theo ngày.
  const groups: { key: string; title: string; rows: Order[] }[] = [];
  if (filter === 'active') {
    for (const s of ACTIVE) {
      const rows = list.filter((o) => o.status === s);
      if (rows.length) groups.push({ key: s, title: STATUS_LABEL[s], rows });
    }
  } else {
    for (const o of list) {
      const k = o.created_at.slice(0, 10);
      const g = groups.find((x) => x.key === k);
      if (g) g.rows.push(o);
      else groups.push({ key: k, title: dayLabel(k), rows: [o] });
    }
  }
  const sum = (rows: Order[]) => rows.reduce((s, o) => (o.status === 'cancelled' ? s : s + o.total), 0);

  const emptyTitle = q ? 'Không có đơn nào khớp' : { active: 'Không còn đơn nào cần làm', unpaid: 'Đơn nào cũng đã trả tiền', pending: 'Đơn nào cũng đã tích điểm', feedback: 'Chưa có feedback nào', all: 'Chưa có đơn nào' }[filter];

  return (
    <>
      {filter === 'pending' && !!pending?.count && (
        <div className="callout">
          <span>{pending.count} đơn chưa tích, tổng <b>{money(pending.total)}</b></span>
          <button className="btn secondary small" type="button" onClick={earnAll}>Tích điểm tất cả</button>
        </div>
      )}
      {filter === 'unpaid' && !!orders.data?.counts.unpaid && (
        <div className="callout"><span>{orders.data.counts.unpaid} đơn chưa trả, còn phải thu <b>{money(orders.data.counts.unpaid_total)}</b></span></div>
      )}
      {orders.error && <div className="error-box">{orders.error}</div>}
      {!orders.data ? !orders.error && <Empty title="Đang tải…" /> : !list.length ? (
        <Empty coat="ca" pose={q ? 'sit' : 'sleep'} title={emptyTitle}
          hint={q ? 'Thử tìm bằng tên, SĐT hoặc mã đơn khác.' : filter === 'active' ? 'Đơn mới sẽ hiện ở đây. Đơn cũ nằm trong “Tất cả”.' : undefined}>
          {!q && (filter === 'active' || filter === 'all') && <Link className="btn primary" href="/orders/new"><Icon name="plus" />Tạo đơn</Link>}
        </Empty>
      ) : groups.map((g) => (
        <section className="day" key={g.key}>
          <div className="day-head">
            <h2>{g.title}</h2>
            <span>
              {filter === 'active' && g.key === 'shipping' && g.rows.some((o) => o.address) && (
                <><Link href="/delivery" className="text-link day-link"><Icon name="route" size={14} />Lộ trình giao</Link> · </>
              )}
              {g.rows.length} đơn · <b>{money(sum(g.rows))}</b>
            </span>
          </div>
          <div className="cards">
            {g.rows.map((o) => {
              const next = nextStep(o);
              const back = prevStep(o);
              const busy = busyId === o.id;
              const when = (filter === 'active' && o.created_at.slice(0, 10) !== todayIso() ? dateVi(o.created_at) + ' ' : '') + o.created_at.slice(11, 16);
              const reducer = o.custom_amount > 0 || orderParts(o).ship > 0 || o.discount > 0;
              return (
                <article className={'card order-card' + (o.status === 'cancelled' ? ' cancelled' : '')} key={o.id}>
                  <div className="order-top">
                    <div>
                      <div className="customer-name">{o.customer_name}</div>
                      <div className="customer-meta">{orderCode(o.id)} · {when}{o.phone && <> · <a className="tel" href={`tel:${o.phone.replace(/[^\d+]/g, '')}`}>{o.phone}</a></>}{o.address && <><br />{o.address}</>}</div>
                    </div>
                    <div className="money">{money(o.total)}</div>
                  </div>
                  <div className="order-badges">
                    {filter !== 'active' && <span className={'badge st-' + o.status}>{STATUS_LABEL[o.status]}</span>}
                    {o.status !== 'cancelled' && o.total > 0 && (o.paid_at
                      ? <span className="badge ok">Đã trả{o.paid_method === 'cash' ? ' · tiền mặt' : o.paid_method === 'bank' ? ' · CK' : ''}</span>
                      : <span className="badge">{o.paid_amount > 0 ? `Còn thiếu ${money(o.total - o.paid_amount)}` : 'Chưa trả'}</span>)}
                    {o.status === 'cancelled' && o.paid_amount > 0 && <span className="badge bad">Đã nhận {money(o.paid_amount)}</span>}
                    {filter !== 'active' && o.points_added > 0 && <span className="badge ok">Đã tích điểm</span>}
                  </div>
                  <div className="order-items">
                    {o.items.map((l) => <div className="oi" key={l.id}><span>{withSize(l.name, l.size)} <span className="muted">× {l.qty}</span></span><span>{money(l.price * l.qty)}</span></div>)}
                    {o.custom_amount > 0 && <div className="oi"><span>Tiền nhập tay</span><span>{money(o.custom_amount)}</span></div>}
                    {orderParts(o).ship > 0 && <div className="oi"><span>Phí ship</span><span>{money(orderParts(o).ship)}</span></div>}
                    {orderParts(o).manual > 0 && <div className="oi"><span>Giảm giá</span><span>−{money(orderParts(o).manual)}</span></div>}
                    {o.promo_amount > 0 && <div className="oi"><span>KM: {o.promo_name}</span><span>−{money(o.promo_amount)}</span></div>}
                    {reducer && o.custom_amount > 0 && o.items_total > 0 && <div className="muted">(Tiền món {money(o.items_total)} không tính vì đã nhập tay)</div>}
                    {o.custom_note && <div className="order-note">{o.custom_note}</div>}
                  </div>
                  {o.feedback?.some((f) => f.comment) && (
                    <div className="order-fb">
                      {o.feedback.filter((f) => f.comment).map((f, i) => <div key={i}><b>{f.item_name || 'Cả đơn'}</b> {f.rating}★ · “{f.comment}”</div>)}
                    </div>
                  )}
                  <div className="card-foot">
                    {next && <button type="button" className="btn secondary small step-btn" disabled={busy} onClick={() => move(o, next.status)}>{next.label}</button>}
                    {isUnpaid(o) && <button type="button" className={'btn small ' + (next ? 'ghost' : 'secondary')} disabled={busy} onClick={() => setPayId(o.id)}><Icon name="bank" size={15} />Thu tiền</button>}
                    {filter === 'pending' && canEarn(o) && <button type="button" className="btn secondary small" disabled={busy} onClick={() => earnOne(o)}><Icon name="star" size={14} />Tích điểm</button>}
                    {o.status === 'done' && !isUnpaid(o) && filter !== 'pending' && (
                      <button type="button" className="btn ghost small" onClick={() => setFbOrder(o)}>
                        {o.feedback?.length ? `★ ${Math.round((o.feedback.reduce((s, f) => s + f.rating, 0) / o.feedback.length) * 10) / 10}` : 'Ghi feedback'}
                      </button>
                    )}
                    <MoreMenu label={`Thao tác với đơn của ${o.customer_name}`} items={[
                      ...(o.status !== 'cancelled' ? [{ label: 'Sửa đơn', icon: 'pencil' as const, onClick: () => router.push(`/orders/${o.id}/edit`) }] : []),
                      ...(canEarn(o) ? [{ label: 'Tích điểm', icon: 'star' as const, onClick: () => earnOne(o) }] : []),
                      ...(o.status === 'done' ? [{ label: o.feedback?.length ? 'Sửa feedback' : 'Ghi feedback', icon: 'chat' as const, onClick: () => setFbOrder(o) }] : []),
                      ...(back ? [{ label: o.status === 'cancelled' ? 'Mở lại đơn' : `Lùi về ${STATUS_LABEL[back].toLocaleLowerCase('vi')}`, icon: 'back' as const, onClick: () => move(o, back) }] : []),
                      ...(o.paid_at && o.paid_method ? [{ label: 'Bỏ đánh dấu đã trả', icon: 'bank' as const, onClick: () => unpay(o) }] : []),
                      ...(o.status !== 'cancelled' ? [{ label: 'Huỷ đơn', icon: 'x' as const, danger: true, onClick: () => cancel(o) }]
                        : [{ label: 'Xoá hẳn đơn', icon: 'x' as const, danger: true, owner: true, onClick: () => remove(o) }]),
                    ]} />
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}
      {fbOrder && <OrderFeedbackModal order={fbOrder} onClose={() => setFbOrder(null)} onSaved={() => reload()} />}
      {payId !== null && <PayModal orderId={payId} onClose={() => setPayId(null)} onPaid={() => reload()} />}
    </>
  );
}
