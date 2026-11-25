'use client';

import { todayIso } from './ui';

function shift(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function presets(): { label: string; from: string; to: string }[] {
  const today = todayIso();
  const d = new Date();
  const lastMonthEnd = new Date(d.getFullYear(), d.getMonth(), 0);
  const lmEnd = new Date(lastMonthEnd.getTime() - lastMonthEnd.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  return [
    { label: 'Hôm nay', from: today, to: today },
    { label: '7 ngày', from: shift(-6), to: today },
    { label: 'Tháng này', from: today.slice(0, 8) + '01', to: today },
    { label: 'Tháng trước', from: lmEnd.slice(0, 8) + '01', to: lmEnd },
    { label: 'Năm nay', from: today.slice(0, 4) + '-01-01', to: today },
  ];
}

export function DateRange({ from, to, onChange }: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  return (
    <div className="filters">
      <div className="chips">
        {presets().map((p) => (
          <button key={p.label} type="button" className={'btn small ' + (p.from === from && p.to === to ? 'primary' : 'ghost')}
            onClick={() => onChange(p.from, p.to)}>{p.label}</button>
        ))}
      </div>
      <label>Từ ngày<input type="date" value={from} max={to} onChange={(e) => e.target.value && onChange(e.target.value, to)} /></label>
      <label>Đến ngày<input type="date" value={to} min={from} onChange={(e) => e.target.value && onChange(from, e.target.value)} /></label>
    </div>
  );
}
