'use client';

import { useState } from 'react';

// Màu series theo thứ tự cố định (đã kiểm tra tách biệt cho người mù màu): 1 = doanh thu, 2 = chi phí
export const SERIES = ['var(--series-1)', 'var(--series-2)'];

export interface Column { label: string; values: number[]; tip?: string }

/** Biểu đồ cột (1 hoặc 2 series cạnh nhau), có tooltip khi rê chuột / chạm. */
export function ColumnChart({ data, series, format, height = 180, labelEvery = 1 }: {
  data: Column[]; series: string[]; format: (n: number) => string; height?: number; labelEvery?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.flatMap((d) => d.values));
  const h = hover === null ? null : data[hover];
  return (
    <div className="viz">
      {series.length > 1 && (
        <div className="viz-legend">
          {series.map((s, i) => <span key={s}><i style={{ background: SERIES[i] }} />{s}</span>)}
        </div>
      )}
      <div className="viz-plot" style={{ height }} onMouseLeave={() => setHover(null)}>
        <div className="viz-grid" aria-hidden="true"><span>{format(max)}</span><span>{format(max / 2)}</span><span /></div>
        {data.map((d, i) => (
          <div key={d.label + i} className={'viz-col' + (hover === i ? ' on' : '')}
            onMouseEnter={() => setHover(i)} onClick={() => setHover(i)}>
            {d.values.map((v, j) => (
              <span key={j} className="viz-bar" style={{ height: `${(v / max) * 100}%`, background: SERIES[j] }} />
            ))}
          </div>
        ))}
        {h && hover !== null && (
          // Gần mép trái/phải thì neo tooltip vào mép để không tràn ra ngoài (gây cuộn ngang trên điện thoại)
          <div className={'viz-tip' + ((hover + 0.5) / data.length < 0.25 ? ' edge-l' : (hover + 0.5) / data.length > 0.75 ? ' edge-r' : '')}
            style={{ left: `${((hover + 0.5) / data.length) * 100}%` }}>
            <b>{h.tip ?? h.label}</b>
            {h.values.map((v, j) => (
              <div key={j}>{series.length > 1 && <i style={{ background: SERIES[j] }} />}{series[j]}: <b>{format(v)}</b></div>
            ))}
          </div>
        )}
      </div>
      <div className="viz-axis">
        {data.map((d, i) => <span key={d.label + i}>{i % labelEvery === 0 ? d.label : ''}</span>)}
      </div>
    </div>
  );
}

/** Danh sách thanh ngang: xếp hạng món, nguyên liệu… */
export function BarList({ rows, format }: { rows: { label: string; value: number; note?: string }[]; format: (n: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="barlist">
      {rows.map((r) => (
        <li key={r.label} title={`${r.label}: ${format(r.value)}`}>
          <div className="barlist-row"><span className="barlist-label">{r.label}</span><b>{format(r.value)}</b></div>
          <div className="barlist-track"><span style={{ width: `${(r.value / max) * 100}%` }} /></div>
          {r.note && <div className="barlist-note">{r.note}</div>}
        </li>
      ))}
    </ul>
  );
}

/** Mũi tên tăng/giảm so với kỳ trước. */
export function Delta({ value, invert }: { value: number | null; invert?: boolean }) {
  if (value === null || !Number.isFinite(value)) return <span className="delta">—</span>;
  const good = invert ? value < 0 : value > 0;
  const cls = Math.abs(value) < 1 ? '' : good ? ' up' : ' down';
  return <span className={'delta' + cls}>{value > 0 ? '▲' : value < 0 ? '▼' : '•'} {Math.abs(Math.round(value))}%</span>;
}

export const pctChange = (cur: number, prev: number) => (prev ? ((cur - prev) / prev) * 100 : null);
