'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { Customer, MenuItem } from '@/lib/types';
import { Cat, CountUp } from '@/components/cats';
import { Icon } from '@/components/icons';
import { emptyDraft, readDraft, writeDraft, type Draft } from '@/components/order-draft';
import { Empty, api, money, useApi, useUi } from '@/components/ui';

interface Earned { customerName: string; created: boolean; pending: number; amount: number }

export default function NewOrderPage() {
  const { notify } = useUi();
  const menu = useApi<MenuItem[]>('/api/menu');
  const customers = useApi<Customer[]>('/api/customers');
  const [d, setD] = useState<Draft>(readDraft);
  // Mở sẵn phần đã điền dở từ lần trước
  const [opened] = useState({ ship: !!(d.phone || d.address), custom: !!(d.custom || d.note) });
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<{ name: string; total: number; msg: string } | null>(null);
  const cart = useRef<HTMLFormElement>(null);
  useEffect(() => writeDraft(d), [d]);
  const set = (patch: Partial<Draft>) => { setSaved(null); setD((x) => ({ ...x, ...patch })); };

  const itemsTotal = d.lines.reduce((s, l) => s + l.price * l.qty, 0);
  const count = d.lines.reduce((s, l) => s + l.qty, 0);
  const customAmount = Math.max(0, Math.floor(Number(d.custom) || 0));
  const total = customAmount || itemsTotal;
  const known = customers.data?.find((c) => c.name.trim().toLocaleLowerCase('vi') === d.name.trim().toLocaleLowerCase('vi'));

  const change = (m: { id: number; name: string; price: number }, delta: number) => {
    setSaved(null);
    setD((x) => {
      const ex = x.lines.find((l) => l.menuId === m.id);
      if (!ex) return delta > 0 ? { ...x, lines: [...x.lines, { menuId: m.id, name: m.name, price: m.price, qty: delta }] } : x;
      const qty = ex.qty + delta;
      return { ...x, lines: qty > 0 ? x.lines.map((l) => (l === ex ? { ...l, qty } : l)) : x.lines.filter((l) => l !== ex) };
    });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!d.lines.length && !customAmount) return notify('Hãy chọn món hoặc nhập tiền món ngoài thực đơn.', 'err');
    setBusy(true);
    try {
      const r = await api<{ total: number; earned: Earned | null }>('/api/orders', {
        method: 'POST',
        json: { name: d.name, phone: d.phone, address: d.address, items: d.lines.map((l) => ({ menuId: l.menuId, qty: l.qty })), custom: customAmount, customNote: d.note, earn: d.earn },
      });
      let msg = 'Chưa cộng điểm.';
      if (r.earned) {
        msg = r.earned.created ? 'Đã tạo khách mới và cộng điểm.' : 'Đã cộng điểm.';
        if (r.earned.pending) msg += ` Khách đủ điều kiện đổi ${r.earned.pending} lượt quà!`;
      }
      notify('Đã lưu đơn ' + money(r.total), 'love');
      setSaved({ name: d.name, total: r.total, msg });
      setD(emptyDraft());
      setSearch('');
      customers.reload();
      requestAnimationFrame(() => cart.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const q = search.trim().toLocaleLowerCase('vi');
  const list = (menu.data ?? []).filter((m) => m.name.toLocaleLowerCase('vi').includes(q));

  return (
    <div className="pos">
      <section className="pos-menu">
        <input className="search full" type="search" placeholder="Tìm món…" aria-label="Tìm món" value={search} onChange={(e) => setSearch(e.target.value)} />
        {menu.error && <div className="error-box">{menu.error}</div>}
        {!menu.data ? !menu.error && <Empty title="Đang lấy thực đơn…" /> : !list.length ? (
          <Empty coat="ca" pose="sit" title={menu.data.length ? 'Không tìm thấy món' : 'Thực đơn đang trống'} hint={menu.data.length ? 'Thử tìm bằng tên khác.' : undefined}>
            {!menu.data.length && <Link className="btn primary" href="/menu?add=1">Thêm món</Link>}
          </Empty>
        ) : (
          <div className="tiles">
            {list.map((m) => {
              const qty = d.lines.find((l) => l.menuId === m.id)?.qty ?? 0;
              return (
                <button key={m.id} type="button" className={'tile' + (qty ? ' picked' : '')} onClick={() => change(m, 1)} aria-label={`Thêm ${m.name}, ${money(m.price)}${qty ? `, đã chọn ${qty}` : ''}`}>
                  <span className="tile-name">{m.name}</span>
                  <span className="tile-price">{money(m.price)}</span>
                  {qty ? <span key={qty} className="tile-qty">{qty}</span> : <span className="tile-add" aria-hidden="true"><Icon name="plus" size={16} strokeWidth={2.6} /></span>}
                </button>
              );
            })}
          </div>
        )}
      </section>

      <form ref={cart} className="panel pos-cart" onSubmit={submit}>
        <div className="section-title"><h2>Giỏ hàng</h2>{count > 0 && <button type="button" className="text-link" onClick={() => set({ lines: [] })}>Xoá giỏ</button>}</div>
        {saved ? (
          <div className="saved" role="status">
            <Cat coat="cam" pose="wave" mood="love" size={100} />
            <b>Đã lưu đơn của {saved.name}</b>
            <span className="money">{money(saved.total)}</span>
            <small>{saved.msg}</small>
            <div className="saved-actions"><Link className="btn secondary" href="/orders">Xem đơn</Link><button type="button" className="btn primary" onClick={() => { setSaved(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Tạo đơn tiếp</button></div>
          </div>
        ) : (
          <>
            {!d.lines.length ? (
              <div className="cart-empty"><Cat coat="moi" pose="eat" size={78} /><span>Chạm vào món để bỏ vào giỏ.</span></div>
            ) : (
              <div className="lines">
                {d.lines.map((l) => (
                  <div className="line" key={l.menuId}>
                    <span><b>{l.name}</b><small>{money(l.price * l.qty)}</small></span>
                    <span className="stepper">
                      <button type="button" aria-label={`Bớt ${l.name}`} onClick={() => change({ id: l.menuId, name: l.name, price: l.price }, -1)}>−</button>
                      <span key={l.qty} className="step-n">{l.qty}</span>
                      <button type="button" aria-label={`Thêm ${l.name}`} onClick={() => change({ id: l.menuId, name: l.name, price: l.price }, 1)}>+</button>
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="field">
              <label htmlFor="orderName">Tên khách</label>
              <input id="orderName" list="customerNames" placeholder="Gõ tên hoặc chọn khách đã lưu" maxLength={100} required autoComplete="off" value={d.name} onChange={(e) => set({ name: e.target.value })} />
              <datalist id="customerNames">{(customers.data ?? []).map((c) => <option key={c.id} value={c.name} />)}</datalist>
              {known && <div className="known"><Cat coat="cam" pose="head" size={26} sticker={false} />Khách quen, đang tích {money(known.balance)}{known.pending > 0 && <b> · có {known.pending} lượt quà chờ đổi</b>}</div>}
            </div>

            <details className="fold" open={opened.ship || undefined}>
              <summary>Giao hàng<small>SĐT, địa chỉ</small></summary>
              <div className="field">
                <label htmlFor="orderPhone">Số điện thoại</label>
                <input id="orderPhone" type="tel" inputMode="tel" placeholder="09xx xxx xxx" maxLength={20} value={d.phone} onChange={(e) => set({ phone: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="orderAddress">Địa chỉ</label>
                <textarea id="orderAddress" placeholder="Số nhà, đường, phường, quận..." maxLength={300} value={d.address} onChange={(e) => set({ address: e.target.value })} />
              </div>
            </details>

            <details className="fold" open={opened.custom || undefined}>
              <summary>Món ngoài thực đơn<small>Nhập tiền tay</small></summary>
              <div className="field">
                <label htmlFor="orderCustom">Thành tiền (đ)</label>
                <input id="orderCustom" type="number" inputMode="numeric" min={0} step={1} placeholder="Để trống nếu dùng tiền món" value={d.custom} onChange={(e) => set({ custom: e.target.value })} />
                <div className="hint">Nếu nhập, tổng đơn lấy theo số này thay cho tiền món trong giỏ.</div>
              </div>
              <div className="field">
                <label htmlFor="orderNote">Ghi chú</label>
                <input id="orderNote" placeholder="Ví dụ: Pate theo yêu cầu" maxLength={200} value={d.note} onChange={(e) => set({ note: e.target.value })} />
              </div>
            </details>

            <label className="check">
              <input type="checkbox" checked={d.earn} onChange={(e) => set({ earn: e.target.checked })} />
              <span><b>Cộng vào sổ tích điểm</b><span className="hint">Cộng cho khách trùng tên, chưa có thì tự tạo khách mới.</span></span>
            </label>

            <div className="total-box">
              {customAmount > 0 && itemsTotal > 0 && <div className="total-row"><span>Tiền món trong giỏ (không tính)</span><span>{money(itemsTotal)}</span></div>}
              <div className="total-final"><span>Tổng đơn</span><span><CountUp value={total} format={money} /></span></div>
            </div>
            <button className="btn primary full big" type="submit" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu đơn'}</button>
          </>
        )}
      </form>

      {count > 0 && (
        <button type="button" className="cart-bar" onClick={() => cart.current?.scrollIntoView({ behavior: 'smooth' })}>
          <span key={count} className="tile-qty">{count}</span><span>Xem giỏ hàng</span><b>{money(total)}</b>
        </button>
      )}
    </div>
  );
}
