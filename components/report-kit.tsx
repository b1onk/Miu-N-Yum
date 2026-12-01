'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './icons';

/* Bộ khối dựng trang Báo cáo: điểm nhấn, khối thu gọn, thanh tỷ trọng, lưới chỉ số nhỏ. */

const OPEN_ALL = 'rep-fold-all';
const storeKey = (id: string) => 'rep-fold:' + id;
function readOpen(id?: string): boolean {
  if (!id) return false;
  try { return localStorage.getItem(storeKey(id)) === '1'; } catch { return false; }
}
function saveOpen(id: string | undefined, open: boolean) {
  if (!id) return;
  try { if (open) localStorage.setItem(storeKey(id), '1'); else localStorage.removeItem(storeKey(id)); } catch { /* chế độ riêng tư */ }
}

/**
 * Khối thu gọn cho thông tin phụ. Mặc định đóng; nhớ trạng thái mở theo `id` trên máy này.
 * - Dạng panel: có icon, mô tả ngắn và vài con số xem trước (`chips`) để biết bên trong có gì mà không cần mở.
 * - `inline`: nằm trong một panel khác (bảng chi tiết dưới biểu đồ).
 * Khi in / xuất PDF thì tự mở để bản in có đủ số liệu.
 */
export function Fold({ id, title, desc, hint, icon = 'chart', tone = 'green', chips, inline, children }: {
  id?: string; title: string; desc?: string; hint?: string; icon?: IconName; tone?: 'green' | 'peach' | 'sky' | 'pink';
  chips?: (string | false | null | undefined)[]; inline?: boolean; children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(() => readOpen(id));
  const quiet = useRef(false); // mở do in thì không nhớ lại
  useEffect(() => {
    const print = () => { if (!ref.current?.open) { quiet.current = true; setOpen(true); } };
    const all = (e: Event) => setOpen((e as CustomEvent<boolean>).detail);
    window.addEventListener('beforeprint', print);
    window.addEventListener(OPEN_ALL, all);
    return () => { window.removeEventListener('beforeprint', print); window.removeEventListener(OPEN_ALL, all); };
  }, []);
  const toggle = () => {
    const v = !!ref.current?.open;
    setOpen(v);
    if (quiet.current) quiet.current = false;
    else saveOpen(id, v);
  };

  if (inline) {
    return (
      <details ref={ref} className="fold rep-inline" open={open} onToggle={toggle}>
        <summary>{title}{hint && <small>{hint}</small>}</summary>
        <div className="rep-fold-body">{children}</div>
      </details>
    );
  }
  const shown = (chips ?? []).filter(Boolean) as string[];
  return (
    <details ref={ref} className="panel rfold" open={open} onToggle={toggle}>
      <summary>
        <span className={'rfold-ic todo-icon ' + tone} aria-hidden="true"><Icon name={icon} size={18} /></span>
        <span className="rfold-head"><b>{title}</b>{desc && <small>{desc}</small>}</span>
        {!!shown.length && <span className="rfold-chips">{shown.map((c) => <span key={c}>{c}</span>)}</span>}
        <span className="rfold-chev" aria-hidden="true" />
      </summary>
      <div className="rfold-body">{children}</div>
    </details>
  );
}

/** Tiêu đề nhóm "Phân tích chuyên sâu" + nút mở / thu gọn tất cả. */
export function DeepSection({ children, note = 'Bấm vào từng mục để xem chi tiết.' }: { children: ReactNode; note?: string }) {
  const [all, setAll] = useState(false);
  const flip = () => {
    const v = !all;
    setAll(v);
    window.dispatchEvent(new CustomEvent(OPEN_ALL, { detail: v }));
  };
  return (
    <section className="deep">
      <div className="deep-head">
        <div><h2>Phân tích chuyên sâu</h2><p className="hint">{note}</p></div>
        <button type="button" className="btn ghost small no-print" onClick={flip}>{all ? 'Thu gọn tất cả' : 'Mở tất cả'}</button>
      </div>
      <div className="stack">{children}</div>
    </section>
  );
}

export type InsightTone = 'good' | 'warn' | 'bad' | 'info';
/** Vài câu nhận định ngắn bằng lời, đặt đầu tab để đọc nhanh. */
export function Insights({ items }: { items: { tone: InsightTone; text: ReactNode }[] }) {
  if (!items.length) return null;
  return (
    <section className="insights" aria-label="Điểm nhấn">
      {items.map((x, i) => (
        <div key={i} className={'insight ' + x.tone}>
          <span className="insight-dot" aria-hidden="true">{x.tone === 'good' ? '▲' : x.tone === 'bad' ? '▼' : x.tone === 'warn' ? '!' : 'i'}</span>
          <span>{x.text}</span>
        </div>
      ))}
    </section>
  );
}

/** Lưới chỉ số nhỏ dùng trong khối chuyên sâu (nhẹ hơn thẻ KPI lớn). */
export function MiniStats({ items }: { items: { label: string; value: ReactNode; note?: ReactNode; tone?: 'pos' | 'neg' }[] }) {
  return (
    <dl className="mini-stats">
      {items.map((x) => (
        <div key={x.label}>
          <dt>{x.label}</dt>
          <dd className={x.tone ?? ''}>{x.value}</dd>
          {x.note && <dd className="mini-note">{x.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

const SPLIT_COLORS = ['var(--series-1)', 'var(--series-2)', 'var(--sky)', 'var(--line-strong)', 'var(--red)'];
/** Thanh tỷ trọng: một thanh ngang chia phần + chú thích có số tiền và %. */
export function SplitBar({ title, parts, format }: {
  title?: string; parts: { label: string; value: number; color?: string }[]; format: (n: number) => string;
}) {
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0);
  return (
    <div className="split">
      {title && <div className="split-title">{title}</div>}
      <div className="split-bar" role="img" aria-label={parts.map((p) => `${p.label} ${format(p.value)}`).join(', ')}>
        {total ? parts.filter((p) => p.value > 0).map((p) => (
          <span key={p.label} style={{ flexGrow: p.value, background: p.color ?? SPLIT_COLORS[parts.indexOf(p)] }} title={`${p.label}: ${format(p.value)}`} />
        )) : <span style={{ flexGrow: 1, background: 'var(--hover)' }} />}
      </div>
      <ul className="split-legend">
        {parts.map((p, i) => (
          <li key={p.label}>
            <i style={{ background: p.color ?? SPLIT_COLORS[i] }} />
            <span>{p.label}</span>
            <b>{format(p.value)}</b>
            <small>{total ? Math.round((Math.max(0, p.value) / total) * 100) : 0}%</small>
          </li>
        ))}
      </ul>
    </div>
  );
}
