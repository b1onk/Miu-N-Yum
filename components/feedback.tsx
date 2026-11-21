'use client';

import { useEffect, useState } from 'react';
import type { Feedback, Order } from '@/lib/types';
import { Empty, api, dateTimeVi, useApi, useUi } from './ui';

/** Hiển thị số sao (vd 4.3★). */
export function Stars({ value, count }: { value: number | null | undefined; count?: number }) {
  if (value == null) return null;
  const cls = value >= 4.5 ? 'ok' : value < 3.5 ? 'bad' : '';
  return (
    <span className={'rating ' + cls} title={count != null ? `${value}/5 từ ${count} đánh giá` : `${value}/5`}>
      ★ {value}{count != null && <span className="rating-n"> · {count}</span>}
    </span>
  );
}

export function StarInput({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <div className="star-input" role="radiogroup" aria-label={label}>
      {[1, 2, 3, 4, 5].map((s) => (
        <button key={s} type="button" role="radio" aria-checked={value === s} aria-label={`${s} sao`}
          className={s <= value ? 'on' : ''} onClick={() => onChange(value === s ? 0 : s)}>★</button>
      ))}
    </div>
  );
}

function Modal({ title, sub, onClose, children }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide" role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {sub && <p>{sub}</p>}
        {children}
      </div>
    </div>
  );
}

interface Line { key: string; menuItemId: number | null; itemName: string; rating: number; comment: string }

/** Ghi feedback cho 1 đơn: chấm sao từng món + nhận xét chung. */
export function OrderFeedbackModal({ order, onClose, onSaved }: { order: Order; onClose: () => void; onSaved: () => void }) {
  const { notify } = useUi();
  const old = order.feedback ?? [];
  const [lines, setLines] = useState<Line[]>(() => {
    const items = order.items.map((it, i) => {
      const f = old.find((x) => x.item_name === it.name);
      return { key: 'i' + i, menuItemId: it.menu_item_id ?? null, itemName: it.name, rating: f?.rating ?? 0, comment: f?.comment ?? '' };
    });
    const general = old.find((x) => !x.item_name);
    return [...items, { key: 'all', menuItemId: null, itemName: '', rating: general?.rating ?? 0, comment: general?.comment ?? '' }];
  });
  const [busy, setBusy] = useState(false);
  const set = (k: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...patch } : l)));

  const save = async () => {
    const entries = lines.filter((l) => l.rating > 0)
      .map((l) => ({ menuItemId: l.menuItemId, itemName: l.itemName, rating: l.rating, comment: l.comment }));
    if (!entries.length) return notify('Hãy chấm ít nhất 1 sao cho món hoặc cho cả đơn.');
    setBusy(true);
    try {
      await api('/api/feedback', { method: 'POST', json: { orderId: order.id, entries } });
      notify('Đã lưu feedback của khách.');
      onSaved();
      onClose();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Feedback của khách" sub={`${order.customer_name} · ${dateTimeVi(order.created_at)}`} onClose={onClose}>
      <div className="fb-lines">
        {lines.map((l) => (
          <div className="fb-line" key={l.key}>
            <div className="fb-line-head">
              <b>{l.itemName || 'Đánh giá chung cho đơn'}</b>
              <StarInput value={l.rating} onChange={(v) => set(l.key, { rating: v })} label={`Số sao cho ${l.itemName || 'đơn'}`} />
            </div>
            <input className="input" placeholder={l.itemName ? 'Nhận xét về món (tuỳ chọn)' : 'Khách nói gì? (giao hàng, đóng gói, thái độ…)'}
              maxLength={500} value={l.comment} onChange={(e) => set(l.key, { comment: e.target.value })} />
          </div>
        ))}
      </div>
      <p className="hint" style={{ marginTop: 10 }}>Món nào khách không nhận xét thì để trống sao. Lưu lại sẽ thay feedback cũ của đơn này.</p>
      <div className="modal-actions">
        <button type="button" className="btn ghost" onClick={onClose}>Huỷ</button>
        <button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Đang lưu…' : 'Lưu feedback'}</button>
      </div>
    </Modal>
  );
}

