'use client';

import { useEffect, useMemo, useState } from 'react';
import { STATUS_LABEL, orderCode, type OrderStatus } from '@/lib/order-status';
import { directionsTo, googleMapsLink, type LatLng } from '@/lib/route-opt';
import { Icon } from '@/components/icons';
import { RouteMap } from '@/components/route-map';
import { AddressInput } from '@/components/address-input';
import { Empty, api, money, useApi, useIsOwner, useUi } from '@/components/ui';

interface Shop { address: string; lat: number; lng: number }
interface DOrder {
  id: number; customer_name: string; phone: string; address: string; status: OrderStatus;
  total: number; paid_at: string | null; paid_amount: number; created_at: string; summary: string;
}
interface Geo extends LatLng { label: string; approx: boolean }
interface Leg { to: number; distance: number; duration: number }
interface Optimized { order: number[]; distance: number; duration: number; naive: number; exact: boolean; road: boolean; legs: Leg[]; line: [number, number][]; maps: string }
/** Một điểm dừng = một địa chỉ (nhiều đơn cùng địa chỉ gộp chung). */
interface Stop { address: string; geo: Geo; orders: DOrder[]; leg: Leg }
interface Result { stops: Stop[]; back: Leg | null; opt: Optimized; missing: string[] }

const STATUS_ORDER: OrderStatus[] = ['shipping', 'cooking', 'new', 'done'];
const MAPS_STOPS = 9; // app Google Maps trên điện thoại nhận tối đa ~9 điểm dừng mỗi lộ trình
const keyOf = (a: string) => a.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
const toCollect = (o: DOrder) => (o.paid_at || o.status === 'cancelled' ? 0 : Math.max(0, o.total - o.paid_amount));
const km = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} km`);
const mins = (s: number) => {
  const m = Math.max(1, Math.round(s / 60));
  return m < 60 ? `${m} phút` : `${Math.floor(m / 60)} giờ ${m % 60 ? `${m % 60} phút` : ''}`.trim();
};

function readRoundTrip() {
  try { return localStorage.getItem('route-round-trip') !== '0'; } catch { return true; }
}

export default function DeliveryPage() {
  const { data, error, reload } = useApi<{ shop: Shop | null; orders: DOrder[] }>('/api/delivery');
  const { notify } = useUi();
  const [selected, setSelected] = useState<Set<number> | null>(null);
  const [roundTrip, setRoundTrip] = useState(true);
  const [geos, setGeos] = useState<Record<string, Geo | null>>({});
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => setRoundTrip(readRoundTrip()), []);
  const orders = useMemo(() => data?.orders ?? [], [data]);
  // Lần đầu: chọn sẵn các đơn đang giao (không có thì đơn đang làm)
  useEffect(() => {
    if (!data || selected) return;
    const pick = orders.filter((o) => o.status === 'shipping');
    setSelected(new Set((pick.length ? pick : orders.filter((o) => o.status === 'cooking')).map((o) => o.id)));
  }, [data, orders, selected]);

  const chosen = orders.filter((o) => selected?.has(o.id));
  const toggle = (ids: number[], on: boolean) => setSelected((s) => {
    const n = new Set(s);
    ids.forEach((id) => (on ? n.add(id) : n.delete(id)));
    return n;
  });
  const setRT = (v: boolean) => {
    setRoundTrip(v);
    try { localStorage.setItem('route-round-trip', v ? '1' : '0'); } catch {}
  };

  /** Tìm toạ độ các địa chỉ còn thiếu (lần lượt, có tiến độ), rồi tính thứ tự tối ưu. */
  async function compute(list = chosen, known = geos, rt = roundTrip) {
    if (!data?.shop) return notify('Hãy nhập địa chỉ quán trước.', 'err');
    const byAddr = new Map<string, DOrder[]>();
    for (const o of list) byAddr.set(keyOf(o.address), [...(byAddr.get(keyOf(o.address)) ?? []), o]);
    const addrs = [...byAddr.keys()];
    const found = { ...known };
    const todo = addrs.filter((a) => !(a in found));
    try {
      setProgress({ done: 0, total: todo.length });
      for (const [i, a] of todo.entries()) {
        const r = await api<{ geo: Geo | null }>('/api/delivery/geocode', { method: 'POST', json: { address: byAddr.get(a)![0].address } });
        found[a] = r.geo;
        setProgress({ done: i + 1, total: todo.length });
      }
      setGeos(found);
      const ok = addrs.filter((a) => found[a]);
      const missing = addrs.filter((a) => !found[a]).map((a) => byAddr.get(a)![0].address);
      if (!ok.length) {
        setResult(null);
        return notify('Không tìm thấy địa chỉ nào trên bản đồ. Thử ghi rõ tên đường, phường.', 'err');
      }
      const points = [data.shop, ...ok.map((a) => found[a]!)];
      const opt = await api<Optimized>('/api/delivery/optimize', { method: 'POST', json: { points: points.map(({ lat, lng }) => ({ lat, lng })), round_trip: rt } });
      const stops = opt.order.map((idx, i) => ({ address: ok[idx - 1], geo: found[ok[idx - 1]]!, orders: byAddr.get(ok[idx - 1])!, leg: opt.legs[i] }));
      setResult({ stops, back: rt ? opt.legs[opt.legs.length - 1] : null, opt, missing });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      notify((e as Error).message, 'err');
    } finally {
      setProgress(null);
    }
  }

  /** Dán link Google Maps / toạ độ cho địa chỉ không tìm ra (hoặc tìm lệch), rồi tính lại. */
  async function pin(address: string, text: string) {
    try {
      const r = await api<{ geo: Geo }>('/api/delivery/geocode', { method: 'POST', json: { address, pin: text } });
      const next = { ...geos, [keyOf(address)]: r.geo };
      setGeos(next);
      notify('Đã ghim vị trí. Lần sau tự dùng vị trí này.');
      await compute(chosen, next);
    } catch (e) {
      notify((e as Error).message, 'err');
    }
  }

  async function setStatus(list: DOrder[], status: OrderStatus, msg: string) {
    try {
      await Promise.all(list.map((o) => api(`/api/orders/${o.id}`, { method: 'PATCH', json: { status } })));
      const ids = new Set(list.map((o) => o.id));
      setResult((r) => r && { ...r, stops: r.stops.map((s) => ({ ...s, orders: s.orders.map((o) => (ids.has(o.id) ? { ...o, status } : o)) })) });
      notify(msg);
      reload();
    } catch (e) {
      notify((e as Error).message, 'err');
    }
  }

  if (error) return <div className="error-box">{error}</div>;
  if (!data) return <Empty title="Đang tải…" />;

  return (
    <div className="route-page">
      <ShopBox shop={data.shop} onSaved={() => { setResult(null); reload(); }} />
      {result ? (
        <RouteResult result={result} shop={data.shop!} roundTrip={roundTrip} busy={!!progress}
          onBack={() => setResult(null)} onPin={pin} onStatus={setStatus}
          onRoundTrip={(v) => { setRT(v); compute(chosen, geos, v); }} />
      ) : !orders.length ? (
        <Empty coat="ca" pose="sleep" title="Chưa có đơn nào cần giao" hint="Đơn có địa chỉ (đang làm, đang giao, hoặc xong hôm nay) sẽ hiện ở đây." />
      ) : (
        <>
          <div className="day-head route-pick-head">
            <h2>Chọn đơn đi giao</h2>
            <span>
              <button type="button" className="text-link" onClick={() => toggle(orders.map((o) => o.id), true)}>Chọn hết</button>
              {' · '}
              <button type="button" className="text-link" onClick={() => setSelected(new Set())}>Bỏ chọn</button>
            </span>
          </div>
          {STATUS_ORDER.map((st) => {
            const rows = orders.filter((o) => o.status === st);
            if (!rows.length) return null;
            const all = rows.every((o) => selected?.has(o.id));
            return (
              <section key={st} className="route-group">
                <label className="route-group-head">
                  <input type="checkbox" checked={all} onChange={(e) => toggle(rows.map((o) => o.id), e.target.checked)} />
                  <b>{st === 'done' ? 'Hoàn thành hôm nay' : STATUS_LABEL[st]}</b><span className="muted">{rows.length} đơn</span>
                </label>
                <div className="route-picks">
                  {rows.map((o) => (
                    <label key={o.id} className={'route-pick' + (selected?.has(o.id) ? ' on' : '')}>
                      <input type="checkbox" checked={!!selected?.has(o.id)} onChange={(e) => toggle([o.id], e.target.checked)} />
                      <span className="route-pick-body">
                        <span className="route-pick-top"><b>{o.customer_name}</b><span className="muted">{orderCode(o.id)} · {o.created_at.slice(11, 16)}</span></span>
                        <span className="route-addr">{o.address}</span>
                        {o.summary && <span className="muted route-sum">{o.summary}</span>}
                      </span>
                      {toCollect(o) > 0 ? <span className="route-cod">Thu<br /><b>{money(toCollect(o))}</b></span> : <span className="badge ok">Đã trả</span>}
                    </label>
                  ))}
                </div>
              </section>
            );
          })}
          <div className="route-bar">
            <RoundTripSwitch value={roundTrip} onChange={setRT} />
            <button type="button" className="btn primary big" disabled={!chosen.length || !!progress || !data.shop} onClick={() => compute()}>
              <Icon name="route" size={19} />
              {progress ? (progress.total ? `Đang tìm vị trí ${progress.done}/${progress.total}…` : 'Đang tính đường…')
                : !data.shop ? 'Cần địa chỉ quán' : chosen.length ? `Tính đường · ${chosen.length} đơn` : 'Chọn đơn để tính'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function RoundTripSwitch({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="theme-seg route-rt" role="group" aria-label="Sau khi giao xong">
      <button type="button" aria-pressed={value} onClick={() => onChange(true)} title="Tính cả đường quay về quán">Về quán</button>
      <button type="button" aria-pressed={!value} onClick={() => onChange(false)} title="Giao xong điểm cuối là xong">1 chiều</button>
    </div>
  );
}

function ShopBox({ shop, onSaved }: { shop: Shop | null; onSaved: () => void }) {
  const isOwner = useIsOwner();
  const { notify } = useUi();
  const [editing, setEditing] = useState(false);
  const [address, setAddress] = useState(shop?.address ?? '');
  const [pinText, setPinText] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => setAddress(shop?.address ?? ''), [shop]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/settings/shop', { method: 'PUT', json: { address, pin: pinText } });
      notify('Đã lưu địa chỉ quán.');
      setEditing(false);
      setPinText('');
      onSaved();
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  }

  if (editing || (!shop && isOwner)) {
    return (
      <form className="card route-shop-form" onSubmit={save}>
        <div className="field">
          <label htmlFor="shop-addr">Địa chỉ quán (điểm xuất phát)</label>
          <AddressInput id="shop-addr" value={address} onChange={setAddress} placeholder="Gõ tên đường, vd. 12 Lê Duẩn" required maxLength={255} autoFocus />
        </div>
        <div className="field">
          <label htmlFor="shop-pin">Link Google Maps hoặc toạ độ <span className="muted">(không bắt buộc — dùng khi tìm theo chữ bị lệch)</span></label>
          <input id="shop-pin" value={pinText} onChange={(e) => setPinText(e.target.value)} placeholder="https://maps.app.goo.gl/… hoặc 16.0678, 108.2208" inputMode="url" />
        </div>
        <div className="route-shop-actions">
          {shop && <button type="button" className="btn ghost" onClick={() => setEditing(false)}>Huỷ</button>}
          <button className="btn primary" disabled={busy || !address.trim()}>{busy ? 'Đang tìm trên bản đồ…' : 'Lưu địa chỉ quán'}</button>
        </div>
      </form>
    );
  }
  return (
    <div className="route-shop">
      <span className="route-shop-ico"><Icon name="home" size={18} /></span>
      <span className="route-shop-text">
        <small>Xuất phát từ quán</small>
        <b>{shop?.address ?? 'Chưa có địa chỉ quán — nhờ chủ quán nhập để dùng chức năng này.'}</b>
      </span>
      {isOwner && shop && <button type="button" className="icon-btn" aria-label="Sửa địa chỉ quán" onClick={() => setEditing(true)}><Icon name="pencil" size={17} /></button>}
    </div>
  );
}

function RouteResult({ result, shop, roundTrip, busy, onBack, onPin, onStatus, onRoundTrip }: {
  result: Result; shop: Shop; roundTrip: boolean; busy: boolean; onBack: () => void;
  onPin: (address: string, text: string) => Promise<void>;
  onStatus: (list: DOrder[], status: OrderStatus, msg: string) => Promise<void>;
  onRoundTrip: (v: boolean) => void;
}) {
  const { stops, opt, back, missing } = result;
  const saved = opt.naive - opt.distance;
  const all = stops.flatMap((s) => s.orders);
  const notShipping = all.filter((o) => o.status === 'new' || o.status === 'cooking');
  const collect = all.reduce((s, o) => s + toCollect(o), 0);

  // Google Maps chỉ nhận ~9 điểm dừng: chia lộ trình dài thành nhiều chặng nối tiếp nhau
  const pts: LatLng[] = [shop, ...stops.map((s) => s.geo), ...(roundTrip ? [shop] : [])];
  const legs: { label: string; url: string }[] = [];
  for (let i = 0; i < pts.length - 1; i += MAPS_STOPS + 1) {
    const j = Math.min(i + MAPS_STOPS + 1, pts.length - 1);
    const last = Math.min(j, stops.length);
    legs.push({ label: i + 1 > stops.length ? 'Về quán' : `Điểm ${i + 1}–${last}${j > stops.length ? ' · về quán' : ''}`, url: googleMapsLink(pts.slice(i, j + 1)) });
  }

  return (
    <>
      <div className="route-summary card">
        <div className="route-stats">
          <div><small>Tổng quãng đường</small><b>{km(opt.distance)}</b></div>
          <div><small>Thời gian chạy xe</small><b>~{mins(opt.duration)}</b></div>
          <div><small>Điểm giao</small><b>{stops.length}</b></div>
          {collect > 0 && <div><small>Cần thu</small><b>{money(collect)}</b></div>}
        </div>
        <p className="route-note">
          {saved > 50 && <><span className="badge ok">Ngắn hơn {km(saved)}</span> so với đi theo thứ tự đơn. </>}
          {opt.exact ? 'Thứ tự ngắn nhất' : 'Thứ tự gần tối ưu'}{roundTrip ? ', tính cả đường quay về quán' : ', không tính đường về'}.
          {!opt.road && ' Không gọi được dịch vụ chỉ đường nên đang ước tính theo khoảng cách thẳng.'}
        </p>
        <RouteMap shop={shop} stops={stops.map((s) => s.geo)} line={opt.line} />
        <div className="route-actions">
          {legs.length === 1
            ? <a className="btn primary big" href={legs[0].url} target="_blank" rel="noreferrer"><Icon name="nav" size={18} />Mở chỉ đường Google Maps</a>
            : legs.map((l) => <a key={l.url} className="btn primary" href={l.url} target="_blank" rel="noreferrer"><Icon name="nav" size={16} />{l.label}</a>)}
          {notShipping.length > 0 && (
            <button type="button" className="btn secondary" onClick={() => onStatus(notShipping, 'shipping', `Đã chuyển ${notShipping.length} đơn sang Đang giao.`)}>
              Bắt đầu giao {notShipping.length} đơn
            </button>
          )}
        </div>
        <div className="route-tools">
          <button type="button" className="btn ghost small" onClick={onBack}><Icon name="back" size={15} />Chọn lại đơn</button>
          <RoundTripSwitch value={roundTrip} onChange={(v) => !busy && v !== roundTrip && onRoundTrip(v)} />
        </div>
      </div>

      {missing.length > 0 && (
        <div className="route-missing">
          <b>Không tìm thấy {missing.length} địa chỉ — chưa có trong lộ trình</b>
          <p className="muted">Mở địa chỉ trên Google Maps, bấm Chia sẻ → Sao chép link rồi dán vào đây. Lần sau app tự nhớ.</p>
          {missing.map((a) => <PinRow key={a} address={a} onPin={onPin} />)}
        </div>
      )}

      <ol className="route-stops">
        <li className="route-stop shop"><span className="route-num"><Icon name="home" size={15} /></span><div><b>Quán</b><div className="muted">{shop.address}</div></div></li>
        {stops.map((s, i) => {
          const done = s.orders.every((o) => o.status === 'done');
          const phone = s.orders.find((o) => o.phone)?.phone;
          return (
            <li key={s.address} className={'route-stop' + (done ? ' done' : '')}>
              <span className="route-num">{done ? <Icon name="check" size={15} strokeWidth={3} /> : i + 1}</span>
              <div className="route-stop-body">
                <div className="route-leg">+{km(s.leg.distance)} · {mins(s.leg.duration)}</div>
                <b>{s.orders.map((o) => o.customer_name).join(', ')}</b>
                <div className="route-addr">{s.orders[0].address}{s.geo.approx && <span className="badge" title="Chỉ tìm được tới con đường, chưa đúng số nhà">gần đúng</span>}</div>
                {s.orders.map((o) => (
                  <div key={o.id} className="muted route-sum">
                    {orderCode(o.id)}{o.summary && ` · ${o.summary}`}{toCollect(o) > 0 && <> · <b className="route-cod-inline">thu {money(toCollect(o))}</b></>}
                  </div>
                ))}
                <div className="route-stop-actions">
                  <a className="btn ghost small" href={directionsTo(s.geo)} target="_blank" rel="noreferrer"><Icon name="nav" size={14} />Chỉ đường</a>
                  {phone && <a className="btn ghost small" href={`tel:${phone.replace(/[^\d+]/g, '')}`}><Icon name="phone" size={14} />Gọi</a>}
                  {!done && <button type="button" className="btn primary small" onClick={() => onStatus(s.orders.filter((o) => o.status !== 'done'), 'done', `Đã giao cho ${s.orders[0].customer_name}.`)}><Icon name="check" size={14} />Đã giao</button>}
                </div>
              </div>
            </li>
          );
        })}
        {back && <li className="route-stop shop"><span className="route-num"><Icon name="home" size={15} /></span><div><div className="route-leg">+{km(back.distance)} · {mins(back.duration)}</div><b>Về quán</b></div></li>}
      </ol>
    </>
  );
}

function PinRow({ address, onPin }: { address: string; onPin: (address: string, text: string) => Promise<void> }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form className="route-pin" onSubmit={async (e) => { e.preventDefault(); setBusy(true); await onPin(address, text); setBusy(false); }}>
      <div className="route-addr"><Icon name="pin" size={14} /> {address}</div>
      <div className="route-pin-row">
        <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Dán link Google Maps / toạ độ" aria-label={`Vị trí của ${address}`} />
        <button className="btn secondary" disabled={busy || !text.trim()}>Ghim</button>
      </div>
    </form>
  );
}
