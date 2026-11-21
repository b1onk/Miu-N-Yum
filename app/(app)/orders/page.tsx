'use client';

import { useEffect, useState } from 'react';
import type { Customer, MenuItem, Order } from '@/lib/types';
import { Empty, api, dateTimeVi, money, useApi, useUi } from '@/components/ui';
import { OrderFeedbackModal } from '@/components/feedback';

interface DraftLine { menuId: number; name: string; price: number; qty: number }
interface OrdersResponse { orders: Order[]; pending: { count: number; total: number } }
interface Earned { customerName: string; created: boolean; pending: number; amount: number }

export default function OrdersPage() {
  const { notify, confirm } = useUi();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const orders = useApi<OrdersResponse>('/api/orders' + (q ? `?q=${encodeURIComponent(q)}` : ''));
  const menu = useApi<MenuItem[]>('/api/menu');
  const customers = useApi<Customer[]>('/api/customers');

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [lineMenu, setLineMenu] = useState('');
  const [lineQty, setLineQty] = useState('1');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [custom, setCustom] = useState('');
  const [note, setNote] = useState('');
  const [earn, setEarn] = useState(true);
  const [busy, setBusy] = useState(false);
  const [fbOrder, setFbOrder] = useState<Order | null>(null);

  const menuList = menu.data ?? [];
  const selectedMenu = menuList.find((m) => String(m.id) === lineMenu) ?? menuList[0];
  const itemsTotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const customAmount = Math.max(0, Math.floor(Number(custom) || 0));
  const total = customAmount || itemsTotal;

  const addLine = () => {
    const qty = Math.floor(Number(lineQty));
    if (!selectedMenu) return notify('Hãy chọn món.');
    if (!Number.isFinite(qty) || qty < 1) return notify('Số lượng phải từ 1 trở lên.');
    setLines((ls) => {
      const ex = ls.find((l) => l.menuId === selectedMenu.id);
      return ex
        ? ls.map((l) => (l === ex ? { ...l, qty: l.qty + qty } : l))
        : [...ls, { menuId: selectedMenu.id, name: selectedMenu.name, price: selectedMenu.price, qty }];
    });
    setLineQty('1');
  };

  const reloadAll = () => Promise.all([orders.reload(), customers.reload()]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lines.length && !customAmount) return notify('Hãy chọn món hoặc nhập thành tiền custom.');
    setBusy(true);
    try {
      const r = await api<{ total: number; earned: Earned | null }>('/api/orders', {
        method: 'POST',
        json: { name, phone, address, items: lines.map((l) => ({ menuId: l.menuId, qty: l.qty })), custom: customAmount, customNote: note, earn },
      });
      let msg = 'Đã lưu đơn: ' + money(r.total);
      if (r.earned) {
        msg += r.earned.created ? ' · Đã tạo khách mới và cộng điểm' : ' · Đã cộng điểm';
        if (r.earned.pending) msg += ` · Khách đủ điều kiện đổi ${r.earned.pending} lượt quà!`;
      }
      notify(msg);
      setName(''); setPhone(''); setAddress(''); setLines([]); setCustom(''); setNote(''); setEarn(true);
      await reloadAll();
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const earnOne = async (o: Order) => {
    try {
      const r = await api<Earned>(`/api/orders/${o.id}/earn`, { method: 'POST' });
      notify((r.created ? 'Đã tạo khách mới và cộng ' : 'Đã cộng ') + money(r.amount) + ' cho ' + r.customerName);
      await reloadAll();
    } catch (err) {
      notify((err as Error).message);
    }
  };

  const earnAll = async () => {
    const p = orders.data?.pending;
    if (!p?.count) return;
    if (!(await confirm({ title: 'Tích điểm hàng loạt', text: `Cộng điểm cho ${p.count} đơn chưa tích điểm (tổng ${money(p.total)}) vào sổ khách hàng?`, confirmText: 'Tích điểm' }))) return;
    try {
      const r = await api<{ count: number }>('/api/orders/earn-all', { method: 'POST' });
      notify(`Đã tích điểm cho ${r.count} đơn.`);
      await reloadAll();
    } catch (err) {
      notify((err as Error).message);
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
      notify((err as Error).message);
    }
  };

  const list = orders.data?.orders ?? [];
  const pending = orders.data?.pending;

  return (
    <main className="layout wide">
      <section className="panel">
        <h2>Lưu đơn mới</h2>
        <p className="sub">Chọn món trong thực đơn hoặc nhập tiền custom cho món ngoài thực đơn.</p>
        <form onSubmit={submit}>
          <div className="field">
            <label htmlFor="orderName">Tên khách</label>
            <input id="orderName" list="customerNames" placeholder="Gõ tên hoặc chọn khách đã lưu" maxLength={100} required value={name} onChange={(e) => setName(e.target.value)} />
            <datalist id="customerNames">{(customers.data ?? []).map((c) => <option key={c.id} value={c.name} />)}</datalist>
          </div>
          <div className="field">
            <label htmlFor="orderPhone">Số điện thoại</label>
            <input id="orderPhone" type="tel" inputMode="tel" placeholder="09xx xxx xxx" maxLength={20} value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="orderAddress">Địa chỉ</label>
            <textarea id="orderAddress" placeholder="Số nhà, đường, phường, quận..." maxLength={300} value={address} onChange={(e) => setAddress(e.target.value)} />
          </div>

          <div className="field">
            <label htmlFor="lineMenu">Món trong thực đơn</label>
            <div className="add-line">
              <select id="lineMenu" disabled={!menuList.length} value={selectedMenu ? String(selectedMenu.id) : ''} onChange={(e) => setLineMenu(e.target.value)}>
                {!menuList.length && <option value="">(Thực đơn trống)</option>}
                {menuList.map((m) => <option key={m.id} value={m.id}>{m.name} — {money(m.price)}</option>)}
              </select>
              <input type="number" min={1} step={1} aria-label="Số lượng" value={lineQty} onChange={(e) => setLineQty(e.target.value)} />
              <button className="btn secondary" type="button" disabled={!menuList.length} onClick={addLine}>Thêm</button>
            </div>
            <div className="lines">
              {lines.map((l, i) => (
                <div className="line" key={l.menuId}>
                  <span><b>{l.name}</b> · {money(l.price)} × {l.qty}</span>
                  <span>{money(l.price * l.qty)}
                    <button type="button" aria-label="Xoá món" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>✕</button>
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="field">
            <label htmlFor="orderCustom">Thành tiền custom (đ) — món ngoài thực đơn</label>
            <input id="orderCustom" type="number" min={0} step={1} placeholder="Để trống nếu dùng tiền món" value={custom} onChange={(e) => setCustom(e.target.value)} />
            <div className="hint">Nếu nhập số này, tổng đơn sẽ lấy theo tiền custom thay cho (tiền món × số lượng).</div>
          </div>
          <div className="field">
            <label htmlFor="orderNote">Ghi chú món custom</label>
            <input id="orderNote" placeholder="Ví dụ: Bánh kem theo yêu cầu" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>

          <label style={{ display: 'flex', gap: 9, alignItems: 'flex-start', fontSize: 13, lineHeight: 1.45, margin: '6px 0 0', cursor: 'pointer' }}>
            <input type="checkbox" checked={earn} onChange={(e) => setEarn(e.target.checked)} style={{ marginTop: 3 }} />
            <span><b>Cộng vào sổ tích điểm</b><br /><span className="hint">Tự cộng tổng đơn vào khách trùng tên; nếu chưa có sẽ tự tạo khách mới.</span></span>
          </label>

          <div className="total-box">
            <div className="total-row"><span>Tiền món × số lượng</span><span>{money(itemsTotal)}</span></div>
            <div className="total-row"><span>Tiền custom</span><span>{customAmount ? money(customAmount) : '—'}</span></div>
            <div className="total-final"><span>Tổng đơn</span><span>{money(total)}</span></div>
          </div>
          <button className="btn primary full" type="submit" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu đơn'}</button>
        </form>
      </section>

      <section className="panel">
        <div className="table-head">
          <div><h2>Đơn đã lưu</h2><p className="sub" style={{ margin: '5px 0 0' }}>{list.length} đơn{list.length >= 200 ? ' gần nhất' : ''}</p></div>
          <input className="search" placeholder="Tìm tên / sđt..." aria-label="Tìm đơn" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {!!pending?.count && (
          <button className="btn secondary full" type="button" onClick={earnAll} style={{ marginBottom: 12 }}>
            Tích điểm {pending.count} đơn chưa tích ({money(pending.total)})
          </button>
        )}
        {orders.error && <div className="error-box">{orders.error}</div>}
        <div className="customer-list">
          {!orders.data ? <Empty icon="⏳" title="Đang tải…" /> : !list.length ? (
            <Empty icon="🧾" title={q ? 'Không tìm thấy đơn' : 'Chưa có đơn nào'} hint={q ? 'Thử tìm bằng tên hoặc sđt khác.' : 'Lưu đơn đầu tiên ở bên trái.'} />
          ) : list.map((o) => (
            <article className="order" key={o.id}>
              <div className="order-top">
                <div>
                  <div className="customer-name">
                    {o.customer_name}
                    {o.custom_amount > 0 && <span className="badge">Tiền custom</span>}
                    {o.points_added > 0 && <span className="badge ok">Đã tích điểm</span>}
                    {!!o.feedback?.length && (
                      <span className="badge fb" title={o.feedback.map((f) => `${f.item_name || 'Cả đơn'}: ${f.rating}★${f.comment ? ' – ' + f.comment : ''}`).join(' · ')}>
                        ★ {Math.round((o.feedback.reduce((s, f) => s + f.rating, 0) / o.feedback.length) * 10) / 10}
                      </span>
                    )}
                  </div>
                  <div className="customer-meta">
                    {dateTimeVi(o.created_at)}{o.phone && <> · {o.phone}</>}
                    {o.address && <><br />{o.address}</>}
                  </div>
                </div>
                <div className="money">{money(o.total)}</div>
              </div>
              <div className="order-items">
                {o.items.map((l, i) => <div className="oi" key={i}><span>{l.name} <span className="muted">× {l.qty}</span></span><span>{money(l.price * l.qty)}</span></div>)}
                {o.custom_amount > 0 && <div className="oi"><span>Custom{o.custom_note ? ` · ${o.custom_note}` : ''}</span><span>{money(o.custom_amount)}</span></div>}
                {o.custom_amount > 0 && o.items_total > 0 && (
                  <div style={{ color: 'var(--muted)' }}>(Tiền món {money(o.items_total)} không tính vì đã nhập custom)</div>
                )}
              </div>
              {o.feedback?.some((f) => f.comment) && (
                <div className="order-fb">
                  {o.feedback.filter((f) => f.comment).map((f, i) => <div key={i}><b>{f.item_name || 'Cả đơn'}</b> {f.rating}★ · “{f.comment}”</div>)}
                </div>
              )}
              <div className="customer-buttons" style={{ margin: 0 }}>
                {!o.points_added && o.total > 0 && <button className="btn primary small" onClick={() => earnOne(o)}>Tích điểm</button>}
                <button className="btn ghost small" onClick={() => setFbOrder(o)}>{o.feedback?.length ? 'Sửa feedback' : 'Feedback'}</button>
                <button className="btn danger small" onClick={() => remove(o)}>Xoá đơn</button>
              </div>
            </article>
          ))}
        </div>
      </section>
      {fbOrder && <OrderFeedbackModal order={fbOrder} onClose={() => setFbOrder(null)} onSaved={() => orders.reload()} />}
    </main>
  );
}
