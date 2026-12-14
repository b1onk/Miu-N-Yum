'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { AiAnswer } from '@/lib/types';
import { Cat } from './cats';
import { Icon } from './icons';
import { Empty, HttpError, api, useApi, useMe } from './ui';

interface Msg { role: 'user' | 'assistant'; content: string; meta?: AiAnswer; error?: boolean; limited?: boolean }
/** guest: chỉ có ở tài khoản trải nghiệm — hạn mức token AI (left = 0 → hết lượt). */
interface GuestQuota { limit: number; used: number; left: number; max_question?: number; message?: string }
interface AiStatus { configured: boolean; model?: string; provider?: string; guest?: GuestQuota }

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
 * và dùng chung giữa bong bóng nổi với tab "Trợ lý AI" ở trang Cố vấn.
 * Lưu trên trình duyệt này, riêng từng tài khoản; tròn 7 ngày kể từ tin đầu tiên thì xoá cả cuộc trò chuyện. */
const KEEP_MS = 7 * 24 * 3600_000;
const MAX_MSGS = 200;
const PREFIX = 'miu_ai_chat:';
interface Chat { user: string; startedAt: number; msgs: Msg[]; restored: number }
const blank = (user: string): Chat => ({ user, startedAt: 0, msgs: [], restored: 0 });
const expired = (c: { startedAt: number }) => c.startedAt > 0 && Date.now() - c.startedAt >= KEEP_MS;

function loadChat(user: string): Chat {
  try {
    const raw = localStorage.getItem(PREFIX + user);
    const d = raw ? JSON.parse(raw) : null;
    const msgs = (Array.isArray(d?.msgs) ? d.msgs : []).filter((m: Msg | null) =>
      m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string'
      && (!m.meta || (Array.isArray(m.meta.sources) && Array.isArray(m.meta.warnings)))) as Msg[];
    if (msgs.length && Number(d.startedAt) > 0 && !expired(d)) return { user, startedAt: Number(d.startedAt), msgs, restored: msgs.length };
  } catch {}
  return blank(user);
}

function saveChat(c: Chat) {
  try {
    if (!c.msgs.length) localStorage.removeItem(PREFIX + c.user);
    else localStorage.setItem(PREFIX + c.user, JSON.stringify({ startedAt: c.startedAt, msgs: c.msgs }));
  } catch {}
}

/** Xoá cuộc trò chuyện quá hạn của mọi tài khoản từng dùng trình duyệt này. */
function purgeExpired() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) {
      let drop = true;
      try { drop = expired(JSON.parse(localStorage.getItem(k) || '{}')); } catch {}
      if (drop) localStorage.removeItem(k);
    }
  } catch {}
}
interface ChatCtx {
  msgs: Msg[];
  /** Số tin khôi phục từ lần trước (không tính là tin mới). */
  restored: number;
  busy: boolean;
  send: (q: string) => void;
  clear: () => void;
  /** Số khung chat đầy đủ đang hiện trên trang (tab AI ở Cố vấn) — khi > 0 thì ẩn bong bóng. */
  inline: number;
  setInline: (fn: (n: number) => number) => void;
  /** Hạn mức mới nhất sau mỗi câu hỏi của khách trải nghiệm (ghi đè số lúc tải /api/ai/status). */
  quota: GuestQuota | null;
}
const Ctx = createContext<ChatCtx | null>(null);

function useChat(): ChatCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useChat must be used inside <AiChatProvider>');
  return c;
}

