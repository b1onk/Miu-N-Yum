'use client';

import { useState } from 'react';
import type { Advice, AdvicePeriod, AdviceReport } from '@/lib/types';
import { Delta, pctChange } from '@/components/charts';
import { Cat } from '@/components/cats';
import { Empty, dateVi, money, useApi } from '@/components/ui';
import { ForecastView } from '@/components/forecast-view';
import { AiChat } from '@/components/ai-chat';

const LEVEL: Record<Advice['level'], { label: string; icon: string }> = {
  bad: { label: 'Cần xử lý', icon: '!' },
  warn: { label: 'Lưu ý', icon: '△' },
  good: { label: 'Tốt', icon: '✓' },
  info: { label: 'Gợi ý', icon: 'i' },
};

function scoreText(s: number) {
  if (s >= 80) return 'Rất tốt';
  if (s >= 65) return 'Tốt';
  if (s >= 50) return 'Trung bình';
  if (s >= 35) return 'Cần cải thiện';
  return 'Đáng lo';
}

const TABS = [
  { key: 'advice', label: 'Lời khuyên' },
  { key: 'forecast', label: 'Dự báo' },
  { key: 'ai', label: 'Trợ lý AI' },
] as const;

export default function AdvisorPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('advice');
  return (
    <>
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} className={tab === t.key ? 'on' : ''} onClick={() => setTab(t.key)}>{t.label}</button>
        ))}
      </div>
      <div key={tab} className="tab-in">
      {tab === 'advice' && <AdviceTab />}
      {tab === 'forecast' && <ForecastView />}
      {tab === 'ai' && <AiChat />}
      </div>
    </>
  );
}

function AdviceTab() {
  const { data, error, loading, reload } = useApi<AdviceReport>('/api/reports/advice');
  const [key, setKey] = useState<AdvicePeriod['key']>('month');
  const period = data?.periods.find((p) => p.key === key);

  return (
    <>
      <section className="panel" style={{ marginBottom: 14 }}>
        <div className="table-head with-cat" style={{ marginBottom: 0 }}>
          <Cat coat="moi" pose="sit" size={84} />
          <div>
            <h2>Cố vấn kinh doanh</h2>
            <p className="sub" style={{ margin: '4px 0 0' }}>
              Phân tích doanh thu tuần, tháng, quý hiện tại so với cùng kỳ trước — kèm giá vốn theo định lượng, món trend và feedback của khách.
            </p>
          </div>
          <button className="btn ghost" onClick={reload} disabled={loading}>{loading ? 'Đang phân tích…' : 'Phân tích lại'}</button>
        </div>
      </section>

      {error && <div className="error-box">{error}</div>}
      {!data ? <Empty title="Đang phân tích số liệu…" /> : (
        <div style={{ opacity: loading ? 0.6 : 1 }}>
          <section className="period-cards">
            {data.periods.map((p) => (
              <button key={p.key} className={'period-card' + (p.key === key ? ' on' : '')} onClick={() => setKey(p.key)}>
                <div className="period-head"><span>{p.label}</span><span className={'score s' + Math.floor(p.score / 20)}>{p.score}</span></div>
                <div className="period-rev">{money(p.current.revenue)}</div>
                <div className="period-meta"><Delta value={p.growth} /> so với cùng kỳ · {scoreText(p.score)}</div>
                <div className="progress"><span style={{ width: `${Math.min(100, (p.days_elapsed / p.days_total) * 100)}%` }} /></div>
                <div className="period-meta">Ngày {p.days_elapsed}/{p.days_total} · dự kiến {money(p.projected_revenue)}</div>
              </button>
            ))}
          </section>

          {!!data.top_actions.length && (
            <section className="panel" style={{ marginBottom: 14 }}>
              <h2>Việc nên làm ngay</h2>
              <p className="sub">Những điểm quan trọng nhất gộp từ cả tuần, tháng và quý.</p>
              <ol className="actions">
                {data.top_actions.map((a, i) => (
                  <li key={i} className={a.level}><b>{a.title}</b><span>{a.action}</span></li>
                ))}
              </ol>
            </section>
          )}

          {period && (
            <main className="layout report">
              <section className="panel">
                <h2>Lời khuyên · {period.label}</h2>
                <p className="sub">{dateVi(period.current.from)} – {dateVi(period.current.to)}, so với {dateVi(period.previous.from)} – {dateVi(period.previous.to)}.</p>
                <div className="advice-list">
                  {period.advice.map((a, i) => (
                    <article key={i} className={'advice ' + a.level}>
                      <div className="advice-icon" aria-hidden="true">{LEVEL[a.level].icon}</div>
                      <div>
                        <div className="advice-top"><span className="advice-tag">{LEVEL[a.level].label} · {a.topic}</span></div>
                        <div className="advice-title">{a.title}</div>
                        {a.detail && <div className="advice-detail">{a.detail}</div>}
                        <div className="advice-action"><b>Nên làm:</b> {a.action}</div>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
              <section className="panel">
                <h2>Số liệu {period.label.toLowerCase()}</h2>
                <p className="sub">Cùng số ngày, kỳ trước.</p>
                <div className="table-wrap">
                  <table className="data">
                    <thead><tr><th>Chỉ tiêu</th><th className="num">Kỳ này</th><th className="num">Kỳ trước</th><th className="num">±</th></tr></thead>
                    <tbody>
                      {([
                        ['Doanh thu', period.current.revenue, period.previous.revenue, true],
                        ['Số đơn', period.current.orders, period.previous.orders, false],
                        ['TB / đơn', period.current.avg_order, period.previous.avg_order, true],
                        ['Nhập kho', period.current.import_cost, period.previous.import_cost, true, true],
                        ['Giá vốn', period.current.cogs, period.previous.cogs, true, true],
                        ['Lãi gộp', period.current.gross_profit, period.previous.gross_profit, true],
                        ['Khách', period.current.customers, period.previous.customers, false],
                      ] as [string, number, number, boolean, boolean?][]).map(([l, c, p, m, inv]) => (
                        <tr key={l}>
                          <td>{l}</td>
                          <td className="num">{m ? money(c) : c}</td>
                          <td className="num muted">{m ? money(p) : p}</td>
                          <td className="num"><Delta value={pctChange(c, p)} invert={inv} /></td>
                        </tr>
                      ))}
                      <tr><td>Đánh giá TB</td><td className="num">{period.current.avg_rating ?? '—'}★</td><td className="num muted">{period.previous.avg_rating ?? '—'}★</td><td /></tr>
                    </tbody>
                  </table>
                </div>
                <p className="footnote">Điểm sức khoẻ (0–100) tính từ tăng trưởng doanh thu, tỷ lệ chi phí nguyên liệu, điểm feedback và tỷ lệ khách quay lại. Lời khuyên được tạo tự động từ số liệu của quán, hãy kết hợp với hiểu biết thực tế của bạn.</p>
              </section>
            </main>
          )}
        </div>
      )}
    </>
  );
}
