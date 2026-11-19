'use client';

import { useState } from 'react';
import type { RevenueReport } from '@/lib/types';
import { DateRange } from '@/components/DateRange';
import { Empty, useMounted, dateVi, money, monthStartIso, todayIso, useApi } from '@/components/ui';

// Trang mặc định lọc theo ngày hôm nay; HTML prerender mang ngày lúc build nên chỉ vẽ ở trình duyệt
export default function ReportsPageGate() {
  return useMounted() ? <ReportsPage /> : <Empty icon="⏳" title="Đang tải…" />;
}

function ReportsPage() {
  const [from, setFrom] = useState(monthStartIso);
  const [to, setTo] = useState(todayIso);
  const [hideEmpty, setHideEmpty] = useState(true);
  const { data: r, error, loading } = useApi<RevenueReport>(`/api/reports/revenue?from=${from}&to=${to}`);

  const daily = r ? (hideEmpty ? r.daily.filter((d) => d.orders || d.import_cost) : r.daily) : [];
  const maxRev = r ? Math.max(1, ...r.daily.map((d) => d.revenue)) : 1;
  const margin = r && r.revenue ? Math.round((r.profit / r.revenue) * 100) : 0;

  return (
    <>
      <section className="panel no-print" style={{ marginBottom: 18 }}>
        <div className="table-head" style={{ alignItems: 'flex-end' }}>
          <DateRange from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <a className="btn primary" href={`/api/reports/revenue/export?from=${from}&to=${to}`} download>⬇ Xuất Excel</a>
            <button className="btn ghost" onClick={() => window.print()}>🖨 In / PDF</button>
          </div>
        </div>
      </section>

      <div className="print-only" style={{ marginBottom: 16 }}>
        <h2 style={{ margin: 0 }}>Báo cáo doanh thu</h2>
        <div>Từ {dateVi(from)} đến {dateVi(to)}</div>
      </div>

      {error && <div className="error-box">{error}</div>}
      {!r ? <Empty icon="⏳" title="Đang tải báo cáo…" /> : (
        <div style={{ opacity: loading ? 0.6 : 1 }}>
          <section className="stats four">
            <div className="stat"><div><div className="stat-label">Doanh thu</div><div className="stat-note">TB {money(r.avg_order)} / đơn</div></div><div className="stat-value">{money(r.revenue)}</div></div>
            <div className="stat"><div><div className="stat-label">Số đơn</div><div className="stat-note">{dateVi(from)} – {dateVi(to)}</div></div><div className="stat-value">{r.orders}</div></div>
            <div className="stat"><div><div className="stat-label">Tiền nhập kho</div><div className="stat-note">Chi phí nguyên liệu</div></div><div className="stat-value">{money(r.import_cost)}</div></div>
            <div className="stat"><div><div className="stat-label">Lãi gộp</div><div className="stat-note">Biên {margin}% doanh thu</div></div><div className={'stat-value ' + (r.profit >= 0 ? 'pos' : 'neg')}>{money(r.profit)}</div></div>
          </section>

          <main className="layout report">
            <section className="panel">
              <div className="section-title"><h2>Doanh thu theo ngày</h2></div>
              {r.daily.length <= 120 && (
                <>
                  <div className="bars" aria-hidden="true">
                    {r.daily.map((d) => (
                      <div key={d.date} className="bar" style={{ height: `${(d.revenue / maxRev) * 100}%` }}
                        title={`${dateVi(d.date)}: ${money(d.revenue)} · ${d.orders} đơn`} />
                    ))}
                  </div>
                  <div className="bars-legend"><span>{dateVi(from)}</span><span>Cao nhất: {money(maxRev === 1 ? 0 : maxRev)}</span><span>{dateVi(to)}</span></div>
                </>
              )}
              <label className="no-print" style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, margin: '16px 0 10px' }}>
                <input type="checkbox" checked={hideEmpty} onChange={(e) => setHideEmpty(e.target.checked)} /> Ẩn ngày không có số liệu
              </label>
              {!daily.length ? <Empty icon="📊" title="Không có số liệu trong kỳ này" /> : (
                <div className="table-wrap">
                  <table className="data">
                    <thead><tr><th>Ngày</th><th className="num">Số đơn</th><th className="num">Doanh thu</th><th className="num">Nhập kho</th><th className="num">Lãi gộp</th></tr></thead>
                    <tbody>
                      {daily.map((d) => (
                        <tr key={d.date}>
                          <td>{dateVi(d.date)}</td>
                          <td className="num">{d.orders}</td>
                          <td className="num">{money(d.revenue)}</td>
                          <td className="num muted">{money(d.import_cost)}</td>
                          <td className="num" style={{ color: d.profit < 0 ? 'var(--red)' : undefined }}>{money(d.profit)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot><tr><td>Tổng</td><td className="num">{r.orders}</td><td className="num">{money(r.revenue)}</td><td className="num">{money(r.import_cost)}</td><td className="num">{money(r.profit)}</td></tr></tfoot>
                  </table>
                </div>
              )}
            </section>

            <section className="panel">
              <h2>Món bán chạy</h2>
              <p className="sub">Doanh thu món chỉ tính đơn không nhập tiền custom.</p>
              {!r.top_items.length ? <Empty icon="🍰" title="Chưa có món nào được bán" /> : (
                <div className="table-wrap">
                  <table className="data">
                    <thead><tr><th>Món</th><th className="num">SL</th><th className="num">Doanh thu</th></tr></thead>
                    <tbody>
                      {r.top_items.map((t) => (
                        <tr key={t.name}><td style={{ whiteSpace: 'normal' }}>{t.name}</td><td className="num">{t.qty}</td><td className="num">{money(t.revenue)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {r.custom_revenue > 0 && <p className="footnote">Doanh thu từ đơn tiền custom: <b>{money(r.custom_revenue)}</b></p>}
            </section>
          </main>
        </div>
      )}
    </>
  );
}
