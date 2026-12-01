'use client';

import type { Forecast } from '@/lib/types';
import { ColumnChart } from './charts';
import { Fold } from './report-kit';
import { Empty, dateVi, money, numberVi, useApi } from './ui';

const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const wd = (iso: string) => WD[new Date(iso + 'T00:00:00Z').getUTCDay()];

export function ForecastView() {
  const { data: f, error, loading } = useApi<Forecast>('/api/reports/forecast');
  if (error) return <div className="error-box">{error}</div>;
  if (!f) return <Empty title="Đang chạy mô hình dự báo…" />;
  if (!f.ready) {
    return (
      <section className="panel">
        <h2>Chưa đủ dữ liệu để dự báo</h2>
        <p className="sub" style={{ marginBottom: 0 }}>{f.reason} Cứ ghi đơn đều đặn, khi đủ dữ liệu tab này sẽ tự hiện dự báo.</p>
      </section>
    );
  }
  const chart = [
    ...f.history.map((h) => ({ label: h.date.slice(8), tip: `${wd(h.date)} ${dateVi(h.date)} · thực tế · ${h.orders} đơn`, values: [h.revenue, 0] })),
    ...f.daily.map((d) => ({ label: d.date.slice(8), tip: `${wd(d.date)} ${dateVi(d.date)} · dự báo ${money(d.low)} – ${money(d.high)}`, values: [0, d.revenue] })),
  ];
  const acc = f.accuracy;

  return (
    <div style={{ opacity: loading ? 0.6 : 1 }}>
      <section className="stats four">
        {f.next7 && <div className="stat"><div><div className="stat-label">7 ngày tới</div><div className="stat-note">{money(f.next7.low)} – {money(f.next7.high)}</div></div><div className="stat-value">{money(f.next7.revenue)}</div></div>}
        {f.month && <div className="stat"><div><div className="stat-label">Dự báo cả tháng</div><div className="stat-note">Đã thu {money(f.month.actual)} · còn {f.month.days_left} ngày</div></div><div className="stat-value">{money(f.month.total)}</div></div>}
        {f.quarter && <div className="stat"><div><div className="stat-label">Dự báo cả quý</div><div className="stat-note">{money(f.quarter.low)} – {money(f.quarter.high)}</div></div><div className="stat-value">{money(f.quarter.total)}</div></div>}
        {f.next30 && <div className="stat"><div><div className="stat-label">30 ngày tới</div><div className="stat-note">~{f.next30.orders} đơn</div></div><div className="stat-value">{money(f.next30.revenue)}</div></div>}
      </section>

      <main className="layout report">
        <div className="stack">
          <section className="panel">
            <div className="section-title"><h2>Doanh thu: 28 ngày qua và 14 ngày tới</h2></div>
            <ColumnChart series={['Thực tế', 'Dự báo']} format={money} labelEvery={3} data={chart} />
            <Fold inline title="Dự báo từng ngày & độ chính xác" hint={acc ? `sai số ${acc.model_error}%` : undefined}>
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>Ngày</th><th className="num">Dự báo</th><th className="num">Khoảng 80%</th><th className="num">Số đơn</th></tr></thead>
                  <tbody>{f.daily.map((d, i) => (
                    <tr key={d.date}>
                      <td>{wd(d.date)} {dateVi(d.date)}{i === 0 && <span className="muted-chip">hôm nay · đã thu {money(f.today_actual.revenue)}</span>}</td>
                      <td className="num"><b>{money(d.revenue)}</b></td>
                      <td className="num muted">{money(d.low)} – {money(d.high)}</td>
                      <td className="num">{numberVi(d.orders)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
              <p className="footnote">
                {f.method}. Khoảng 80%: 8/10 ngày thực tế dự kiến rơi vào khoảng này.
                {acc && <> Kiểm tra lại {acc.days} ngày gần nhất: dự báo {money(acc.predicted_total)}, thực tế {money(acc.actual_total)} — sai số mô hình <b>{acc.model_error}%</b>{acc.naive_error !== null && <> (cách đơn giản “bằng cùng thứ tuần trước”: {acc.naive_error}%)</>}.</>}
              </p>
            </Fold>
          </section>

          <section className="panel">
            <h2>Nguyên liệu cần cho 7 ngày tới</h2>
            <p className="sub">Theo dự báo lượng bán × định lượng. Tồn ước tính = nhập 30 ngày − dùng 30 ngày (theo định lượng), nên kiểm kho thực tế trước khi đặt.</p>
            {!f.ingredients.length ? <Empty title="Chưa có định lượng món" hint="Nhập định lượng ở trang Thực đơn để có gợi ý nhập hàng." /> : (
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>Nguyên liệu</th><th className="num">Cần 7 ngày</th><th className="num">Tồn ước tính</th><th className="num">Nên nhập</th><th className="num">Chi phí</th></tr></thead>
                  <tbody>{f.ingredients.map((i) => (
                    <tr key={i.ingredient_id}>
                      <td>{i.name}</td>
                      <td className="num">{numberVi(i.need7)} {i.unit}</td>
                      <td className="num muted">{numberVi(i.est_stock)} {i.unit}</td>
                      <td className="num">{i.suggest_buy > 0 ? <b>{numberVi(i.suggest_buy)} {i.unit}</b> : <span className="muted">Đủ</span>}</td>
                      <td className="num">{i.est_cost ? money(i.est_cost) : '—'}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        <section className="panel">
          <h2>Món dự kiến bán 7 ngày tới</h2>
          <p className="sub">Trung bình 4 tuần gần nhất, tuần gần nhất nặng nhất (40/30/20/10%).</p>
          {!f.dishes.length ? <Empty title="Chưa có dữ liệu món" /> : (
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>Món</th><th className="num">7 ngày qua</th><th className="num">Dự báo</th></tr></thead>
                <tbody>{f.dishes.map((d) => (
                  <tr key={d.name}>
                    <td style={{ whiteSpace: 'normal' }}>{d.name} {d.direction === 'up' ? <span className="delta up">▲</span> : d.direction === 'down' ? <span className="delta down">▼</span> : null}</td>
                    <td className="num muted">{d.last7}</td>
                    <td className="num"><b>{numberVi(d.next7)}</b></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
