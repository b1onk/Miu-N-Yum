'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { Analytics, DishStat, RevenueReport } from '@/lib/types';
import { DateRange } from '@/components/DateRange';
import { BarList, ColumnChart, Delta, pctChange } from '@/components/charts';
import { FeedbackItem, Stars } from '@/components/feedback';
import { Empty, useMounted, dateVi, money, monthStartIso, numberVi, todayIso, useApi, useIsOwner } from '@/components/ui';

// Trang mặc định lọc theo ngày hôm nay; HTML prerender mang ngày lúc build nên chỉ vẽ ở trình duyệt
export default function ReportsPageGate() {
  return useMounted() ? <ReportsPage /> : <Empty icon="⏳" title="Đang tải…" />;
}

const TABS = [
  { key: 'finance', label: 'Tài chính' },
  { key: 'dishes', label: 'Món & xu hướng' },
  { key: 'feedback', label: 'Feedback' },
  { key: 'portions', label: 'Định lượng' },
] as const;
type Tab = (typeof TABS)[number]['key'];

const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const short = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e9) return numberVi(Math.round(n / 1e8) / 10) + ' tỷ';
  if (a >= 1e6) return numberVi(Math.round(n / 1e5) / 10) + 'tr';
  if (a >= 1e3) return numberVi(Math.round(n / 1e3)) + 'k';
  return numberVi(n);
};
const monthVi = (m: string) => `T${Number(m.slice(5, 7))}/${m.slice(2, 4)}`;

function ReportsPage() {
  const isOwner = useIsOwner();
  const [from, setFrom] = useState(monthStartIso);
  const [to, setTo] = useState(todayIso);
  const [tab, setTab] = useState<Tab>('finance');
  const q = `from=${from}&to=${to}`;
  const rev = useApi<RevenueReport>(`/api/reports/revenue?${q}`);
  const an = useApi<Analytics>(`/api/reports/analytics?${q}`);
  const loading = rev.loading || an.loading;

  return (
    <>
      <section className="panel filter-panel no-print">
        <div className="table-head" style={{ alignItems: 'flex-end' }}>
          <DateRange from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Link className="btn secondary" href="/advisor">Xem lời khuyên</Link>
            {isOwner && <a className="btn primary" href={`/api/reports/revenue/export?${q}`} download>Xuất Excel</a>}
            <button className="btn ghost" onClick={() => window.print()}>In / PDF</button>
          </div>
        </div>
      </section>

      <div className="tabs no-print" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} className={tab === t.key ? 'on' : ''} onClick={() => setTab(t.key)}>{t.label}</button>
        ))}
      </div>

      <div className="print-only" style={{ marginBottom: 16 }}>
        <h2 style={{ margin: 0 }}>Báo cáo · {TABS.find((t) => t.key === tab)?.label}</h2>
        <div>Từ {dateVi(from)} đến {dateVi(to)}</div>
      </div>

      {(rev.error || an.error) && <div className="error-box">{rev.error || an.error}</div>}
      {an.data?.missing_tables && (
        <div className="error-box" style={{ background: 'var(--amber-soft)', color: 'var(--amber)', borderColor: 'var(--amber-line)' }}>
          Chưa tạo bảng Feedback / Định lượng trong CSDL. Chạy <b>npm run db:init</b> để bật đầy đủ tính năng.
        </div>
      )}
      {!rev.data || !an.data ? <Empty icon="⏳" title="Đang tải báo cáo…" /> : (
        <div key={tab} className="tab-in" style={{ opacity: loading ? 0.6 : 1 }}>
          {tab === 'finance' && <Finance r={rev.data} a={an.data} />}
          {tab === 'dishes' && <Dishes a={an.data} />}
          {tab === 'feedback' && <FeedbackTab a={an.data} />}
          {tab === 'portions' && <Portions a={an.data} />}
        </div>
      )}
    </>
  );
}