export function AiChatProvider({ children }: { children: ReactNode }) {
  const user = useMe()?.username ?? '';
  const [chat, setChat] = useState<Chat>(() => blank(''));
  const [busy, setBusy] = useState(false);
  const [inline, setInline] = useState(0);
  const [quota, setQuota] = useState<GuestQuota | null>(null);
  const busyRef = useRef(false);
  const chatRef = useRef(chat);
  chatRef.current = chat;

  // Biết tài khoản thì khôi phục hội thoại; tin đã gửi trong lúc chờ được nối vào sau
  useEffect(() => {
    if (!user) return;
    purgeExpired();
    setChat((c) => {
      if (c.user === user) return c;
      const saved = loadChat(user);
      return c.user || !c.msgs.length ? saved
        : { ...saved, startedAt: saved.startedAt || c.startedAt, msgs: [...saved.msgs, ...c.msgs] };
    });
  }, [user]);

  // Ghi theo tài khoản gắn với chính hội thoại đó, nên đổi tài khoản không ghi lẫn
  useEffect(() => { if (chat.user) saveChat(chat); }, [chat]);

  // Đang mở mà tới hạn thì xoá luôn; tab khác đổi hội thoại thì cập nhật theo
  useEffect(() => {
    const check = () => {
      if (busyRef.current) return;
      purgeExpired();
      setChat((c) => (expired(c) ? blank(c.user) : c));
    };
    const onStorage = (e: StorageEvent) => {
      const u = chatRef.current.user;
      if (u && e.key === PREFIX + u && !busyRef.current) setChat(loadChat(u));
    };
    const timer = setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('storage', onStorage);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const send = useCallback(async (q: string) => {
    const question = q.trim();
    if (!question || busyRef.current) return;
    const owner = chatRef.current.user;
    const base = expired(chatRef.current) ? [] : chatRef.current.msgs;
    // Máy chủ chỉ dùng 6 tin gần nhất, mỗi tin 500 ký tự → không gửi cả tuần hội thoại
    const history = base.filter((m) => !m.error && !m.meta?.out_of_scope).slice(-6)
      .map((m) => ({ role: m.role, content: m.content.slice(0, 500) }));
    const add = (m: Msg) => setChat((c) => {
      if (owner && c.user !== owner) return c; // đã đổi tài khoản trong lúc chờ
      const b = m.role === 'user' && expired(c) ? blank(c.user) : c;
      return { ...b, startedAt: b.startedAt || Date.now(), msgs: [...b.msgs, m].slice(-MAX_MSGS) };
    });
    add({ role: 'user', content: question });
    busyRef.current = true;
    setBusy(true);
    try {
      const r = await api<AiAnswer>('/api/ai/ask', { method: 'POST', json: { question, history } });
      add({ role: 'assistant', content: r.answer, meta: r });
      if (r.quota) setQuota(r.quota);
    } catch (e) {
      const limited = e instanceof HttpError && e.status === 429;
      // 402: tài khoản trải nghiệm đã dùng hết hạn mức token
      if (e instanceof HttpError && e.status === 402) setQuota((q) => ({ limit: q?.limit ?? 0, used: q?.limit ?? 0, left: 0, message: e.message }));
      add({ role: 'assistant', content: (e as Error).message, error: true, limited });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);
  const clear = useCallback(() => { if (!busyRef.current) setChat((c) => blank(c.user)); }, []);

  return (
    <Ctx.Provider value={{ msgs: chat.msgs, restored: chat.restored, busy, send, clear, inline, setInline, quota }}>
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
  const { msgs, busy, send, quota } = useChat();
  const [input, setInput] = useState('');
  const guest = status.guest ? { ...status.guest, ...quota } : null;
  const outOfQuota = !!guest && guest.left <= 0;
  const canAsk = status.configured && !outOfQuota;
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
                <button key={s} type="button" className="suggest" disabled={!canAsk} onClick={() => submit(s)}>{s}</button>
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

      {guest && (outOfQuota
        ? <div className="ai-quota out" role="status">{guest.message || 'Đã hết lượt dùng AI của tài khoản trải nghiệm.'}</div>
        : <div className="ai-quota">Trải nghiệm AI: còn khoảng {guest.left.toLocaleString('vi-VN')} token · mỗi câu hỏi tối đa {guest.max_question ?? 150} ký tự</div>)}
      <form className="chat-input" onSubmit={(e) => { e.preventDefault(); if (canAsk) submit(input); }}>
        <input ref={inputRef} className="input"
          placeholder={outOfQuota ? 'Đã hết lượt trải nghiệm' : compact ? 'Hỏi về doanh thu, món, kho…' : 'Hỏi về doanh thu, món, feedback, nhập kho, dự báo…'}
          maxLength={guest ? guest.max_question ?? 150 : 500} aria-label="Câu hỏi cho trợ lý AI" enterKeyHint="send"
          value={input} onChange={(e) => setInput(e.target.value)} disabled={!canAsk} />
        <button className="btn primary" type="submit" disabled={busy || !input.trim() || !canAsk}>Gửi</button>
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
  const { msgs, busy, clear, setInline } = useChat();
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
        {!!msgs.length && <button type="button" className="btn ghost small" onClick={clear} disabled={busy}>Hội thoại mới</button>}
        {status.data.configured && status.data.model && <span className="muted-chip">{status.data.model}</span>}
      </div>
      {!status.data.configured && <NotConfigured />}
      <Conversation status={status.data} />
      <p className="footnote">AI có thể sai. Câu trả lời chỉ dựa trên dữ liệu đã tổng hợp (cập nhật mỗi 5 phút); số liệu chính thức xem ở trang Báo cáo. Tên, SĐT, địa chỉ khách không được gửi cho AI. Cuộc trò chuyện được lưu trên trình duyệt này và tự xoá sau 7 ngày.</p>
    </section>
  );
}

/* ---------- Bong bóng chat nổi ---------- */
const MOBILE = '(max-width: 639px)';

function ChatBubble() {
  const { msgs, restored, busy, clear, inline } = useChat();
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
  useEffect(() => { setSeen(restored); }, [restored]);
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
