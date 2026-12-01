'use client';

import { useEffect, useMemo, useState } from 'react';
import type { MenuItem } from '@/lib/types';
import {
  ALL_DAYS, DAY_LABEL, PROMO_KIND_LABEL, PROMO_KINDS, localNow, promoState, type Promo, type PromoKind, type PromoState,
} from '@/lib/promotions';
import { Modal, api, useApi, useUi } from './ui';

export type PromoRow = Promo & { used_orders: number; used_amount: number };

/** Danh sách khuyến mãi + giờ hiện tại theo đồng hồ máy chủ (tự cập nhật mỗi 30 giây
 *  để khuyến mãi tự bật / tắt đúng giờ mà không cần tải lại trang). */
export function usePromos() {
  const res = useApi<{ now: string; promotions: PromoRow[] }>('/api/promotions');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  const skew = useMemo(() => {
    if (!res.data) return 0;
    const ms = (s: string) => Date.parse(s.replace(' ', 'T') + 'Z');
    return ms(res.data.now) - ms(localNow());
  }, [res.data]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const now = useMemo(() => localNow(new Date(Date.now() + skew)), [skew, tick]);
  return { ...res, promos: res.data?.promotions ?? [], now };
}

export const STATE_BADGE: Record<PromoState, string> = { running: 'badge ok', scheduled: 'badge', idle: 'badge', off: 'badge st-done', ended: 'badge st-done' };
export const stateOf = (p: Promo, now: string) => promoState(p, now);

/* ---------- Soạn khuyến mãi ---------- */
interface FormState {
  name: string; kind: PromoKind; value: string; max_off: string; min_order: string; menu_ids: number[];
  starts_at: string; ends_at: string; days: number; time_from: string; time_to: string; auto_apply: boolean; active: boolean;
}
const toInput = (s: string | null) => (s ? s.slice(0, 16).replace(' ', 'T') : '');
const fromPromo = (p: Promo): FormState => ({
  name: p.name, kind: p.kind, value: p.value ? String(p.value) : '', max_off: p.max_off ? String(p.max_off) : '',
  min_order: p.min_order ? String(p.min_order) : '', menu_ids: p.menu_ids, starts_at: toInput(p.starts_at), ends_at: toInput(p.ends_at),
  days: p.days || ALL_DAYS, time_from: p.time_from ?? '', time_to: p.time_to ?? '', auto_apply: p.auto_apply, active: p.active,
});
const blank = (): FormState => ({
  name: '', kind: 'percent', value: '', max_off: '', min_order: '', menu_ids: [], starts_at: '', ends_at: '',
  days: ALL_DAYS, time_from: '', time_to: '', auto_apply: true, active: true,
});

/** Mẫu soạn nhanh. Giờ bắt đầu = bây giờ, kết thúc sau 30 ngày (sửa lại được). */
function templates(now: string): { label: string; make: () => Partial<FormState> }[] {
  const start = toInput(now);
  const end = toInput(new Date(Date.parse(now.slice(0, 10) + 'T00:00:00Z') + 30 * 864e5).toISOString().slice(0, 10) + ' 23:59');
  return [
    { label: 'Giờ vàng −10%', make: () => ({ name: 'Giờ vàng giảm 10%', kind: 'percent', value: '10', max_off: '30000', time_from: '14:00', time_to: '16:00', starts_at: start, ends_at: end }) },
    { label: 'Freeship từ 200k', make: () => ({ name: 'Miễn phí ship đơn từ 200k', kind: 'free_ship', min_order: '200000', starts_at: start, ends_at: end }) },
    { label: 'Cuối tuần −20k', make: () => ({ name: 'Cuối tuần giảm 20k', kind: 'amount', value: '20000', min_order: '150000', days: 0b1000001, starts_at: start, ends_at: end }) },
  ];
}

export function PromoEditor({ promo, copy, menu, now, onClose, onSaved }: {
  promo?: Promo; copy?: boolean; menu: MenuItem[]; now: string; onClose: () => void; onSaved: () => void;
}) {
  const { notify } = useUi();
  const [f, setF] = useState<FormState>(() => (promo ? { ...fromPromo(promo), ...(copy ? { name: promo.name + ' (bản sao)', active: true } : {}) } : blank()));
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<FormState>) => setF((x) => ({ ...x, ...patch }));
  const editing = promo && !copy;
  const pickMenu = useApi<MenuItem[]>(menu.length ? null : '/api/menu').data ?? menu;

  const save = async (close: () => void) => {
    if (!f.days) return notify('Hãy chọn ít nhất 1 ngày trong tuần.', 'err');
    if ((f.time_from === '') !== (f.time_to === '')) return notify('Khung giờ cần cả giờ bắt đầu và giờ kết thúc.', 'err');
    const json = {
      ...f, value: Number(f.value) || 0, max_off: f.max_off ? Number(f.max_off) : null, min_order: Number(f.min_order) || 0,
      starts_at: f.starts_at || null, ends_at: f.ends_at || null, time_from: f.time_from || null, time_to: f.time_to || null,
    };
    setBusy(true);
    try {
      await api(editing ? `/api/promotions/${promo.id}` : '/api/promotions', { method: editing ? 'PUT' : 'POST', json });
      notify(editing ? 'Đã lưu khuyến mãi.' : 'Đã tạo khuyến mãi.', 'love');
      onSaved();
      close();
    } catch (e) {
      notify((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={editing ? 'Sửa khuyến mãi' : 'Tạo khuyến mãi'} sub="Tự áp vào đơn mới khi đến giờ, tự dừng khi hết giờ." onClose={onClose}>{(close) => (
      <form className="promo-form" onSubmit={(e) => { e.preventDefault(); save(close); }}>
        {!promo && <div className="promo-tpl"><span className="hint">Mẫu nhanh:</span>{templates(now).map((t) => (
          <button key={t.label} type="button" className="btn ghost small" onClick={() => setF({ ...blank(), ...t.make() })}>{t.label}</button>
        ))}</div>}
        <div className="field">
          <label htmlFor="pName">Tên khuyến mãi</label>
          <input id="pName" required maxLength={100} placeholder="Ví dụ: Giờ vàng giảm 10%" value={f.name} onChange={(e) => set({ name: e.target.value })} />
        </div>
        <div className="row2">
          <div className="field">
            <label htmlFor="pKind">Loại</label>
            <select id="pKind" value={f.kind} onChange={(e) => set({ kind: e.target.value as PromoKind })}>
              {PROMO_KINDS.map((k) => <option key={k} value={k}>{PROMO_KIND_LABEL[k]}</option>)}
            </select>
          </div>
          {f.kind !== 'free_ship' && <div className="field">
            <label htmlFor="pValue">{f.kind === 'percent' ? 'Giảm (%)' : 'Giảm (đ)'}</label>
            <input id="pValue" type="number" inputMode="numeric" required min={1} max={f.kind === 'percent' ? 100 : undefined} step={1} value={f.value} onChange={(e) => set({ value: e.target.value })} />
          </div>}
        </div>
        <div className="row2">
          <div className="field">
            <label htmlFor="pMin">Đơn tối thiểu (đ)</label>
            <input id="pMin" type="number" inputMode="numeric" min={0} step={1} placeholder="Không yêu cầu" value={f.min_order} onChange={(e) => set({ min_order: e.target.value })} />
          </div>
          {f.kind === 'percent' && <div className="field">
            <label htmlFor="pMax">Giảm tối đa (đ)</label>
            <input id="pMax" type="number" inputMode="numeric" min={1} step={1} placeholder="Không giới hạn" value={f.max_off} onChange={(e) => set({ max_off: e.target.value })} />
          </div>}
        </div>
        {f.kind !== 'free_ship' && (
          <details className="fold" open={f.menu_ids.length > 0 || undefined}>
            <summary>Chỉ giảm một số món<small>{f.menu_ids.length ? `${f.menu_ids.length} món` : 'Để trống = giảm cả đơn'}</small></summary>
            <div className="promo-menu">
              {pickMenu.map((m) => (
                <label key={m.id} className="promo-chip">
                  <input type="checkbox" checked={f.menu_ids.includes(m.id)}
                    onChange={(e) => set({ menu_ids: e.target.checked ? [...f.menu_ids, m.id] : f.menu_ids.filter((x) => x !== m.id) })} />
                  {m.name}
                </label>
              ))}
            </div>
          </details>
        )}

        <h3 className="promo-h">Lịch chạy tự động</h3>
        <div className="row2">
          <div className="field">
            <label htmlFor="pStart">Bắt đầu</label>
            <input id="pStart" type="datetime-local" value={f.starts_at} onChange={(e) => set({ starts_at: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="pEnd">Kết thúc</label>
            <input id="pEnd" type="datetime-local" min={f.starts_at || undefined} value={f.ends_at} onChange={(e) => set({ ends_at: e.target.value })} />
          </div>
        </div>
        <div className="hint promo-gap">Để trống = chạy ngay / không có ngày kết thúc.</div>
        <div className="field">
          <span className="label-like">Ngày trong tuần</span>
          <div className="promo-days" role="group" aria-label="Ngày trong tuần">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => (
              <button key={d} type="button" aria-pressed={(f.days & (1 << d)) !== 0} onClick={() => set({ days: f.days ^ (1 << d) })}>{DAY_LABEL[d]}</button>
            ))}
          </div>
        </div>
        <div className="row2">
          <div className="field">
            <label htmlFor="pFrom">Khung giờ từ</label>
            <input id="pFrom" type="time" value={f.time_from} onChange={(e) => set({ time_from: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="pTo">đến</label>
            <input id="pTo" type="time" value={f.time_to} onChange={(e) => set({ time_to: e.target.value })} />
          </div>
        </div>
        <div className="hint promo-gap">Để trống = cả ngày. Giờ kết thúc nhỏ hơn giờ bắt đầu = qua đêm (vd. 22:00 → 02:00).</div>

        <label className="check">
          <input type="checkbox" checked={f.auto_apply} onChange={(e) => set({ auto_apply: e.target.checked })} />
          <span><b>Tự áp vào đơn</b><span className="hint">Đơn đủ điều kiện sẽ tự được giảm. Tắt thì nhân viên chọn tay khi tạo đơn.</span></span>
        </label>
        <label className="check">
          <input type="checkbox" checked={f.active} onChange={(e) => set({ active: e.target.checked })} />
          <span><b>Bật khuyến mãi</b><span className="hint">Tắt để tạm dừng mà không phải xoá.</span></span>
        </label>
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={close}>Huỷ</button>
          <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Đang lưu…' : editing ? 'Lưu' : 'Tạo khuyến mãi'}</button>
        </div>
      </form>
    )}</Modal>
  );
}
