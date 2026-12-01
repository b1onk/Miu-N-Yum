'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import type { Analytics, DishStat, RevenueReport } from '@/lib/types';
import { DateRange } from '@/components/DateRange';
import { BarList, ColumnChart, Delta, pctChange } from '@/components/charts';
import { FeedbackItem, Stars } from '@/components/feedback';
import { DeepSection, Fold, Insights, MiniStats, SplitBar, type InsightTone } from '@/components/report-kit';
import { Empty, useMounted, dateVi, dateTimeVi, money, monthStartIso, numberVi, todayIso, useApi, useIsOwner } from '@/components/ui';

// Trang mặc định lọc theo ngày hôm nay; HTML prerender mang ngày lúc build nên chỉ vẽ ở trình duyệt
export default function ReportsPageGate() {
  return useMounted() ? <ReportsPage /> : <Empty icon="⏳" title="Đang tải…" />;
}

const TABS = [
  { key: 'finance', label: 'Tài chính' },
  { key: 'customers', label: 'Khách hàng' },
  { key: 'dishes', label: 'Món & xu hướng' },
  { key: 'feedback', label: 'Feedback' },
  { key: 'portions', label: 'Định lượng' },
] as const;
type Tab = (typeof TABS)[number]['key'];

const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const WEEKDAY_FULL = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
const short = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e9) return numberVi(Math.round(n / 1e8) / 10) + ' tỷ';
  if (a >= 1e6) return numberVi(Math.round(n / 1e5) / 10) + 'tr';
  if (a >= 1e3) return numberVi(Math.round(n / 1e3)) + 'k';
  return numberVi(n);
};
const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);
const monthVi = (m: string) => `T${Number(m.slice(5, 7))}/${m.slice(2, 4)}`;
const updown = (v: number) => (v >= 0 ? 'tăng' : 'giảm');
type Insight = { tone: InsightTone; text: ReactNode };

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
            {isOwner && <a className="btn secondary" href={`/api/reports/revenue/export?${q}`} download>Xuất Excel</a>}
            <button className="btn ghost" onClick={() => window.print()}>In / PDF</button>
            <Link className="btn ghost" href="/advisor">Lời khuyên</Link>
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
          {tab === 'customers' && <Customers a={an.data} />}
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
  const d = a.deep;
  const daily = hideEmpty ? r.daily.filter((x) => x.orders || x.import_cost) : r.daily;
  const useCogs = c.cogs > 0;
  const profit = useCogs ? c.gross_profit : c.cash_profit;
  const margin = pct(profit, c.revenue);
  const foodCost = pct(c.cogs || c.import_cost, c.revenue);
  const retRate = pct(c.returning_customers, c.customers);
  const hours = a.hours.filter((h) => h.hour >= 6);

  // Nhịp bán theo ngày
  const active = r.daily.filter((x) => x.orders > 0);
  const best = active.reduce<typeof active[number] | null>((m, x) => (!m || x.revenue > m.revenue ? x : m), null);
  const worst = active.reduce<typeof active[number] | null>((m, x) => (!m || x.revenue < m.revenue ? x : m), null);
  const bestWd = [...a.weekday].sort((x, y) => y.revenue - x.revenue)[0];
  const peak = [...a.hours].sort((x, y) => y.orders - x.orders)[0];

  const revDelta = pctChange(c.revenue, p.revenue);
  const insights: Insight[] = [];
  if (revDelta !== null && c.revenue) {
    insights.push({ tone: revDelta >= 0 ? 'good' : 'bad', text: <>Doanh thu <b>{updown(revDelta)} {Math.abs(Math.round(revDelta))}%</b> so với kỳ trước ({short(p.revenue)} → {short(c.revenue)}).</> });
  } else if (!c.orders) {
    insights.push({ tone: 'info', text: 'Chưa có đơn nào trong khoảng ngày này.' });
  }
  if (c.revenue) {
    insights.push(margin >= 55
      ? { tone: 'good', text: <>Biên lãi gộp <b>{margin}%</b>, chi phí nguyên liệu chiếm {foodCost}% doanh thu.</> }
      : { tone: foodCost > 45 ? 'bad' : 'warn', text: <>Chi phí nguyên liệu chiếm <b>{foodCost}%</b> doanh thu (nên ≤ 35%), biên lãi còn {margin}%.</> });
  }
  if (d?.orders.unpaid_orders) {
    insights.push({ tone: 'warn', text: <>Còn <b>{d.orders.unpaid_orders} đơn chưa thu tiền</b>, tổng {money(d.orders.unpaid_value)}.</> });
  }
  if (bestWd?.revenue && peak?.orders) {
    insights.push({ tone: 'info', text: <>Bán chạy nhất vào <b>{WEEKDAY_FULL[bestWd.day]}</b>, đông đơn nhất khung <b>{peak.hour}h–{peak.hour + 1}h</b>.</> });
  }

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
  const cancelRate = d ? pct(d.orders.cancelled, d.orders.cancelled + c.orders) : 0;

  return (
    <>
      <Insights items={insights.slice(0, 4)} />

      <section className="stats four">
        <Kpi label="Doanh thu" value={money(c.revenue)} note={`TB ${money(c.avg_order)} / đơn`} delta={revDelta} />
        <Kpi label="Số đơn" value={String(c.orders)} note={`${c.items_sold} phần`} delta={pctChange(c.orders, p.orders)} />
        <Kpi label={useCogs ? 'Lãi gộp (theo định lượng)' : 'Lãi gộp (trừ nhập kho)'} value={money(profit)}
          tone={profit >= 0 ? 'pos' : 'neg'} note={c.revenue ? `Biên ${margin}%` : ''}
          delta={pctChange(profit, useCogs ? p.gross_profit : p.cash_profit)} />
        <Kpi label="Tiền nhập kho" value={money(c.import_cost)} note="Chi phí nguyên liệu" delta={pctChange(c.import_cost, p.import_cost)} invert />
      </section>

      <main className="layout report">
        <section className="panel">
          <div className="section-title"><h2>Doanh thu & nhập kho theo ngày</h2></div>
          {r.daily.length <= 120 ? (
            <ColumnChart series={['Doanh thu', 'Nhập kho']} format={money}
              labelEvery={Math.ceil(r.daily.length / 10)}
              data={r.daily.map((x) => ({ label: x.date.slice(8, 10), tip: `${dateVi(x.date)} · ${x.orders} đơn`, values: [x.revenue, x.import_cost] }))} />
          ) : <p className="sub">Khoảng ngày dài — xem biểu đồ 12 tháng ở phần chuyên sâu.</p>}
          <Fold inline id="fin-daily" title="Bảng chi tiết theo ngày" hint={`${active.length} ngày có đơn`}>
            <label className="no-print" style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, margin: '4px 0 10px' }}>
              <input type="checkbox" checked={hideEmpty} onChange={(e) => setHideEmpty(e.target.checked)} /> Ẩn ngày không có số liệu
            </label>
            {!daily.length ? <Empty icon="📊" title="Không có số liệu trong kỳ này" /> : (
              <div className="table-wrap scroll-y">
                <table className="data">
                  <thead><tr><th>Ngày</th><th className="num">Số đơn</th><th className="num">Doanh thu</th><th className="num">Nhập kho</th><th className="num">Lãi gộp</th></tr></thead>
                  <tbody>
                    {daily.map((x) => (
                      <tr key={x.date}>
                        <td>{dateVi(x.date)}</td>
                        <td className="num">{x.orders}</td>
                        <td className="num">{money(x.revenue)}</td>
                        <td className="num muted">{money(x.import_cost)}</td>
                        <td className="num" style={{ color: x.profit < 0 ? 'var(--red)' : undefined }}>{money(x.profit)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot><tr><td>Tổng</td><td className="num">{r.orders}</td><td className="num">{money(r.revenue)}</td><td className="num">{money(r.import_cost)}</td><td className="num">{money(r.profit)}</td></tr></tfoot>
                </table>
              </div>
            )}
          </Fold>
        </section>

        <section className="panel">
          <h2>Món mang lại doanh thu</h2>
          <p className="sub">Doanh thu món chỉ tính đơn không nhập tiền custom.</p>
          {!r.top_items.length ? <Empty icon="🍰" title="Chưa có món nào được bán" /> : (
            <BarList format={money} rows={r.top_items.slice(0, 8).map((t) => ({ label: t.name, value: t.revenue, note: `${t.qty} phần` }))} />
          )}
          {r.custom_revenue > 0 && <p className="footnote">Doanh thu từ đơn tiền custom: <b>{money(r.custom_revenue)}</b></p>}
        </section>
      </main>

      <DeepSection>
        <Fold id="fin-efficiency" icon="chart" tone="green" title="Hiệu quả & so với kỳ trước"
          desc={`Kỳ trước: ${dateVi(p.from)} – ${dateVi(p.to)}`}
          chips={[`NVL ${foodCost}%`, `Quay lại ${retRate}%`]}>
          <MiniStats items={[
            { label: 'Giá trị TB / đơn', value: money(c.avg_order), note: <Delta value={pctChange(c.avg_order, p.avg_order)} /> },
            { label: 'Số phần / đơn', value: c.orders ? numberVi(Math.round((c.items_sold / c.orders) * 10) / 10) : '—', note: `${c.items_sold} phần` },
            { label: 'Tỷ lệ chi phí NVL', value: `${foodCost}%`, note: useCogs ? 'Giá vốn / doanh thu' : 'Nhập kho / doanh thu',
              tone: foodCost > 45 ? 'neg' : foodCost && foodCost <= 35 ? 'pos' : undefined },
            { label: 'Khách quay lại', value: `${retRate}%`, note: `${c.returning_customers}/${c.customers} khách` },
            { label: 'Đánh giá TB', value: c.avg_rating !== null ? `${c.avg_rating}★` : '—', note: `${c.feedback_count} feedback` },
          ]} />
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Chỉ tiêu</th><th className="num">Kỳ này</th><th className="num">Kỳ trước</th><th className="num">Thay đổi</th></tr></thead>
              <tbody>
                {compare.map(([label, cur, prev, inv]) => (
                  <tr key={label}>
                    <td style={{ whiteSpace: 'normal' }}>{label}</td>
                    <td className="num">{isMoney(label) ? short(cur) : cur}</td>
                    <td className="num muted">{isMoney(label) ? short(prev) : prev}</td>
                    <td className="num"><Delta value={pctChange(cur, prev)} invert={inv} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Fold>

        {d && (
          <Fold id="fin-orders" icon="receipt" tone="peach" title="Đơn hàng & thanh toán"
            desc="Tiền đến từ đâu, thu bằng gì, đơn thường bao nhiêu tiền"
            chips={[d.orders.unpaid_orders ? `Chưa thu ${short(d.orders.unpaid_value)}` : 'Đã thu đủ', d.orders.cancelled ? `Huỷ ${cancelRate}%` : null]}>
            <SplitBar title="Thu tiền" format={money} parts={[
              { label: 'Chuyển khoản', value: d.orders.paid_bank, color: 'var(--series-1)' },
              { label: 'Tiền mặt', value: d.orders.paid_cash, color: 'var(--series-2)' },
              { label: 'Chưa thu', value: d.orders.unpaid_value, color: 'var(--line-strong)' },
            ]} />
            <SplitBar title="Doanh thu gồm" format={money} parts={[
              { label: 'Tiền món', value: d.orders.items_total, color: 'var(--series-1)' },
              { label: 'Đơn tiền custom', value: d.orders.custom_amount, color: 'var(--sky)' },
              { label: 'Phí ship', value: d.orders.ship_fee, color: 'var(--series-2)' },
            ]} />
            <MiniStats items={[
              { label: 'Đơn giao hàng', value: String(d.orders.delivery_orders), note: `${pct(d.orders.delivery_orders, c.orders)}% số đơn` },
              { label: 'Lấy tại quán', value: String(d.orders.pickup_orders), note: `${pct(d.orders.pickup_orders, c.orders)}% số đơn` },
              { label: 'Giảm giá', value: money(d.orders.discount), note: `${d.orders.discount_orders} đơn có giảm` },
              { label: 'Đơn huỷ', value: String(d.orders.cancelled), note: d.orders.cancelled ? `${cancelRate}% · ${short(d.orders.cancelled_value)}` : 'Không có',
                tone: cancelRate >= 5 ? 'neg' : undefined },
            ]} />
            <div>
              <h3 className="rep-h3">Đơn thường bao nhiêu tiền?</h3>
              <p className="sub">Số đơn theo giá trị đơn. Nhiều đơn nhỏ → thử combo / gợi ý thêm món để tăng giá trị đơn.</p>
              <BarList format={(n) => `${n} đơn`} rows={d.orders.buckets.map((b) => ({
                label: b.label, value: b.orders, note: b.orders ? `${pct(b.orders, c.orders)}% số đơn · ${short(b.revenue)}` : undefined,
              }))} />
            </div>
          </Fold>
        )}

        <Fold id="fin-rhythm" icon="sun" tone="sky" title="Nhịp bán: ngày, thứ & giờ"
          desc="Ngày nào bán tốt, lúc nào đông khách để chuẩn bị hàng"
          chips={[bestWd?.revenue ? `Đỉnh: ${WEEKDAY_FULL[bestWd.day]}` : null, peak?.orders ? `${peak.hour}h–${peak.hour + 1}h` : null]}>
          <MiniStats items={[
            { label: 'Ngày có đơn', value: `${active.length}/${r.daily.length}`, note: `${r.daily.length - active.length} ngày không có đơn` },
            { label: 'TB mỗi ngày bán', value: active.length ? short(Math.round(c.revenue / active.length)) : '—', note: active.length ? `${numberVi(Math.round((c.orders / active.length) * 10) / 10)} đơn / ngày` : undefined },
            { label: 'Ngày cao nhất', value: best ? short(best.revenue) : '—', note: best ? `${dateVi(best.date)} · ${best.orders} đơn` : undefined, tone: 'pos' },
            { label: 'Ngày thấp nhất', value: worst ? short(worst.revenue) : '—', note: worst ? `${dateVi(worst.date)} · ${worst.orders} đơn` : undefined },
          ]} />
          <div className="grid2">
            <div>
              <h3 className="rep-h3">Theo thứ trong tuần</h3>
              <p className="sub">Doanh thu cộng dồn trong kỳ.</p>
              <ColumnChart series={['Doanh thu']} format={money} height={140}
                data={[1, 2, 3, 4, 5, 6, 0].map((w) => ({ label: WEEKDAYS[w], tip: `${WEEKDAY_FULL[w]} · ${a.weekday[w].orders} đơn`, values: [a.weekday[w].revenue] }))} />
            </div>
            <div>
              <h3 className="rep-h3">Theo giờ đặt đơn</h3>
              <p className="sub">Số đơn theo khung giờ (6h–24h).</p>
              <ColumnChart series={['Số đơn']} format={(n) => numberVi(n)} height={140} labelEvery={3}
                data={hours.map((h) => ({ label: `${h.hour}h`, tip: `${h.hour}h–${h.hour + 1}h · ${money(h.revenue)}`, values: [h.orders] }))} />
            </div>
          </div>
        </Fold>

        <Fold id="fin-monthly" icon="grid" tone="pink" title="12 tháng gần nhất"
          desc={`Chi phí = ${useCogs ? 'giá vốn theo định lượng' : 'tiền nhập kho'}`}
          chips={[(() => { const m = a.monthly.filter((x) => x.revenue); return m.length ? `${m.length} tháng có doanh thu` : null; })()]}>
          <ColumnChart series={['Doanh thu', 'Chi phí']} format={money}
            data={a.monthly.map((m) => ({ label: monthVi(m.month), tip: `Tháng ${monthVi(m.month)} · ${m.orders} đơn`, values: [m.revenue, useCogs ? m.cogs : m.import_cost] }))} />
          <div className="table-wrap">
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
        </Fold>
      </DeepSection>
    </>
  );
}

/* ================= Khách hàng ================= */
function Customers({ a }: { a: Analytics }) {
  const c = a.current;
  const p = a.previous;
  const k = a.deep?.customers;
  const retRate = pct(c.returning_customers, c.customers);
  const perCustomer = c.customers ? Math.round(c.revenue / c.customers) : 0;
  const top3 = k ? k.top.slice(0, 3).reduce((s, x) => s + x.revenue, 0) : 0;

  const insights: Insight[] = [];
  if (k?.new_customers) insights.push({ tone: 'good', text: <>Có <b>{k.new_customers} khách mới</b>, mang về {money(k.new_revenue)}.</> });
  if (c.customers) insights.push({ tone: retRate >= 40 ? 'good' : 'warn', text: <><b>{retRate}%</b> khách là khách quen đã từng mua trước đây.</> });
  if (k?.lost) insights.push({ tone: 'warn', text: <><b>{k.lost} khách</b> mua ở kỳ trước nhưng kỳ này chưa quay lại — có thể nhắn hỏi thăm.</> });
  if (k && top3 && c.revenue) insights.push({ tone: 'info', text: <>3 khách mua nhiều nhất chiếm <b>{pct(top3, c.revenue)}%</b> doanh thu.</> });

  return (
    <>
      <Insights items={insights} />
      <section className="stats four">
        <Kpi label="Khách mua" value={String(c.customers)} delta={pctChange(c.customers, p.customers)} note={`${c.orders} đơn`} />
        <Kpi label="Khách mới" value={k ? String(k.new_customers) : '—'} note="Lần đầu mua ở quán" />
        <Kpi label="Khách quay lại" value={`${retRate}%`} note={`${c.returning_customers}/${c.customers} khách`} />
        <Kpi label="Chi tiêu TB / khách" value={money(perCustomer)} note={c.customers ? `${numberVi(Math.round((c.orders / c.customers) * 10) / 10)} đơn / khách` : ''}
          delta={pctChange(perCustomer, p.customers ? p.revenue / p.customers : 0)} />
      </section>

      <section className="panel">
        <div className="section-title"><h2>Khách mua nhiều nhất</h2><Link className="text-link no-print" href="/customers">Tất cả khách</Link></div>
        {!k?.top.length ? <Empty title="Chưa có khách mua trong kỳ" /> : (
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Khách</th><th className="num">Số đơn</th><th className="num">Đã chi</th><th className="num">Tỷ trọng</th><th className="num">Lần gần nhất</th></tr></thead>
              <tbody>{k.top.map((x) => (
                <tr key={x.name}>
                  <td style={{ whiteSpace: 'normal' }}>{x.name}{x.is_new && <span className="muted-chip">mới</span>}</td>
                  <td className="num">{x.orders}</td>
                  <td className="num">{money(x.revenue)}</td>
                  <td className="num muted">{pct(x.revenue, c.revenue)}%</td>
                  <td className="num muted">{dateTimeVi(x.last_at)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>

      {k && (
        <DeepSection>
          <Fold id="cus-retention" icon="users" tone="peach" title="Khách mới & giữ chân khách"
            desc="Doanh thu đến từ khách mới hay khách quen, bao nhiêu khách chỉ mua một lần"
            chips={[`Mới ${pct(k.new_revenue, c.revenue)}% doanh thu`, k.lost ? `${k.lost} khách chưa quay lại` : null]}>
            <SplitBar title="Doanh thu theo loại khách" format={money} parts={[
              { label: 'Khách quen', value: k.returning_revenue, color: 'var(--series-1)' },
              { label: 'Khách mới', value: k.new_revenue, color: 'var(--series-2)' },
            ]} />
            <MiniStats items={[
              { label: 'Mua 1 lần trong kỳ', value: String(k.one_time), note: `${pct(k.one_time, c.customers)}% số khách` },
              { label: 'Mua từ 2 lần', value: String(c.customers - k.one_time), note: `${pct(c.customers - k.one_time, c.customers)}% số khách`, tone: 'pos' },
              { label: 'Chưa quay lại', value: String(k.lost), note: 'Có mua kỳ trước, kỳ này chưa', tone: k.lost ? 'neg' : undefined },
              { label: 'Khách kỳ trước', value: String(p.customers), note: `${dateVi(p.from)} – ${dateVi(p.to)}` },
            ]} />
            <p className="footnote">Khách được nhận theo tên trên đơn. Khách mới = lần đầu tiên có đơn ở quán nằm trong kỳ này.</p>
          </Fold>
        </DeepSection>
      )}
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

const QUADRANTS = [
  { key: 'star', title: 'Ngôi sao', hint: 'Bán chạy, lãi cao → giữ chất lượng, đặt ở vị trí nổi bật.' },
  { key: 'horse', title: 'Bán chạy, lãi thấp', hint: 'Xem lại định lượng hoặc tăng giá nhẹ.' },
  { key: 'puzzle', title: 'Lãi cao, bán chậm', hint: 'Quảng bá thêm, gợi ý kèm món bán chạy.' },
  { key: 'weak', title: 'Cần xem lại', hint: 'Bán chậm và lãi thấp → cân nhắc thay món.' },
] as const;

function Dishes({ a }: { a: Analytics }) {
  const trend = a.trending[0];
  const down = a.declining[0];
  const best = [...a.dishes].filter((d) => d.feedback_count >= 1).sort((x, y) => (y.avg_rating ?? 0) - (x.avg_rating ?? 0))[0];

  // Ma trận thực đơn: so với trung bình các món có định lượng
  const costed = a.dishes.filter((d) => d.margin !== null && d.qty > 0);
  const avgQty = costed.reduce((s, d) => s + d.qty, 0) / (costed.length || 1);
  const avgMargin = costed.reduce((s, d) => s + (d.margin ?? 0), 0) / (costed.length || 1);
  const quad = (d: DishStat) => (d.qty >= avgQty ? ((d.margin ?? 0) >= avgMargin ? 'star' : 'horse') : ((d.margin ?? 0) >= avgMargin ? 'puzzle' : 'weak'));
  const stars = costed.filter((d) => quad(d) === 'star').length;

  // Độ tập trung doanh thu
  const byRev = [...a.dishes].filter((d) => d.revenue > 0).sort((x, y) => y.revenue - x.revenue);
  const totalRev = byRev.reduce((s, d) => s + d.revenue, 0);
  let acc = 0;
  const core = byRev.findIndex((d) => (acc += d.revenue) >= totalRev * 0.8) + 1;
  const tail = byRev.filter((d) => d.revenue / (totalRev || 1) < 0.02);
  const pairs = a.deep?.pairs ?? [];

  return (
    <>
      <section className="stats four">
        <DishCard kind="Món yêu thích nhất" d={a.favorite} text={(d) => `${d.qty} phần · điểm ${d.favorite_score}/100${d.avg_rating ? ` · ${d.avg_rating}★` : ''}`} />
        <DishCard kind="Đang là trend" d={trend} text={(d) => (d.growth === null ? `Mới nổi · ${d.qty} phần` : `▲ ${Math.round(d.growth)}% · ${d.qty} phần`)} />
        <DishCard kind="Được khen nhiều nhất" d={best} text={(d) => `${d.avg_rating}★ · ${d.feedback_count} đánh giá`} />
        <DishCard kind="Đang giảm" d={down} text={(d) => `▼ ${Math.abs(Math.round(d.growth ?? -100))}% · còn ${d.qty} phần`} />
      </section>

      <section className="panel">
        <h2>Bảng xếp hạng món</h2>
        <p className="sub">{a.dishes.length} món được bán trong kỳ, xếp theo số phần.</p>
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
        <p className="footnote">
          Điểm yêu thích = 60% độ phổ biến (so với món bán nhiều nhất) + 40% số sao (chưa có đánh giá thì tính 3,5★). So kỳ trước: {dateVi(a.previous.from)} – {dateVi(a.previous.to)}.
        </p>
      </section>

      <DeepSection>
        <Fold id="dish-trend" icon="chart" tone="green" title="Món đang lên & đang giảm"
          desc="So số phần bán với kỳ trước"
          chips={[`${a.trending.length} món lên`, `${a.declining.length} món giảm`]}>
          <div className="grid2">
            <div>
              <h3 className="rep-h3">Món đang lên</h3>
              <p className="sub">Bán ≥ 3 phần và tăng ≥ 15% so với kỳ trước.</p>
              {!a.trending.length ? <Empty title="Chưa có món nào tăng rõ rệt" /> : (
                <BarList format={(n) => `${n} phần`} rows={a.trending.map((d) => ({
                  label: d.name, value: d.qty, note: d.growth === null ? 'Món mới nổi' : `Tăng ${Math.round(d.growth)}% (kỳ trước ${d.prev_qty})`,
                }))} />
              )}
            </div>
            <div>
              <h3 className="rep-h3">Món đang giảm</h3>
              <p className="sub">Giảm ≥ 15% so với kỳ trước.</p>
              {!a.declining.length ? <Empty title="Không có món nào giảm mạnh" /> : (
                <BarList format={(n) => `${n} phần`} rows={a.declining.map((d) => ({
                  label: d.name, value: d.qty, note: `Kỳ trước ${d.prev_qty} phần${d.growth !== null ? ` · giảm ${Math.abs(Math.round(d.growth))}%` : ''}`,
                }))} />
              )}
            </div>
          </div>
        </Fold>

        <Fold id="dish-matrix" icon="grid" tone="peach" title="Ma trận thực đơn"
          desc="Xếp món theo độ bán chạy và mức lãi để biết món nào nên đẩy, món nào nên sửa"
          chips={[costed.length >= 2 ? `${stars} ngôi sao` : 'Cần định lượng']}>
          {costed.length < 2 ? <Empty title="Cần ít nhất 2 món có định lượng" hint="Vào Thực đơn → “Thêm định lượng” để tính lãi từng món." /> : (
            <>
              <p className="sub">So với trung bình các món có định lượng: {numberVi(Math.round(avgQty * 10) / 10)} phần, lãi {Math.round(avgMargin)}%.</p>
              <div className="matrix">
                {QUADRANTS.map((qd) => {
                  const list = costed.filter((d) => quad(d) === qd.key);
                  return (
                    <div key={qd.key} className={qd.key}>
                      <h4>{qd.title}<span className="muted">{list.length}</span></h4>
                      <p>{qd.hint}</p>
                      <div className="chip-list">
                        {list.length ? list.map((d) => <span key={d.name} className="muted-chip">{d.name} · {d.qty} · {d.margin}%</span>) : <span className="hint">Không có món nào</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </Fold>

        <Fold id="dish-pairs" icon="gift" tone="pink" title="Món hay mua kèm"
          desc="Cặp món xuất hiện cùng đơn nhiều nhất — gợi ý làm combo"
          chips={[pairs[0] ? `${pairs[0].a} + ${pairs[0].b}` : 'Chưa có cặp nào']}>
          {!pairs.length ? <Empty title="Chưa có cặp món nào được mua cùng từ 2 đơn trở lên" /> : (
            <BarList format={(n) => `${n} đơn`} rows={pairs.map((x) => ({ label: `${x.a} + ${x.b}`, value: x.orders, note: `${pct(x.orders, a.current.orders)}% số đơn` }))} />
          )}
        </Fold>

        <Fold id="dish-concentration" icon="menu" tone="sky" title="Doanh thu tập trung vào món nào"
          desc="Bao nhiêu món làm ra phần lớn doanh thu, món nào gần như không bán"
          chips={[core ? `${core}/${byRev.length} món = 80% doanh thu` : null]}>
          {!byRev.length ? <Empty title="Chưa có doanh thu theo món" /> : (
            <>
              <MiniStats items={[
                { label: 'Món tạo 80% doanh thu', value: `${core}/${byRev.length}`, note: `${pct(core, byRev.length)}% số món` },
                { label: 'Top 3 món', value: `${pct(byRev.slice(0, 3).reduce((s, d) => s + d.revenue, 0), totalRev)}%`, note: 'tỷ trọng doanh thu món' },
                { label: 'Món dưới 2% doanh thu', value: String(tail.length), note: tail.length ? 'xem danh sách bên dưới' : 'Không có', tone: tail.length > byRev.length / 2 ? 'neg' : undefined },
              ]} />
              <BarList format={money} rows={byRev.slice(0, 10).map((d, i) => ({
                label: `${i + 1}. ${d.name}`, value: d.revenue, note: `${pct(d.revenue, totalRev)}% · cộng dồn ${pct(byRev.slice(0, i + 1).reduce((s, x) => s + x.revenue, 0), totalRev)}%`,
              }))} />
              {!!tail.length && (
                <div>
                  <h3 className="rep-h3">Món bán rất ít</h3>
                  <p className="sub">Dưới 2% doanh thu món — cân nhắc quảng bá hoặc bỏ bớt cho gọn thực đơn.</p>
                  <div className="chip-list">{tail.map((d) => <span key={d.name} className="muted-chip">{d.name} · {d.qty} phần</span>)}</div>
                </div>
              )}
            </>
          )}
        </Fold>
      </DeepSection>
    </>
  );
}

/* ================= Feedback ================= */
function FeedbackTab({ a }: { a: Analytics }) {
  const f = a.feedback;
  const total = f.distribution.reduce((s, n) => s + n, 0);
  const share = (n: number) => pct(n, total);
  const unhappy = f.recent.filter((x) => x.rating <= 2);
  const worst = f.by_dish.find((d) => d.count >= 2 && d.avg < 4);

  const insights: Insight[] = [];
  if (total) {
    insights.push({ tone: share(f.distribution[3] + f.distribution[4]) >= 80 ? 'good' : 'warn', text: <><b>{share(f.distribution[3] + f.distribution[4])}%</b> đánh giá hài lòng (4–5★).</> });
    if (a.current.orders) insights.push({ tone: 'info', text: <>Đã hỏi được feedback ở khoảng <b>{pct(total, a.current.orders)}%</b> số đơn.</> });
  }
  if (worst) insights.push({ tone: 'warn', text: <>Món điểm thấp nhất: <b>{worst.name}</b> ({worst.avg}★ / {worst.count} lượt).</> });

  return (
    <>
      <Insights items={insights} />
      <section className="stats four">
        <Kpi label="Điểm trung bình" value={a.current.avg_rating !== null ? `${a.current.avg_rating}★` : '—'}
          note={a.previous.avg_rating !== null ? `Kỳ trước ${a.previous.avg_rating}★` : ''} />
        <Kpi label="Số feedback" value={String(total)} note={a.current.orders ? `≈ ${pct(total, a.current.orders)}% số đơn` : ''}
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
      </main>

      <DeepSection>
        <Fold id="fb-dist" icon="star" tone="peach" title="Phân bố số sao" desc="Khách chấm bao nhiêu sao trong kỳ" chips={[`${total} đánh giá`]}>
          <BarList format={(n) => `${n} (${share(n)}%)`} rows={[5, 4, 3, 2, 1].map((s) => ({ label: `${s}★`, value: f.distribution[s - 1] }))} />
        </Fold>
        <Fold id="fb-unhappy" icon="chat" tone="pink" title="Feedback chưa hài lòng" desc="Các đánh giá 1–2★ gần đây, nên đọc kỹ và liên hệ lại khách"
          chips={[unhappy.length ? `${unhappy.length} đánh giá` : 'Không có']}>
          <div className="fb-history">
            {!unhappy.length ? <Empty title="Không có đánh giá 1–2★ gần đây" /> : unhappy.map((x) => <FeedbackItem key={x.id} f={x} />)}
          </div>
        </Fold>
      </DeepSection>
    </>
  );
}

/* ================= Định lượng ================= */
function Portions({ a }: { a: Analytics }) {
  const withRecipe = a.dishes.filter((d) => d.has_recipe);
  const without = a.dishes.filter((d) => !d.has_recipe);
  const coverage = pct(withRecipe.reduce((s, d) => s + d.qty, 0), a.current.items_sold);
  const usedCost = a.usage.reduce((s, u) => s + u.used_cost, 0);
  const lowMargin = withRecipe.filter((d) => (d.margin ?? 100) < 55);
  const overused = a.usage.filter((u) => u.used > u.imported);

  const insights: Insight[] = [];
  if (a.dishes.length) insights.push({ tone: coverage >= 80 ? 'good' : 'warn', text: <><b>{coverage}%</b> số phần bán ra đã có định lượng{coverage < 80 ? ' — bổ sung để giá vốn chính xác hơn' : ''}.</> });
  if (lowMargin.length) insights.push({ tone: 'bad', text: <><b>{lowMargin.length} món</b> có lãi dưới 55%: {lowMargin.slice(0, 3).map((d) => d.name).join(', ')}{lowMargin.length > 3 ? '…' : ''}.</> });
  if (a.usage[0] && usedCost) insights.push({ tone: 'info', text: <>Nguyên liệu tốn nhất: <b>{a.usage[0].name}</b> ({pct(a.usage[0].used_cost, usedCost)}% chi phí dùng).</> });

  return (
    <>
      <Insights items={insights} />
      <section className="stats four">
        <Kpi label="Giá vốn theo định lượng" value={money(a.current.cogs)} note="Số phần bán × định lượng" />
        <Kpi label="Tiền nhập kho" value={money(a.current.import_cost)} note="Thực chi trong kỳ" />
        <Kpi label="Chênh lệch nhập − dùng" value={money(a.current.import_cost - usedCost)}
          note="Dương: nhập dư / tồn kho / hao hụt" tone={a.current.import_cost - usedCost > 0 ? undefined : 'pos'} />
        <Kpi label="Món đã có định lượng" value={`${coverage}%`} note={`theo số phần bán (${withRecipe.length}/${a.dishes.length} món)`} />
      </section>

      <main className={without.length ? 'layout report' : undefined}>
        <section className="panel">
          <div className="section-title"><h2>Giá vốn & lãi mỗi phần</h2><Link className="btn ghost small no-print" href="/menu">Sửa định lượng</Link></div>
          <p className="sub">Giá vốn nên ≤ 35% giá bán (lãi ≥ 55%, thấp hơn sẽ tô đỏ).</p>
          {!withRecipe.length ? <Empty title="Chưa có món nào có định lượng" hint="Vào Thực đơn → nút “Thêm định lượng” ở mỗi món để nhập nguyên liệu cho 1 phần." /> : (
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>Món</th><th className="num">Giá bán</th><th className="num">Giá vốn</th><th className="num">Lãi</th></tr></thead>
                <tbody>{withRecipe.map((d) => (
                  <tr key={d.name}>
                    <td style={{ whiteSpace: 'normal' }}>{d.name}</td>
                    <td className="num muted">{money(d.price)}</td>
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
      </main>

      <DeepSection>
        <Fold id="por-usage" icon="box" tone="sky" title="Tiêu hao nguyên liệu dự kiến"
          desc="Lượng dùng = số phần đã bán × định lượng, so với lượng nhập trong kỳ"
          chips={[a.usage.length ? `${a.usage.length} nguyên liệu · ${short(usedCost)}` : 'Chưa có định lượng', overused.length ? `${overused.length} dùng quá lượng nhập` : null]}>
          {!a.usage.length ? <Empty title="Chưa có định lượng" hint="Vào Thực đơn → nút “Thêm định lượng” ở mỗi món để nhập nguyên liệu cho 1 phần." /> : (
            <>
              <div>
                <h3 className="rep-h3">Nguyên liệu tốn tiền nhất</h3>
                <p className="sub">Tỷ trọng trong chi phí dùng — ưu tiên mặc cả giá hoặc tìm nguồn rẻ hơn cho các món đầu danh sách.</p>
                <BarList format={money} rows={a.usage.slice(0, 6).map((u) => ({ label: u.name, value: u.used_cost, note: `${pct(u.used_cost, usedCost)}% · ${numberVi(u.used)} ${u.unit}` }))} />
              </div>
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
            </>
          )}
        </Fold>
      </DeepSection>
    </>
  );
}