/** Lịch sử feedback (theo khách hoặc theo món), có thể ghi thêm và xoá. */
export function FeedbackHistoryModal({ title, query, addFor, onClose, onChanged }: {
  title: string; query: string; onClose: () => void; onChanged?: () => void;
  addFor?: { customerId?: number; customerName?: string; menuItemId?: number; itemName?: string };
}) {
  const { notify, confirm } = useUi();
  const list = useApi<Feedback[]>(`/api/feedback?${query}&limit=200`);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [who, setWho] = useState('');
  const items = list.data ?? [];
  const avg = items.length ? Math.round((items.reduce((s, f) => s + f.rating, 0) / items.length) * 10) / 10 : null;

  const add = async () => {
    if (!rating) return notify('Hãy chọn số sao.');
    try {
      await api('/api/feedback', {
        method: 'POST',
        json: {
          customerId: addFor?.customerId, customerName: addFor?.customerName ?? who,
          entries: [{ menuItemId: addFor?.menuItemId, itemName: addFor?.itemName, rating, comment }],
        },
      });
      setRating(0); setComment(''); setWho('');
      notify('Đã thêm feedback.');
      await list.reload();
      onChanged?.();
    } catch (e) {
      notify((e as Error).message);
    }
  };

  const remove = async (f: Feedback) => {
    if (!(await confirm({ title: 'Xoá feedback', text: 'Xoá đánh giá này?', confirmText: 'Xoá', danger: true }))) return;
    try {
      await api(`/api/feedback/${f.id}`, { method: 'DELETE' });
      await list.reload();
      onChanged?.();
    } catch (e) {
      notify((e as Error).message);
    }
  };

  return (
    <Modal title={title} sub={avg !== null ? `Trung bình ${avg}★ từ ${items.length} đánh giá` : undefined} onClose={onClose}>
      {addFor && (
        <div className="fb-line" style={{ marginTop: 12 }}>
          <div className="fb-line-head"><b>Thêm feedback</b><StarInput value={rating} onChange={setRating} label="Số sao" /></div>
          {!addFor.customerName && !addFor.customerId && (
            <input className="input" placeholder="Tên khách (tuỳ chọn)" maxLength={100} value={who} onChange={(e) => setWho(e.target.value)} style={{ marginBottom: 6 }} />
          )}
          <div style={{ display: 'flex', gap: 6 }}>
            <input className="input" placeholder="Nhận xét" maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} />
            <button type="button" className="btn primary" onClick={add}>Thêm</button>
          </div>
        </div>
      )}
      {list.error && <div className="error-box" style={{ marginTop: 12 }}>{list.error}</div>}
      <div className="fb-history">
        {!list.data ? <Empty title="Đang tải…" /> : !items.length ? <Empty title="Chưa có feedback" /> : items.map((f) => (
          <FeedbackItem key={f.id} f={f} onDelete={() => remove(f)} />
        ))}
      </div>
      <div className="modal-actions"><button type="button" className="btn ghost" onClick={onClose}>Đóng</button></div>
    </Modal>
  );
}

export function FeedbackItem({ f, onDelete }: { f: Feedback; onDelete?: () => void }) {
  return (
    <div className="fb-item">
      <div className="fb-item-head">
        <span className={'fb-stars s' + f.rating} aria-label={`${f.rating} sao`}>{'★'.repeat(f.rating)}<span>{'★'.repeat(5 - f.rating)}</span></span>
        <span className="fb-meta">{f.item_name || 'Cả đơn'}{f.customer_name && <> · {f.customer_name}</>} · {dateTimeVi(f.created_at)}</span>
        {onDelete && <button type="button" className="fb-del" aria-label="Xoá" onClick={onDelete}>✕</button>}
      </div>
      {f.comment && <div className="fb-comment">“{f.comment}”</div>}
    </div>
  );
}
