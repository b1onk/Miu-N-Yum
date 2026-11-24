'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { AiAnswer } from '@/lib/types';
import { Cat } from './cats';
import { Icon } from './icons';
import { Empty, HttpError, api, useApi } from './ui';

interface Msg { role: 'user' | 'assistant'; content: string; meta?: AiAnswer; error?: boolean; limited?: boolean }
interface AiStatus { configured: boolean; model: string; provider: string }

const SUGGEST = [
  'Món nào đang là trend tháng này?',
  'Doanh thu tháng này so với tháng trước thế nào?',
  'Dự báo doanh thu cuối tháng là bao nhiêu?',
  'Khách đang phàn nàn gì nhiều nhất?',
  'Tuần tới nên nhập thêm nguyên liệu gì?',
  'Món nào lãi thấp cần chỉnh giá?',
];

/* ---------- Trạng thái hội thoại dùng chung ----------
 * Đặt ở layout nhóm (app) nên lịch sử còn nguyên khi đóng/mở bong bóng, chuyển trang,
 * và dùng chung giữa bong bóng nổi với tab "Trợ lý AI" ở trang Cố vấn. */
interface ChatCtx {
  msgs: Msg[];
  busy: boolean;
  send: (q: string) => void;
  clear: () => void;
  /** Số khung chat đầy đủ đang hiện trên trang (tab AI ở Cố vấn) — khi > 0 thì ẩn bong bóng. */
  inline: number;
  setInline: (fn: (n: number) => number) => void;
}
const Ctx = createContext<ChatCtx | null>(null);

function useChat(): ChatCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useChat must be used inside <AiChatProvider>');
  return c;
}

