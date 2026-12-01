'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Customer, MenuItem, Order } from '@/lib/types';
import { orderParts, orderTotal } from '@/lib/order-status';
import { PROMO_STATE_LABEL, bestPromo, promoAmount, promoState, type Promo, type PromoCart } from '@/lib/promotions';
import { usePromos } from '@/components/promos';
import { parseOrderMessage } from '@/lib/parse-order';
import { SIZES, SIZE_LABEL, defaultSize, hasSizes, sizePrice, withSize, type Size } from '@/lib/sizes';
import { Cat, CountUp } from '@/components/cats';
import { Icon } from '@/components/icons';
import { emptyDraft, readDraft, writeDraft, type Draft, type DraftLine } from '@/components/order-draft';
import { AddressInput } from '@/components/address-input';
import { ShipQuoteHint, useShipQuote } from '@/components/ship-quote';
import { Empty, api, money, useApi, useUi } from '@/components/ui';

// Thu tiền (mã QR) và nhập bằng giọng nói chỉ tải khi mở → form tạo đơn mở nhanh hơn
const PayModal = dynamic(() => import('@/components/pay').then((m) => m.PayModal), { ssr: false });
const VoiceOrder = dynamic(() => import('@/components/voice-order').then((m) => m.VoiceOrder), { ssr: false });

interface Earned { customerName: string; created: boolean; pending: number; amount: number }

const amount = (v: string) => Math.max(0, Math.floor(Number(v) || 0));
const lineKey = (l: DraftLine) => (l.itemId ? 'i' + l.itemId : l.menuId + l.size);
const folds = (d: Draft) => ({ ship: !!(d.phone || d.address || d.ship), custom: !!(d.custom || d.note || d.discount) });

const fromOrder = (o: Order): Draft => ({
  name: o.customer_name, phone: o.phone, address: o.address, note: o.custom_note, earn: o.points_added > 0, promo: o.promo_id ?? null,
  custom: o.custom_amount ? String(o.custom_amount) : '', ship: orderParts(o).ship ? String(orderParts(o).ship) : '',
  discount: orderParts(o).manual ? String(orderParts(o).manual) : '',
  lines: o.items.map((l) => ({
    menuId: l.menu_item_id ?? 0, itemId: l.id, name: l.name, price: l.price, qty: l.qty, size: l.size ?? '', orig: { price: l.price, size: l.size ?? '' },
  })),
});

