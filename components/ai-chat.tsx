'use client';

import { useEffect, useRef, useState } from 'react';
import type { AiAnswer } from '@/lib/types';
import { Empty, api, useApi } from './ui';

interface Msg { role: 'user' | 'assistant'; content: string; meta?: AiAnswer; error?: boolean }

const SUGGEST = [
  'Món nào đang là trend tháng này?',
  'Doanh thu tháng này so với tháng trước thế nào?',
  'Dự báo doanh thu cuối tháng là bao nhiêu?',
  'Khách đang phàn nàn gì nhiều nhất?',
  'Tuần tới nên nhập thêm nguyên liệu gì?',
  'Món nào lãi thấp cần chỉnh giá?',
];

/** Hiện câu trả lời: giữ xuống dòng, in đậm **…**, tô nguồn [n]. */
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split('\n').map((line, i) => (
        <p key={i}>
          {line.split(/(\*\*[^*]+\*\*|\[\d+\])/g).map((part, j) =>
            /^\*\*[^*]+\*\*$/.test(part) ? <b key={j}>{part.slice(2, -2)}</b>
              : /^\[\d+\]$/.test(part) ? <sup key={j} className="cite">{part}</sup>
                : part)}
        </p>
      ))}
    </>
  );
}

export function AiChat() {
  const status = useApi<{ configured: boolean; model: string; provider: string }>('/api/ai/status');
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [msgs, busy]);

  const send = async (q: string) => {
    const question = q.trim();
    if (!question || busy) return;
    const history = msgs.filter((m) => !m.error && !m.meta?.out_of_scope).map((m) => ({ role: m.role, content: m.content }));
    setMsgs((m) => [...m, { role: 'user', content: question }]);
    setInput('');
    setBusy(true);
    try {
      const r = await api<AiAnswer>('/api/ai/ask', { method: 'POST', json: { question, history } });
      setMsgs((m) => [...m, { role: 'assistant', content: r.answer, meta: r }]);
    } catch (e) {
      setMsgs((m) => [...m, { role: 'assistant', content: (e as Error).message, error: true }]);
    } finally {
      setBusy(false);
    }
  };

  if (!status.data) return <Empty title="Đang tải…" />;
  return (
    <section className="panel ai">
      <div className="section-title">
        <div>
          <h2>Trợ lý AI</h2>
          <p className="sub" style={{ margin: '4px 0 0' }}>Chỉ trả lời dựa trên dữ liệu của quán trong app, có ghi nguồn và tự kiểm tra số liệu.</p>
        </div>
        {status.data.configured && <span className="muted-chip">{status.data.model}</span>}
      </div>

      {!status.data.configured && (
        <div className="error-box" style={{ background: 'var(--amber-soft)', color: 'var(--amber)', borderColor: 'var(--amber-line)' }}>
          Chưa bật AI. Tạo API key miễn phí tại console.groq.com (không cần thẻ) rồi thêm <b>AI_API_KEY=…</b> vào file .env (hoặc biến môi trường trên Netlify) và khởi động lại app.
        </div>
      )}

      <div className="chat">
        {!msgs.length && (
          <div className="chat-empty">
            <div className="hint">Thử hỏi:</div>
            <div className="chip-list">
              {SUGGEST.map((s) => <button key={s} type="button" className="suggest" disabled={!status.data!.configured} onClick={() => send(s)}>{s}</button>)}
            </div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={'msg ' + m.role + (m.error ? ' error' : '')}>
            <div className="bubble">
              {m.role === 'assistant' ? <Rich text={m.content} /> : m.content}
              {m.meta && !m.meta.out_of_scope && (
                <>
                  {!!m.meta.sources.length && (
                    <div className="sources">
                      <span>Nguồn:</span>
                      {m.meta.sources.map((s) => <span key={s.n} className="source" title={s.id}>[{s.n}] {s.title}</span>)}
                    </div>
                  )}
                  {m.meta.warnings.map((w, j) => <div key={j} className="ai-warn">⚠ {w}</div>)}
                  {m.meta.grounded && !m.meta.warnings.length && <div className="ai-ok">✓ Số liệu đã đối chiếu với dữ liệu của quán</div>}
                  <div className="ai-usage">
                    {m.meta.direct ? 'Trả lời từ hướng dẫn · không tốn lượt AI'
                      : m.meta.cached ? 'Dùng lại câu trả lời vừa có · không tốn lượt AI'
                        : m.meta.usage?.total ? `${m.meta.usage.total.toLocaleString('vi-VN')} token · ${m.meta.model}` : ''}
                  </div>
                </>
              )}
            </div>
          </div>
        ))}
        {busy && <div className="msg assistant"><div className="bubble typing">Đang tra dữ liệu và soạn câu trả lời…</div></div>}
        <div ref={end} />
      </div>

      <form className="chat-input" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        <input className="input" placeholder="Hỏi về doanh thu, món, feedback, nhập kho, dự báo…" maxLength={500}
          value={input} onChange={(e) => setInput(e.target.value)} disabled={!status.data.configured} />
        <button className="btn primary" type="submit" disabled={busy || !input.trim() || !status.data.configured}>Gửi</button>
      </form>
      <p className="footnote">AI có thể sai. Câu trả lời chỉ dựa trên dữ liệu đã tổng hợp (cập nhật mỗi 5 phút); số liệu chính thức xem ở trang Báo cáo. Tên, SĐT, địa chỉ khách không được gửi cho AI.</p>
    </section>
  );
}