function Kpi({ label, value, note, delta, invert, tone }: {
  label: string; value: string; note?: string; delta?: number | null; invert?: boolean; tone?: 'pos' | 'neg';
}) {
  return (
    <div className="stat">
      <div><div className="stat-label">{label}</div><div className="stat-note">{note}</div></div>
      <div className={'stat-value ' + (tone ?? '')}>{value}</div>
      {delta !== undefined && <div className="stat-delta"><Delta value={delta} invert={invert} /> <span>so với kỳ trước</span></div>}
    </div>
  );
}

/* ================= Tài chính ================= */
function Finance({ r, a }: { r: RevenueReport; a: Analytics }) {
  const [hideEmpty, setHideEmpty] = useState(true);
  const c = a.current;
  const p = a.previous;
  const daily = hideEmpty ? r.daily.filter((d) => d.orders || d.import_cost) : r.daily;
  const foodCost = c.revenue ? Math.round(((c.cogs || c.import_cost) / c.revenue) * 100) : 0;
  const retRate = c.customers ? Math.round((c.returning_customers / c.customers) * 100) : 0;
  const useCogs = c.cogs > 0;
  const hours = a.hours.filter((h) => h.hour >= 6);
  const compare: [string, number, number, boolean?][] = [
    ['Doanh thu', c.revenue, p.revenue],
    ['Số đơn', c.orders, p.orders],
    ['Giá trị TB / đơn', c.avg_order, p.avg_order],
    ['Số phần bán ra', c.items_sold, p.items_sold],
    ['Tiền nhập kho', c.import_cost, p.import_cost, true],
    ['Giá vốn theo định lượng', c.cogs, p.cogs, true],
    ['Lãi gộp (doanh thu − giá vốn)', c.gross_profit, p.gross_profit],
    ['Dòng tiền (doanh thu − nhập kho)', c.cash_profit, p.cash_profit],
    ['Khách mua', c.customers, p.customers],
  ];
  const isMoney = (label: string) => !['Số đơn', 'Số phần bán ra', 'Khách mua'].includes(label);

  return (
    <>
      <section className="stats four">
        <Kpi label="Doanh thu" value={money(c.revenue)} note={`TB ${money(c.avg_order)} / đơn`} delta={pctChange(c.revenue, p.revenue)} />
        <Kpi label="Số đơn" value={String(c.orders)} note={`${c.items_sold} phần`} delta={pctChange(c.orders, p.orders)} />
        <Kpi label={useCogs ? 'Lãi gộp (theo định lượng)' : 'Lãi gộp (trừ nhập kho)'} value={money(useCogs ? c.gross_profit : c.cash_profit)}
          tone={(useCogs ? c.gross_profit : c.cash_profit) >= 0 ? 'pos' : 'neg'}
          note={c.revenue ? `Biên ${Math.round(((useCogs ? c.gross_profit : c.cash_profit) / c.revenue) * 100)}%` : ''}
          delta={pctChange(useCogs ? c.gross_profit : c.cash_profit, useCogs ? p.gross_profit : p.cash_profit)} />
        <Kpi label="Tiền nhập kho" value={money(c.import_cost)} note="Chi phí nguyên liệu" delta={pctChange(c.import_cost, p.import_cost)} invert />
      </section>
      <section className="stats four">
        <Kpi label="Giá trị TB / đơn" value={money(c.avg_order)} delta={pctChange(c.avg_order, p.avg_order)} />
        <Kpi label="Tỷ lệ chi phí NVL" value={`${foodCost}%`} note={useCogs ? 'Giá vốn / doanh thu' : 'Nhập kho / doanh thu'}
          tone={foodCost > 45 ? 'neg' : foodCost && foodCost <= 35 ? 'pos' : undefined} />
        <Kpi label="Khách quay lại" value={`${retRate}%`} note={`${c.returning_customers}/${c.customers} khách`} />
        <Kpi label="Đánh giá TB" value={c.avg_rating !== null ? `${c.avg_rating}★` : '—'} note={`${c.feedback_count} feedback`} />
      </section>

      <main className="layout report">
        <div className="stack">
          <section className="panel">
            <div className="section-title"><h2>Doanh thu & nhập kho theo ngày</h2></div>
            {r.daily.length <= 120 ? (
              <ColumnChart series={['Doanh thu', 'Nhập kho']} format={money}
                labelEvery={Math.ceil(r.daily.length / 10)}
                data={r.daily.map((d) => ({ label: d.date.slice(8, 10), tip: `${dateVi(d.date)} · ${d.orders} đơn`, values: [d.revenue, d.import_cost] }))} />
            ) : <p className="sub">Khoảng ngày dài — xem biểu đồ 12 tháng bên dưới.</p>}
            <label className="no-print" style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, margin: '16px 0 10px' }}>
              <input type="checkbox" checked={hideEmpty} onChange={(e) => setHideEmpty(e.target.checked)} /> Ẩn ngày không có số liệu
            </label>
            {!daily.length ? <Empty icon="📊" title="Không có số liệu trong kỳ này" /> : (
              <div className="table-wrap scroll-y">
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
            <div className="section-title"><h2>12 tháng gần nhất</h2><span className="hint">Chi phí = {useCogs ? 'giá vốn theo định lượng' : 'tiền nhập kho'}</span></div>
            <ColumnChart series={['Doanh thu', 'Chi phí']} format={money}
              data={a.monthly.map((m) => ({ label: monthVi(m.month), tip: `Tháng ${monthVi(m.month)} · ${m.orders} đơn`, values: [m.revenue, useCogs ? m.cogs : m.import_cost] }))} />
            <div className="table-wrap" style={{ marginTop: 14 }}>
              <table className="data">
                <thead><tr><th>Tháng</th><th className="num">Đơn</th><th className="num">Doanh thu</th><th className="num">Nhập kho</th><th className="num">Giá vốn</th><th className="num">Lãi gộp</th></tr></thead>
                <tbody>
                  {[...a.monthly].reverse().filter((m) => m.orders || m.import_cost).map((m) => (
                    <tr key={m.month}>
                      <td>{monthVi(m.month)}</td><td className="num">{m.orders}</td><td className="num">{money(m.revenue)}</td>
                      <td className="num muted">{money(m.import_cost)}</td><td className="num muted">{money(m.cogs)}</td>
                      <td className="num">{money(m.revenue - (useCogs ? m.cogs : m.import_cost))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid2">
            <section className="panel">
              <h2>Theo thứ trong tuần</h2>
              <p className="sub">Doanh thu cộng dồn trong kỳ.</p>
              <ColumnChart series={['Doanh thu']} format={money} height={140}
                data={[1, 2, 3, 4, 5, 6, 0].map((d) => ({ label: WEEKDAYS[d], tip: `${WEEKDAYS[d]} · ${a.weekday[d].orders} đơn`, values: [a.weekday[d].revenue] }))} />
            </section>
            <section className="panel">
              <h2>Theo giờ đặt đơn</h2>
              <p className="sub">Số đơn theo khung giờ (6h–24h).</p>
              <ColumnChart series={['Số đơn']} format={(n) => numberVi(n)} height={140} labelEvery={3}
                data={hours.map((h) => ({ label: `${h.hour}h`, tip: `${h.hour}h–${h.hour + 1}h · ${money(h.revenue)}`, values: [h.orders] }))} />
            </section>
          </div>
        </div>

        <div className="stack">
          <section className="panel">
            <h2>So với kỳ trước</h2>
            <p className="sub">Kỳ trước: {dateVi(p.from)} – {dateVi(p.to)}</p>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>Chỉ tiêu</th><th className="num">Kỳ này</th><th className="num">Thay đổi</th></tr></thead>
                <tbody>
                  {compare.map(([label, cur, prev, inv]) => (
                    <tr key={label} title={`Kỳ trước: ${isMoney(label) ? money(prev) : prev}`}>
                      <td style={{ whiteSpace: 'normal' }}>{label}</td>
                      <td className="num">{isMoney(label) ? short(cur) : cur}</td>
                      <td className="num"><Delta value={pctChange(cur, prev)} invert={inv} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel">
            <h2>Món mang lại doanh thu</h2>
            <p className="sub">Doanh thu món chỉ tính đơn không nhập tiền custom.</p>
            {!r.top_items.length ? <Empty icon="🍰" title="Chưa có món nào được bán" /> : (
              <BarList format={money} rows={r.top_items.slice(0, 8).map((t) => ({ label: t.name, value: t.revenue, note: `${t.qty} phần` }))} />
            )}
            {r.custom_revenue > 0 && <p className="footnote">Doanh thu từ đơn tiền custom: <b>{money(r.custom_revenue)}</b></p>}
          </section>
        </div>
      </main>
    </>
  );
}

/* ================= Món & xu hướng ================= */
function DishCard({ kind, d, text }: { kind: string; d: DishStat | null | undefined; text: (d: DishStat) => string }) {
  return (
    <div className="stat highlight">
      <div><div className="stat-label">{kind}</div><div className="stat-note">{d ? text(d) : 'Chưa đủ dữ liệu'}</div></div>
      <div className="stat-value">{d?.name ?? '—'}</div>
    </div>
  );
}

function Dishes({ a }: { a: Analytics }) {
  const trend = a.trending[0];
  const down = a.declining[0];
  const best = [...a.dishes].filter((d) => d.feedback_count >= 1).sort((x, y) => (y.avg_rating ?? 0) - (x.avg_rating ?? 0))[0];
  return (
    <>
      <section className="stats four">
        <DishCard kind="Món yêu thích nhất" d={a.favorite} text={(d) => `${d.qty} phần · điểm ${d.favorite_score}/100${d.avg_rating ? ` · ${d.avg_rating}★` : ''}`} />
        <DishCard kind="Đang là trend" d={trend} text={(d) => (d.growth === null ? `Mới nổi · ${d.qty} phần` : `▲ ${Math.round(d.growth)}% · ${d.qty} phần`)} />
        <DishCard kind="Được khen nhiều nhất" d={best} text={(d) => `${d.avg_rating}★ · ${d.feedback_count} đánh giá`} />
        <DishCard kind="Đang giảm" d={down} text={(d) => `▼ ${Math.abs(Math.round(d.growth ?? -100))}% · còn ${d.qty} phần`} />
      </section>
      <p className="hint" style={{ margin: '-6px 0 14px' }}>
        Điểm yêu thích = 60% độ phổ biến (so với món bán nhiều nhất) + 40% số sao (chưa có đánh giá thì tính 3,5★). Trend so với cùng kỳ trước: {dateVi(a.previous.from)} – {dateVi(a.previous.to)}.
      </p>

      <main className="layout report">
        <section className="panel">
          <h2>Bảng xếp hạng món</h2>
          <p className="sub">{a.dishes.length} món được bán trong kỳ.</p>
          {!a.dishes.length ? <Empty title="Chưa có món nào được bán" /> : (
            <div className="table-wrap">
              <table className="data">
                <thead><tr>
                  <th>Món</th><th className="num">SL</th><th className="num">So kỳ trước</th><th className="num">Tỷ trọng</th>
                  <th className="num">Doanh thu</th><th className="num">Đánh giá</th><th className="num">Lãi / phần</th><th className="num">Điểm</th>
                </tr></thead>
                <tbody>
                  {a.dishes.map((d) => (
                    <tr key={d.name}>
                      <td style={{ whiteSpace: 'normal', minWidth: 120 }}>{d.name}</td>
                      <td className="num">{d.qty}</td>
                      <td className="num">{d.growth === null ? <span className="delta up">mới</span> : <Delta value={d.growth} />}</td>
                      <td className="num muted">{numberVi(d.share)}%</td>
                      <td className="num">{money(d.revenue)}</td>
                      <td className="num">{d.avg_rating !== null ? <Stars value={d.avg_rating} count={d.feedback_count} /> : <span className="muted">—</span>}</td>
                      <td className="num">{d.margin !== null ? <span style={{ color: d.margin < 55 ? 'var(--red)' : undefined }}>{d.margin}%</span> : <span className="muted">—</span>}</td>
                      <td className="num"><b>{d.favorite_score}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <div className="stack">
          <section className="panel">
            <h2>Món đang lên</h2>
            <p className="sub">Bán ≥ 3 phần và tăng ≥ 15% so với kỳ trước.</p>
            {!a.trending.length ? <Empty title="Chưa có món nào tăng rõ rệt" /> : (
              <BarList format={(n) => `${n} phần`} rows={a.trending.map((d) => ({
                label: d.name, value: d.qty, note: d.growth === null ? 'Món mới nổi' : `Tăng ${Math.round(d.growth)}% (kỳ trước ${d.prev_qty})`,
              }))} />
            )}
          </section>
          <section className="panel">
            <h2>Món đang giảm</h2>
            <p className="sub">Giảm ≥ 15% so với kỳ trước.</p>
            {!a.declining.length ? <Empty title="Không có món nào giảm mạnh" /> : (
              <BarList format={(n) => `${n} phần`} rows={a.declining.map((d) => ({
                label: d.name, value: d.qty, note: `Kỳ trước ${d.prev_qty} phần${d.growth !== null ? ` · giảm ${Math.abs(Math.round(d.growth))}%` : ''}`,
              }))} />
            )}
          </section>
        </div>
      </main>
    </>
  );
}

/* ================= Feedback ================= */
function FeedbackTab({ a }: { a: Analytics }) {
  const f = a.feedback;
  const total = f.distribution.reduce((s, n) => s + n, 0);
  const share = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  return (
    <>
      <section className="stats four">
        <Kpi label="Điểm trung bình" value={a.current.avg_rating !== null ? `${a.current.avg_rating}★` : '—'}
          note={a.previous.avg_rating !== null ? `Kỳ trước ${a.previous.avg_rating}★` : ''} />
        <Kpi label="Số feedback" value={String(total)} note={a.current.orders ? `≈ ${Math.round((total / a.current.orders) * 100)}% số đơn` : ''}
          delta={pctChange(total, a.previous.feedback_count)} />
        <Kpi label="Hài lòng (4–5★)" value={`${share(f.distribution[3] + f.distribution[4])}%`} tone="pos" />
        <Kpi label="Chưa hài lòng (1–2★)" value={`${share(f.distribution[0] + f.distribution[1])}%`} tone={f.distribution[0] + f.distribution[1] ? 'neg' : undefined} />
      </section>
      <main className="layout report">
        <section className="panel">
          <h2>Khách nói gì gần đây</h2>
          <p className="sub">Ghi feedback ở trang Đơn hàng (nút “Feedback” trên mỗi đơn), hoặc trong nút ⋯ ở Khách hàng, Thực đơn.</p>
          <div className="fb-history">
            {!f.recent.length ? <Empty title="Chưa có feedback trong kỳ" hint="Hỏi khách sau mỗi đơn và ghi lại để biết món nào được yêu thích." />
              : f.recent.map((x) => <FeedbackItem key={x.id} f={x} />)}
          </div>
        </section>
        <div className="stack">
          <section className="panel">
            <h2>Phân bố số sao</h2>
            <p className="sub">{total} đánh giá trong kỳ.</p>
            <BarList format={(n) => `${n} (${share(n)}%)`} rows={[5, 4, 3, 2, 1].map((s) => ({ label: `${s}★`, value: f.distribution[s - 1] }))} />
          </section>
          <section className="panel">
            <h2>Đánh giá theo món</h2>
            <p className="sub">Món điểm thấp nhất ở trên để ưu tiên cải thiện.</p>
            {!f.by_dish.length ? <Empty title="Chưa có đánh giá theo món" /> : (
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>Món</th><th className="num">Điểm</th><th className="num">Lượt</th></tr></thead>
                  <tbody>{f.by_dish.map((d) => (
                    <tr key={d.name}><td style={{ whiteSpace: 'normal' }}>{d.name}</td><td className="num"><Stars value={d.avg} /></td><td className="num">{d.count}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </main>
    </>
  );
}

/* ================= Định lượng ================= */
function Portions({ a }: { a: Analytics }) {
  const withRecipe = a.dishes.filter((d) => d.has_recipe);
  const without = a.dishes.filter((d) => !d.has_recipe);
  const coverage = a.current.items_sold ? Math.round((withRecipe.reduce((s, d) => s + d.qty, 0) / a.current.items_sold) * 100) : 0;
  const usedCost = a.usage.reduce((s, u) => s + u.used_cost, 0);
  return (
    <>
      <section className="stats four">
        <Kpi label="Giá vốn theo định lượng" value={money(a.current.cogs)} note="Số phần bán × định lượng" />
        <Kpi label="Tiền nhập kho" value={money(a.current.import_cost)} note="Thực chi trong kỳ" />
        <Kpi label="Chênh lệch nhập − dùng" value={money(a.current.import_cost - usedCost)}
          note="Dương: nhập dư / tồn kho / hao hụt" tone={a.current.import_cost - usedCost > 0 ? undefined : 'pos'} />
        <Kpi label="Món đã có định lượng" value={`${coverage}%`} note={`theo số phần bán (${withRecipe.length}/${a.dishes.length} món)`} />
      </section>
      <main className="layout report">
        <section className="panel">
          <div className="section-title"><h2>Tiêu hao nguyên liệu dự kiến</h2><Link className="btn ghost small no-print" href="/menu">Sửa định lượng</Link></div>
          <p className="sub">Lượng dùng = số phần đã bán × định lượng mỗi phần. So với lượng nhập trong cùng kỳ.</p>
          {!a.usage.length ? <Empty title="Chưa có định lượng" hint="Vào Thực đơn → nút “Thêm định lượng” ở mỗi món để nhập nguyên liệu cho 1 phần." /> : (
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>Nguyên liệu</th><th className="num">Dùng dự kiến</th><th className="num">Nhập trong kỳ</th><th className="num">Chênh lệch</th><th className="num">Đơn giá BQ</th><th className="num">Chi phí dùng</th></tr></thead>
                <tbody>
                  {a.usage.map((u) => {
                    const diff = u.imported - u.used;
                    return (
                      <tr key={u.ingredient_id}>
                        <td>{u.name}</td>
                        <td className="num">{numberVi(u.used)} {u.unit}</td>
                        <td className="num muted">{numberVi(u.imported)} {u.unit}</td>
                        <td className="num" style={{ color: diff < 0 ? 'var(--red)' : undefined }} title={diff < 0 ? 'Dùng nhiều hơn nhập: đang lấy từ tồn kho cũ' : ''}>
                          {diff > 0 ? '+' : ''}{numberVi(Math.round(diff * 1000) / 1000)} {u.unit}
                        </td>
                        <td className="num muted">{money(u.unit_cost)}</td>
                        <td className="num">{money(u.used_cost)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot><tr><td colSpan={5}>Tổng</td><td className="num">{money(usedCost)}</td></tr></tfoot>
              </table>
            </div>
          )}
        </section>
        <div className="stack">
          <section className="panel">
            <h2>Giá vốn & lãi mỗi phần</h2>
            <p className="sub">Giá vốn nên ≤ 35% giá bán.</p>
            {!withRecipe.length ? <Empty title="Chưa có món nào có định lượng" /> : (
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>Món</th><th className="num">Giá vốn</th><th className="num">Lãi</th></tr></thead>
                  <tbody>{withRecipe.map((d) => (
                    <tr key={d.name} title={`Giá bán ${money(d.price)}`}>
                      <td style={{ whiteSpace: 'normal' }}>{d.name}</td>
                      <td className="num">{money(d.unit_cost)}</td>
                      <td className="num" style={{ color: (d.margin ?? 100) < 55 ? 'var(--red)' : undefined }}>{d.margin ?? '—'}%</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </section>
          {!!without.length && (
            <section className="panel">
              <h2>Món chưa có định lượng</h2>
              <p className="sub">Bổ sung để giá vốn và lời khuyên chính xác hơn.</p>
              <div className="chip-list">{without.map((d) => <span key={d.name} className="muted-chip">{d.name} · {d.qty} phần</span>)}</div>
            </section>
          )}
        </div>
      </main>
    </>
  );
}