/** Soạn đơn mới, hoặc sửa đơn đã lưu (order). */
export function OrderForm({ order }: { order?: Order }) {
  const router = useRouter();
  const { notify, confirm } = useUi();
  const menu = useApi<MenuItem[]>('/api/menu');
  const customers = useApi<Customer[]>('/api/customers');
  const [d, setD] = useState<Draft>(() => (order ? fromOrder(order) : readDraft()));
  // Mở sẵn phần đã điền dở từ lần trước
  const [opened, setOpened] = useState({ ...folds(d), v: 0 });
  const [message, setMessage] = useState('');
  const [parsed, setParsed] = useState<{ warnings: string[]; before: Draft; total: number } | null>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<{ id: number; name: string; total: number; msg: string } | null>(null)
  const [paying, setPaying] = useState(false);
  const [voice, setVoice] = useState(false);
  const cart = useRef<HTMLFormElement>(null);
  useEffect(() => { if (!order) writeDraft(d); }, [d, order]);
  useEffect(() => { if (saved) setParsed(null); }, [saved]);
  // Sửa đơn trên điện thoại: mở ngay nội dung đơn, danh sách món để thêm nằm phía trên
  useEffect(() => { if (order && window.matchMedia('(max-width:1000px)').matches) cart.current?.scrollIntoView(); }, [order]);
  const set = (patch: Partial<Draft>) => { setSaved(null); setD((x) => ({ ...x, ...patch })); };
  // Phí ship tự động theo quãng đường: đơn mới chưa nhập phí thì tự điền; sửa đơn cũ thì chỉ gợi ý
  const setShip = useCallback((ship: string) => setD((x) => ({ ...x, ship })), []);
  const sq = useShipQuote(setShip, !order && !d.ship);

  const itemsTotal = d.lines.reduce((s, l) => s + l.price * l.qty, 0);
  const count = d.lines.reduce((s, l) => s + l.qty, 0);
  const customAmount = amount(d.custom);
  const ship = amount(d.ship);
  const discount = amount(d.discount);
  const { promos, now, data: promoData } = usePromos();
  const promoCart: PromoCart = { lines: d.lines.map((l) => ({ menuId: l.menuId || null, price: l.price, qty: l.qty })), itemsTotal, custom: customAmount, ship };
  // Đơn đang sửa giữ khuyến mãi cũ dù đã hết giờ
  const keptId = order?.promo_id ?? null;
  const usable = (p: Promo) => p.id === keptId || promoState(p, now) === 'running';
  const choices = promos.filter(usable);
  let applied: { id: number; name: string; kind: Promo['kind']; amount: number } | null = null;
  let promoNote = '';
  if (d.promo === 'auto') {
    const b = bestPromo(promos, promoCart, now);
    if (b) applied = { id: b.promo.id, name: b.promo.name, kind: b.promo.kind, amount: b.amount };
  } else if (d.promo !== null) {
    const p = promos.find((x) => x.id === d.promo);
    if (p && usable(p)) {
      const r = promoAmount(p, promoCart);
      if (r.amount) applied = { id: p.id, name: p.name, kind: p.kind, amount: r.amount };
      else promoNote = r.reason;
    } else if (order && d.promo === keptId && promoData && !p) {
      // Khuyến mãi đã bị xoá: máy chủ giữ số tiền cũ
      applied = { id: keptId, name: order.promo_name, kind: order.promo_kind || 'amount', amount: order.promo_amount };
    } else if (p) promoNote = `Khuyến mãi ${PROMO_STATE_LABEL[promoState(p, now)].toLocaleLowerCase('vi')}.`;
  }
  const promoOff = applied?.amount ?? 0;
  const shipCharged = applied?.kind === 'free_ship' ? Math.max(0, ship - promoOff) : ship;
  const allOff = discount + (applied && applied.kind !== 'free_ship' ? promoOff : 0);
  const total = orderTotal(itemsTotal, customAmount, shipCharged, allOff);
  const known = customers.data?.find((c) => c.name.trim().toLocaleLowerCase('vi') === d.name.trim().toLocaleLowerCase('vi'));

  const change = (m: Omit<DraftLine, 'qty'>, delta: number) => {
    setSaved(null);
    setD((x) => {
      const ex = x.lines.find((l) => l.menuId === m.menuId && l.size === m.size);
      if (!ex) return delta > 0 ? { ...x, lines: [...x.lines, { menuId: m.menuId, name: m.name, price: m.price, size: m.size, qty: delta }] } : x;
      const qty = ex.qty + delta;
      return { ...x, lines: qty > 0 ? x.lines.map((l) => (l === ex ? { ...l, qty } : l)) : x.lines.filter((l) => l !== ex) };
    });
  };

  const step = (line: DraftLine, delta: number) => {
    setSaved(null);
    setD((x) => ({ ...x, lines: x.lines.flatMap((l) => (l !== line ? [l] : l.qty + delta > 0 ? [{ ...l, qty: l.qty + delta }] : [])) }));
  };

  const changeSize = (line: DraftLine, size: Size) => {
    const m = menu.data?.find((x) => x.id === line.menuId);
    if (!m) return;
    setD((x) => {
      const price = line.orig?.size === size ? line.orig.price : sizePrice(m, size);
      const same = x.lines.find((l) => l !== line && l.menuId === line.menuId && l.size === size && l.price === price);
      const next = { ...line, size, price, qty: line.qty + (same?.qty ?? 0) };
      return { ...x, lines: x.lines.filter((l) => l !== same).map((l) => (l === line ? next : l)) };
    });
  };

  const readMessage = (text: string, extra: string[] = []) => {
    if (!text.trim() || !menu.data) return;
    const r = parseOrderMessage(text, menu.data);
    const sum = r.lines.reduce((s, l) => s + l.price * l.qty, 0);
    const warnings = [...extra, ...r.warnings];
    // Có món lạ thì tiền món trong giỏ không đủ → lấy tổng khách / quán đã chốt trong tin
    const custom = r.unknown.length && r.total ? String(Math.max(0, r.total - r.ship + r.discount)) : '';
    if (r.unknown.length) warnings.push(custom ? `Tổng đơn lấy theo tin: ${money(r.total)}.` : 'Tin không ghi tổng tiền, hãy nhập tiền cho món ngoài thực đơn.');
    const next: Draft = {
      ...emptyDraft(), earn: d.earn, name: r.name, phone: r.phone, address: r.address, lines: r.lines,
      custom, ship: r.ship ? String(r.ship) : '', discount: r.discount ? String(r.discount) : '', note: [...r.unknown, ...r.notes].join('; ').slice(0, 200),
    };
    setSaved(null);
    setParsed((p) => ({ warnings, before: p?.before ?? d, total: !custom && r.total && r.total !== orderTotal(sum, 0, r.ship, r.discount) ? r.total : 0 }));
    setD(next);
    // Tin nhắn có ghi phí ship thì giữ; không ghi thì tự tính theo địa chỉ
    sq.setAuto(!r.ship);
    if (next.address) sq.request(next.address);
    setOpened((o) => ({ ship: folds(next).ship, custom: folds(next).custom || !!r.unknown.length, v: o.v + 1 }));
    // Điện thoại: giỏ nằm dưới danh sách món, cuộn tới để kiểm tra đơn
    if (window.matchMedia('(max-width:1000px)').matches) setTimeout(() => cart.current?.scrollIntoView({ behavior: 'smooth' }), 250);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!d.lines.length && !customAmount) return notify('Hãy chọn món hoặc nhập tiền món ngoài thực đơn.', 'err');
    if (allOff > (customAmount || itemsTotal) + shipCharged) return notify('Giảm giá không được lớn hơn tiền đơn.', 'err');
    if (promoNote) return notify(`Không áp được khuyến mãi: ${promoNote} Hãy chọn lại.`, 'err');
    const json = {
      name: d.name, phone: d.phone, address: d.address, custom: customAmount, customNote: d.note, ship, discount, earn: d.earn,
      // Chưa tải xong danh sách khuyến mãi: giữ lựa chọn, máy chủ tự kiểm tra
      promoId: applied?.id ?? (!promoData && typeof d.promo === 'number' ? d.promo : null),
      items: d.lines.map((l) => ({ menuId: l.menuId, itemId: l.itemId, qty: l.qty, size: l.size })),
    };
    setBusy(true);
    try {
      if (order) {
        await api(`/api/orders/${order.id}`, { method: 'PUT', json });
        notify('Đã lưu thay đổi.', 'love');
        return router.push('/orders' + (['new', 'cooking', 'shipping'].includes(order.status) ? '' : '?filter=all'));
      }
      const r = await api<{ id: number; total: number; earned: Earned | null; promo: { name: string; amount: number } | null }>('/api/orders', { method: 'POST', json });
      let msg = r.promo ? `Đã áp "${r.promo.name}" (−${money(r.promo.amount)}). ` : '';
      msg += 'Chưa cộng điểm.';
      if (r.earned) {
        msg = (r.promo ? `Đã áp "${r.promo.name}" (−${money(r.promo.amount)}). ` : '') + (r.earned.created ? 'Đã tạo khách mới và cộng điểm.' : 'Đã cộng điểm.');
        if (r.earned.pending) msg += ` Khách đủ điều kiện đổi ${r.earned.pending} lượt quà!`;
      }
      notify('Đã lưu đơn ' + money(r.total), 'love');
      setSaved({ id: r.id, name: d.name, total: r.total, msg });
      setD(emptyDraft());
      sq.setAuto(true);
      sq.request('');
      setSearch('');
      setMessage('');
      setOpened((o) => ({ ship: false, custom: false, v: o.v + 1 }));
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
        {!order && <div className="panel paste-box">
          <div className="paste-head">
            <label htmlFor="orderMessage"><b>Dán tin nhắn đặt hàng</b><small>Tự điền tên, món, size, SĐT, địa chỉ</small></label>
            <button type="button" className="btn secondary small" disabled={!menu.data} onClick={() => setVoice(true)}><Icon name="mic" size={16} />Nói đơn</button>
          </div>
          <textarea id="orderMessage" className="input" rows={message ? 5 : 2} maxLength={5000} value={message} disabled={!menu.data}
            placeholder={'Nguyễn Văn A\n1 hộp Gà cá mix, vừa…'}
            onChange={(e) => {
              const el = e.currentTarget;
              const text = el.value;
              setMessage(text);
              // Dán vào ô trống (hoặc dán đè hết) thì đọc luôn. Bàn phím Android dán từ khay nhớ tạm
              // không báo sự kiện paste nên xét theo độ dài chữ vừa thêm.
              const pasted = (e.nativeEvent as InputEvent).inputType === 'insertFromPaste';
              const fresh = !message.trim() ? pasted || text.length - message.length >= 20 : pasted && !text.includes(message.trim());
              if (fresh) { el.blur(); readMessage(text); }
            }} />
          {message.trim() && (
            <div className="paste-actions">
              <button type="button" className="btn secondary small" onClick={() => readMessage(message)}>Đọc tin</button>
              <button type="button" className="btn ghost small" onClick={() => { setMessage(''); setParsed(null); }}>Xoá tin</button>
            </div>
          )}
        </div>}
        <input className="search full" type="search" placeholder="Tìm món…" aria-label="Tìm món" value={search} onChange={(e) => setSearch(e.target.value)} />
        {menu.error && <div className="error-box">{menu.error}</div>}
        {!menu.data ? !menu.error && <Empty title="Đang lấy thực đơn…" /> : !list.length ? (
          <Empty coat="ca" pose="sit" title={menu.data.length ? 'Không tìm thấy món' : 'Thực đơn đang trống'} hint={menu.data.length ? 'Thử tìm bằng tên khác.' : undefined}>
            {!menu.data.length && <Link className="btn primary" href="/menu?add=1">Thêm món</Link>}
          </Empty>
        ) : (
          <div className="tiles">
            {list.map((m) => {
              const qty = d.lines.reduce((s, l) => (l.menuId === m.id ? s + l.qty : s), 0);
              const size = defaultSize(m);
              return (
                <button key={m.id} type="button" className={'tile' + (qty ? ' picked' : '')} onClick={() => change({ menuId: m.id, name: m.name, price: sizePrice(m, size), size }, 1)} aria-label={`Thêm ${m.name}, ${money(m.price)}${qty ? `, đã chọn ${qty}` : ''}`}>
                  <span className="tile-name">{m.name}</span>
                  <span className="tile-price">{hasSizes(m) && 'Vừa '}{money(m.price)}</span>
                  {qty ? <span key={qty} className="tile-qty">{qty}</span> : <span className="tile-add" aria-hidden="true"><Icon name="plus" size={16} strokeWidth={2.6} /></span>}
                </button>
              );
            })}
          </div>
        )}
      </section>

      <form ref={cart} className="panel pos-cart" onSubmit={submit}>
        <div className="section-title"><h2>{order ? 'Món trong đơn' : 'Giỏ hàng'}</h2>{count > 0 && <button type="button" className="text-link" onClick={async () => { if (await confirm({ title: 'Xoá giỏ', text: `Bỏ hết ${count} phần trong giỏ?`, confirmText: 'Xoá giỏ', danger: true })) set({ lines: [] }); }}>{order ? 'Bỏ hết món' : 'Xoá giỏ'}</button>}</div>
        {saved ? (
          <div className="saved" role="status">
            <Cat coat="cam" pose="wave" mood="love" size={100} />
            <b>Đã lưu đơn của {saved.name}</b>
            <span className="money">{money(saved.total)}</span>
            <small>{saved.msg}</small>
            <button type="button" className="btn secondary full big pay-done" onClick={() => setPaying(true)}><Icon name="bank" size={17} />Thu tiền / hiện QR</button>
            <div className="saved-actions"><Link className="btn ghost" href="/orders">Xem đơn</Link><button type="button" className="btn primary" onClick={() => { setSaved(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Tạo đơn tiếp</button></div>
          </div>
        ) : (
          <>
            {parsed && (
              <div className="paste-result" role="status">
                {!parsed.warnings.length && !(parsed.total && total !== parsed.total) && <span>Đã đọc xong, hãy kiểm tra giỏ rồi lưu đơn.</span>}
                {!!parsed.warnings.length && <ul>{parsed.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
                {parsed.total > 0 && total !== parsed.total && (
                  <span>Tin ghi tổng <b>{money(parsed.total)}</b>, giỏ đang là <b>{money(total)}</b>. <button type="button" className="text-link" onClick={() => { set({ custom: String(Math.max(0, parsed.total - ship + discount)) }); setOpened((o) => ({ ...o, custom: true, v: o.v + 1 })); }}>Dùng tổng trong tin</button></span>
                )}
                <div><button type="button" className="text-link" onClick={() => { const b = parsed.before; setD(b); setParsed(null); setMessage(''); setOpened((o) => ({ ...folds(b), v: o.v + 1 })); }}>Hoàn tác</button></div>
              </div>
            )}
            {!d.lines.length ? (
              <div className="cart-empty"><Cat coat="moi" pose="eat" size={78} /><span>Chạm vào món để bỏ vào giỏ.</span></div>
            ) : (
              <div className="lines">
                {d.lines.map((l) => (
                  <div className="line" key={lineKey(l)}>
                    <span><b>{l.name}</b><small>{money(l.price * l.qty)}</small>
                      <select className="size-pick" aria-label={`Size của ${l.name}`} value={l.size} disabled={!menu.data?.some((x) => x.id === l.menuId)} onChange={(e) => changeSize(l, e.target.value as Size)}>
                        {(['', ...SIZES] as Size[]).map((s) => {
                          const m = menu.data?.find((x) => x.id === l.menuId);
                          return <option key={s} value={s}>{SIZE_LABEL[s]}{m && hasSizes(m) ? ` · ${money(sizePrice(m, s))}` : ''}</option>;
                        })}
                      </select>
                    </span>
                    <span className="stepper">
                      <button type="button" aria-label={`Bớt ${withSize(l.name, l.size)}`} onClick={() => step(l, -1)}>−</button>
                      <span key={l.qty} className="step-n">{l.qty}</span>
                      <button type="button" aria-label={`Thêm ${withSize(l.name, l.size)}`} onClick={() => step(l, 1)}>+</button>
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

            <details key={'ship' + opened.v} className="fold" open={opened.ship || undefined}>
              <summary>Giao hàng<small>SĐT, địa chỉ, phí ship</small></summary>
              <div className="field">
                <label htmlFor="orderPhone">Số điện thoại</label>
                <input id="orderPhone" type="tel" inputMode="tel" placeholder="09xx xxx xxx" maxLength={20} value={d.phone} onChange={(e) => set({ phone: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="orderAddress">Địa chỉ</label>
                <AddressInput id="orderAddress" multiline placeholder="Gõ tên đường, địa điểm… hoặc nhập SĐT để hiện địa chỉ cũ" maxLength={300}
                  value={d.address} phone={d.phone} onChange={(address) => set({ address })} onDone={sq.request} />
              </div>
              <div className="field">
                <label htmlFor="orderShip">Phí ship (đ)</label>
                <input id="orderShip" type="number" inputMode="numeric" min={0} step={1} placeholder="0" value={d.ship} onChange={(e) => { sq.manual(); set({ ship: e.target.value }); }} />
                <ShipQuoteHint quote={sq.quote} ship={ship} onUse={(fee) => { setSaved(null); sq.useFee(fee); }} />
              </div>
            </details>

            <details key={'custom' + opened.v} className="fold" open={opened.custom || undefined}>
              <summary>Giảm giá, ghi chú<small>và món ngoài thực đơn</small></summary>
              <div className="field">
                <label htmlFor="orderDiscount">Giảm giá (đ)</label>
                <input id="orderDiscount" type="number" inputMode="numeric" min={0} step={1} placeholder="0" value={d.discount} onChange={(e) => set({ discount: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="orderNote">Ghi chú</label>
                <input id="orderNote" placeholder="Ví dụ: ít cay, giao sau 5h" maxLength={200} value={d.note} onChange={(e) => set({ note: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="orderCustom">Tiền món nhập tay (đ)</label>
                <input id="orderCustom" type="number" inputMode="numeric" min={0} step={1} placeholder="Để trống nếu dùng tiền món" value={d.custom} onChange={(e) => set({ custom: e.target.value })} />
                <div className="hint">Dùng cho món ngoài thực đơn. Nếu nhập, số này thay cho tiền món trong giỏ; ship và giảm giá vẫn tính thêm.</div>
              </div>
            </details>

            {order && order.points_added > 0 ? <p className="hint">Đơn đã tích điểm. Điểm sẽ tự tính lại theo số tiền mới.</p> : <label className="check">
              <input type="checkbox" checked={d.earn} onChange={(e) => set({ earn: e.target.checked })} />
              <span><b>Cộng vào sổ tích điểm</b><span className="hint">Cộng cho khách trùng tên, chưa có thì tự tạo khách mới.</span></span>
            </label>}

            {(choices.length > 0 || d.promo !== 'auto') && (
              <div className="promo-pick">
                <label htmlFor="orderPromo"><Icon name="tag" size={15} />Khuyến mãi</label>
                <select id="orderPromo" className="input" value={d.promo === null ? 'none' : String(d.promo)}
                  onChange={(e) => { const v = e.target.value; set({ promo: v === 'auto' ? 'auto' : v === 'none' ? null : Number(v) }); }}>
                  <option value="auto">Tự chọn ưu đãi tốt nhất</option>
                  <option value="none">Không áp khuyến mãi</option>
                  {choices.map((p) => {
                    const r = promoAmount(p, promoCart);
                    return <option key={p.id} value={p.id}>{p.name}{r.amount ? ` · −${money(r.amount)}` : ' · chưa đủ điều kiện'}</option>;
                  })}
                  {typeof d.promo === 'number' && !choices.some((p) => p.id === d.promo) && <option value={d.promo}>{order?.promo_name || 'Khuyến mãi đã dừng'}</option>}
                </select>
                {promoNote ? <span className="hint" style={{ color: 'var(--red-text)' }}>{promoNote}</span>
                  : applied ? <span className="hint">Đang áp <b>{applied.name}</b>{d.promo === 'auto' && ' (tự động)'}</span>
                  : d.promo === 'auto' && <span className="hint">Chưa có khuyến mãi nào hợp với đơn này.</span>}
              </div>
            )}

            <div className="cart-foot">
              <div className="total-box">
                {customAmount > 0 && itemsTotal > 0 && <div className="total-row"><span>Tiền món trong giỏ (không tính)</span><span>{money(itemsTotal)}</span></div>}
                {(ship > 0 || discount > 0 || promoOff > 0) && !(customAmount > 0 && itemsTotal > 0) && <div className="total-row"><span>{customAmount ? 'Tiền nhập tay' : 'Tiền món'}</span><span>{money(customAmount || itemsTotal)}</span></div>}
                {ship > 0 && <div className="total-row"><span>Phí ship</span><span>{money(ship)}</span></div>}
                {discount > 0 && <div className="total-row"><span>Giảm giá</span><span>−{money(discount)}</span></div>}
                {applied && <div className="total-row promo"><span>{applied.name}</span><span>−{money(promoOff)}</span></div>}
                <div className="total-final"><span>Tổng đơn</span><span><CountUp value={total} format={money} /></span></div>
              </div>
              <button className="btn primary full big" type="submit" disabled={busy}>{busy ? 'Đang lưu…' : order ? 'Lưu thay đổi' : 'Lưu đơn'}</button>
            </div>
          </>
        )}
      </form>

      {voice && menu.data && <VoiceOrder menu={menu.data} onClose={() => setVoice(false)} onDone={(msg, warnings) => {
        setMessage(msg);
        readMessage(msg, warnings);
      }} />}
      {paying && saved && <PayModal orderId={saved.id} onClose={() => setPaying(false)} onPaid={() => {}} />}
      {count > 0 && (
        <button type="button" className="cart-bar" onClick={() => cart.current?.scrollIntoView({ behavior: 'smooth' })}>
          <span key={count} className="tile-qty">{count}</span><span>Xem giỏ hàng</span><b>{money(total)}</b>
        </button>
      )}
    </div>
  );
}
