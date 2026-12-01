'use client';
// Phí ship tự động: tính quãng đường quán → khách khi chốt địa chỉ, rồi điền phí theo bảng giá (lib/ship-fee.ts).
// Người dùng gõ tay phí ship thì thôi tự điền (vẫn hiện gợi ý để bấm dùng lại).
import { useCallback, useRef, useState } from 'react';
import { shipTiersText } from '@/lib/ship-fee';
import { api, money } from './ui';

type Quote =
  | { state: 'idle' }
  | { state: 'loading'; address: string }
  | { state: 'ok'; address: string; distance: number; fee: number; approx: boolean; road: boolean }
  | { state: 'notfound'; address: string }
  | { state: 'error'; address: string; msg: string };

const km = (m: number) => (m / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' km';

/** auto: có tự điền phí ship không (đơn mới chưa nhập phí → có; sửa đơn cũ → không, chỉ gợi ý). */
export function useShipQuote(setShip: (v: string) => void, auto: boolean) {
  const [quote, setQuote] = useState<Quote>({ state: 'idle' });
  const autoRef = useRef(auto);
  const last = useRef('');
  const seq = useRef(0);

  const request = useCallback(async (address: string, at?: { lat: number; lng: number }) => {
    const a = address.trim();
    const key = a.toLowerCase().replace(/\s+/g, ' ');
    if (!a) {
      last.current = '';
      setQuote({ state: 'idle' });
      if (autoRef.current) setShip('');
      return;
    }
    if (a.length < 5 || (key === last.current && !at)) return; // địa chỉ không đổi (vd. vừa chọn gợi ý rồi rời ô)
    last.current = key;
    const my = ++seq.current;
    setQuote({ state: 'loading', address: a });
    try {
      const r = await api<{ found: boolean; distance: number; fee: number; approx: boolean; road: boolean }>(
        '/api/delivery/quote', { method: 'POST', json: { address: a, ...at } });
      if (my !== seq.current) return;
      if (!r.found) return setQuote({ state: 'notfound', address: a });
      setQuote({ state: 'ok', address: a, ...r });
      if (autoRef.current) setShip(r.fee ? String(r.fee) : '');
    } catch (e) {
      if (my === seq.current) setQuote({ state: 'error', address: a, msg: (e as Error).message });
    }
  }, [setShip]);

  return {
    quote, request,
    /** Gọi khi người dùng tự sửa ô phí ship. */
    manual: () => { autoRef.current = false; },
    /** Bật lại tự động (vd. dán tin nhắn đơn mới không ghi phí ship). */
    setAuto: (v: boolean) => { autoRef.current = v; },
    useFee: (fee: number) => { autoRef.current = true; setShip(fee ? String(fee) : ''); },
  };
}

export function ShipQuoteHint({ quote, ship, onUse }: { quote: Quote; ship: number; onUse: (fee: number) => void }) {
  const tiers = shipTiersText();
  if (quote.state === 'idle') return <div className="hint" title={tiers}>Tự tính theo quãng đường khi nhập địa chỉ. Không tính vào điểm tích luỹ.</div>;
  if (quote.state === 'loading') return <div className="hint ship-quote">Đang tính quãng đường từ quán…</div>;
  if (quote.state === 'notfound') return <div className="hint ship-quote warn">Không tìm thấy địa chỉ trên bản đồ, hãy nhập phí ship tay (hoặc chọn từ gợi ý địa chỉ).</div>;
  if (quote.state === 'error') return <div className="hint ship-quote warn">{quote.msg || 'Chưa tính được phí ship.'}</div>;
  return (
    <div className="hint ship-quote" title={tiers}>
      Cách quán <b>{km(quote.distance)}</b>{quote.approx || !quote.road ? ' (ước tính)' : ''} → {quote.fee ? <b>{money(quote.fee)}</b> : <b>miễn phí ship</b>}
      {quote.fee !== ship && <> · <button type="button" className="text-link" onClick={() => onUse(quote.fee)}>Dùng {quote.fee ? money(quote.fee) : 'miễn phí'}</button></>}
    </div>
  );
}