export function AiChatProvider({ children }: { children: ReactNode }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [busy, setBusy] = useState(false);
  const [inline, setInline] = useState(0);
  const busyRef = useRef(false);
  const msgsRef = useRef<Msg[]>([]);
  msgsRef.current = msgs;

  const send = useCallback(async (q: string) => {
    const question = q.trim();
    if (!question || busyRef.current) return;
    const history = msgsRef.current.filter((m) => !m.error && !m.meta?.out_of_scope).map((m) => ({ role: m.role, content: m.content }));
    setMsgs((m) => [...m, { role: 'user', content: question }]);
    busyRef.current = true;
    setBusy(true);
    try {
      const r = await api<AiAnswer>('/api/ai/ask', { method: 'POST', json: { question, history } });
      setMsgs((m) => [...m, { role: 'assistant', content: r.answer, meta: r }]);
    } catch (e) {
      const limited = e instanceof HttpError && e.status === 429;
      setMsgs((m) => [...m, { role: 'assistant', content: (e as Error).message, error: true, limited }]);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);
  const clear = useCallback(() => { if (!busyRef.current) setMsgs([]); }, []);

  return (
    <Ctx.Provider value={{ msgs, busy, send, clear, inline, setInline }}>
      {children}
      <ChatBubble />
    </Ctx.Provider>
  );
}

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

/** Danh sách tin nhắn + ô nhập. Dùng cho cả khung đầy đủ và bong bóng nổi. */
function Conversation({ status, inputRef, compact }: { status: AiStatus; inputRef?: RefObject<HTMLInputElement | null>; compact?: boolean }) {
  const { msgs, busy, send } = useChat();
  const [input, setInput] = useState('');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [msgs, busy]);

  const submit = (q: string) => {
    if (!q.trim() || busy) return;
    send(q);
    setInput('');
  };

  return (
    <>
      <div className={'chat' + (compact ? ' compact' : '')} aria-live="polite">
        {!msgs.length && (
          <div className="chat-empty">
            <Cat pose="wave" coat="den" size={84} /><div className="hint">Meo! Mình trả lời từ số liệu của quán. Thử hỏi:</div>
            <div className="chip-list">
              {(compact ? SUGGEST.slice(0, 4) : SUGGEST).map((s) => (
                <button key={s} type="button" className="suggest" disabled={!status.configured} onClick={() => submit(s)}>{s}</button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={'msg ' + m.role + (m.error ? (m.limited ? ' limited' : ' error') : '')}>
            <div className="bubble">
              {m.role === 'assistant' ? <Rich text={m.content} /> : m.content}
              {m.limited && <div className="ai-usage">Đợi một lát rồi hỏi lại nhé.</div>}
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
        {busy && <div className="msg assistant"><Cat pose="head" coat="den" size={34} className="msg-cat" /><div className="bubble typing"><span className="paws" aria-hidden="true"><i /><i /><i /></span>Đang tra dữ liệu và soạn câu trả lời…</div></div>}
        <div ref={end} />
      </div>

      <form className="chat-input" onSubmit={(e) => { e.preventDefault(); submit(input); }}>
        <input ref={inputRef} className="input" placeholder={compact ? 'Hỏi về doanh thu, món, kho…' : 'Hỏi về doanh thu, món, feedback, nhập kho, dự báo…'}
          maxLength={500} aria-label="Câu hỏi cho trợ lý AI" enterKeyHint="send"
          value={input} onChange={(e) => setInput(e.target.value)} disabled={!status.configured} />
        <button className="btn primary" type="submit" disabled={busy || !input.trim() || !status.configured}>Gửi</button>
      </form>
    </>
  );
}

function NotConfigured() {
  return (
    <div className="error-box" style={{ background: 'var(--amber-soft)', color: 'var(--amber)', borderColor: 'var(--amber-line)' }}>
      Chưa bật AI. Tạo API key miễn phí tại console.groq.com (không cần thẻ) rồi thêm <b>AI_API_KEY=…</b> vào file .env (hoặc biến môi trường trên Netlify) và khởi động lại app.
    </div>
  );
}

/** Khung chat đầy đủ (tab "Trợ lý AI" ở trang Cố vấn). */
export function AiChat() {
  const status = useApi<AiStatus>('/api/ai/status');
  const { setInline } = useChat();
  useEffect(() => {
    setInline((n) => n + 1);
    return () => setInline((n) => n - 1);
  }, [setInline]);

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
      {!status.data.configured && <NotConfigured />}
      <Conversation status={status.data} />
      <p className="footnote">AI có thể sai. Câu trả lời chỉ dựa trên dữ liệu đã tổng hợp (cập nhật mỗi 5 phút); số liệu chính thức xem ở trang Báo cáo. Tên, SĐT, địa chỉ khách không được gửi cho AI.</p>
    </section>
  );
}

/* ---------- Bong bóng chat nổi ---------- */
const MOBILE = '(max-width: 639px)';

function ChatBubble() {
  const { msgs, busy, clear, inline } = useChat();
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(0); // số tin đã xem, để hiện chấm báo có trả lời mới
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const hidden = inline > 0;

  // Mở lần đầu mới tải trạng thái AI (không gọi API trên mọi trang khi chưa cần)
  const [wanted, setWanted] = useState(false);
  const status = useApi<AiStatus>(wanted ? '/api/ai/status' : null);

  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) requestAnimationFrame(() => btn.current?.focus());
  }, []);

  useEffect(() => { if (open) setSeen(msgs.length); }, [open, msgs.length]);
  // Trang có khung chat đầy đủ thì thu bong bóng lại
  useEffect(() => { if (hidden) setOpen(false); }, [hidden]);

  // Focus ô nhập khi mở (sau khi trạng thái AI tải xong)
  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => {
      if (input.current && !input.current.disabled) input.current.focus({ preventScroll: true });
      else panel.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, [open, status.data]);

  // Esc để đóng (nhường cho hộp thoại xác nhận nếu đang mở)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.modal-back')) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  // Điện thoại: khung chat chiếm đúng phần nhìn thấy (trừ bàn phím ảo) và khoá cuộn trang phía sau
  useEffect(() => {
    if (!open || !matchMedia(MOBILE).matches) return;
    const vv = window.visualViewport;
    const el = panel.current;
    const fit = () => {
      if (!el || !vv) return;
      el.style.setProperty('--vv-h', `${vv.height}px`);
      el.style.setProperty('--vv-top', `${vv.offsetTop}px`);
    };
    fit();
    vv?.addEventListener('resize', fit);
    vv?.addEventListener('scroll', fit);
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    return () => {
      vv?.removeEventListener('resize', fit);
      vv?.removeEventListener('scroll', fit);
      document.documentElement.style.overflow = prev;
    };
  }, [open]);

  if (hidden) return null;
  const unread = !open && msgs.length > seen;
  const label = open ? 'Đóng trợ lý AI' : 'Mở trợ lý AI';

  return (
    <>
      {open && (
        <div ref={panel} id="ai-float" className="ai-float" role="dialog" aria-modal="false" aria-labelledby="ai-float-title" tabIndex={-1}>
          <div className="ai-float-head">
            <div>
              <h2 id="ai-float-title">Trợ lý AI</h2>
              <div className="ai-float-sub">Trả lời từ dữ liệu của quán</div>
            </div>
            <div className="ai-float-actions">
              {!!msgs.length && (
                <button type="button" className="btn ghost small" onClick={() => { clear(); input.current?.focus(); }} disabled={busy}>Hội thoại mới</button>
              )}
              <button type="button" className="icon-btn" onClick={() => close()} aria-label="Đóng trợ lý AI" title="Đóng (Esc)"><Icon name="x" /></button>
            </div>
          </div>
          <div className="ai-float-body">
            {!status.data ? <Empty title={status.error || 'Đang tải…'} /> : (
              <>
                {!status.data.configured && <NotConfigured />}
                <Conversation status={status.data} inputRef={input} compact />
              </>
            )}
          </div>
        </div>
      )}
      <button ref={btn} type="button" className={'ai-fab' + (open ? ' open' : '')} aria-label={label} title={label}
        aria-expanded={open} aria-controls="ai-float" aria-haspopup="dialog"
        onClick={() => { if (open) close(false); else { setWanted(true); setOpen(true); } }}>
        {open ? <Icon name="x" size={24} /> : <Cat pose="head" coat="den" size={40} sticker={false} />}
        {busy && !open && <span className="ai-fab-dot busy" aria-hidden="true" />}
        {unread && !busy && <span className="ai-fab-dot" aria-hidden="true" />}
      </button>
    </>
  );
}
