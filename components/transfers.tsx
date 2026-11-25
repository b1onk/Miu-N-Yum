'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Cat } from './cats';
import { orderCode } from '@/lib/order-status';
import { Icon } from './icons';
import { api, dateTimeVi, money } from './ui';

/* Thông báo tiền chuyển khoản: hỏi server vài giây 1 lần, có giao dịch mới thì hiện thẻ + kêu "ting". */

export interface Transfer {
  id: number;
  gateway: string;
  account_number: string;
  amount: number;
  content: string;
  reference_code: string;
  transferred_at: string;
  order_id: number | null;
}

const POLL_MS = 8_000;
const POPUP_MS = 12_000;
const SEEN_KEY = 'miu_transfer_seen';

interface Ctx {
  list: Transfer[];
  unread: number;
  markSeen: () => void;
}
const TransferCtx = createContext<Ctx>({ list: [], unread: 0, markSeen: () => {} });

export const useTransfers = () => useContext(TransferCtx).list;

const readSeen = () => {
  try { return Number(localStorage.getItem(SEEN_KEY)) || 0; } catch { return 0; }
};
const writeSeen = (id: number) => {
  try { localStorage.setItem(SEEN_KEY, String(id)); } catch {}
};

/* ---------- Âm thanh ---------- */
let audio: AudioContext | null = null;
function unlockAudio() {
  // Trình duyệt chỉ cho phát âm thanh sau khi người dùng đã chạm/bấm vào trang
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') audio.resume();
  } catch {}
}
function ting() {
  if (!audio || audio.state !== 'running') return;
  const t = audio.currentTime;
  [880, 1320].forEach((freq, i) => {
    const osc = audio!.createOscillator();
    const gain = audio!.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t + i * 0.14);
    gain.gain.exponentialRampToValueAtTime(0.25, t + i * 0.14 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.14 + 0.5);
    osc.connect(gain).connect(audio!.destination);
    osc.start(t + i * 0.14);
    osc.stop(t + i * 0.14 + 0.55);
  });
}
function speak(amount: number) {
  // Đọc số tiền như loa thanh toán, nếu máy có giọng tiếng Việt
  try {
    const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith('vi'));
    if (!voice) return;
    const u = new SpeechSynthesisUtterance(`Đã nhận ${amount.toLocaleString('vi-VN')} đồng`);
    u.voice = voice;
    u.lang = voice.lang;
    setTimeout(() => speechSynthesis.speak(u), 700);
  } catch {}
}
function systemNotify(t: Transfer) {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || !document.hidden) return;
    new Notification(`+${money(t.amount)}`, { body: t.content || t.gateway, tag: 'transfer-' + t.id, icon: '/icons/icon-192.png' });
  } catch {}
}

export function TransferProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Transfer[]>([]);
  const [seen, setSeen] = useState(0);
  const [popups, setPopups] = useState<Transfer[]>([]);
  const lastId = useRef<number | null>(null);

  const dismiss = useCallback((id: number) => setPopups((p) => p.filter((x) => x.id !== id)), []);

  useEffect(() => {
    setSeen(readSeen());
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let busy = false;

    async function poll() {
      if (busy || stopped) return;
      busy = true;
      try {
        const first = lastId.current === null;
        const { transfers } = await api<{ transfers: Transfer[] }>(
          first ? '/api/transfers?limit=20' : `/api/transfers?after=${lastId.current}`);
        if (stopped) return;
        if (transfers.length) {
          lastId.current = Math.max(lastId.current ?? 0, ...transfers.map((t) => t.id));
          setList((old) => [...transfers, ...old].slice(0, 30));
          // Mở lần đầu trên máy này: coi các giao dịch cũ là đã xem
          if (first && !readSeen()) { writeSeen(lastId.current); setSeen(lastId.current); }
          // Lần tải đầu chỉ hiện danh sách, không bật thông báo cho giao dịch cũ
          if (!first) {
            const fresh = [...transfers].reverse();
            setPopups((p) => [...p, ...fresh].slice(-4));
            fresh.forEach((t) => setTimeout(() => dismiss(t.id), POPUP_MS));
            fresh.forEach(systemNotify);
            ting();
            if (fresh.length === 1) speak(fresh[0].amount);
          }
        } else if (first) {
          lastId.current = 0;
        }
      } catch {
        // Mất mạng / server lỗi: thử lại lần sau
      } finally {
        busy = false;
        schedule();
      }
    }
    function schedule() {
      clearTimeout(timer);
      // Tab ẩn thì hỏi thưa hơn để tiết kiệm (vẫn bắn thông báo hệ thống)
      if (!stopped) timer = setTimeout(poll, document.hidden ? POLL_MS * 4 : POLL_MS);
    }
    const onVisible = () => { if (!document.hidden) { clearTimeout(timer); poll(); } };

    poll();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pointerdown', unlockAudio);
    window.addEventListener('keydown', unlockAudio);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, [dismiss]);

  const newest = list[0]?.id ?? 0;
  const unread = list.filter((t) => t.id > seen).length;
  const markSeen = useCallback(() => {
    setSeen(newest);
    writeSeen(newest);
  }, [newest]);

  return (
    <TransferCtx.Provider value={{ list, unread, markSeen }}>
      {children}
      {popups.length > 0 && (
        <div className="tx-popups" role="status" aria-live="polite">
          {popups.map((t) => (
            <div className="tx-popup" key={t.id}>
              <Cat pose="wave" coat="cam" size={54} />
              <div className="tx-popup-body">
                <div className="tx-popup-title">Nhận chuyển khoản</div>
                <div className="tx-popup-amount">+{money(t.amount)}</div>
                {t.content && <div className="tx-popup-content">{t.content}</div>}
                {t.order_id && <div className="badge ok tx-order">Đã ghi vào đơn {orderCode(t.order_id)}</div>}
                <div className="tx-popup-meta">{t.gateway} · {dateTimeVi(t.transferred_at)}</div>
              </div>
              <button className="icon-btn" onClick={() => dismiss(t.id)} aria-label="Đóng"><Icon name="x" size={16} /></button>
            </div>
          ))}
        </div>
      )}
    </TransferCtx.Provider>
  );
}

/** Nút chuông + danh sách chuyển khoản gần đây. */
export function TransferBell({ variant }: { variant: 'side' | 'compact' }) {
  const { list, unread, markSeen } = useContext(TransferCtx);
  const [open, setOpen] = useState(false);
  const [perm, setPerm] = useState<NotificationPermission | 'unsupported'>('unsupported');
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof Notification !== 'undefined') setPerm(Notification.permission);
  }, []);
  useEffect(() => {
    if (!open) return;
    markSeen();
    const close = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open, markSeen]);

  const badge = unread > 0 && <span className="tx-badge">{unread > 9 ? '9+' : unread}</span>;

  return (
    <div className={'tx-bell ' + variant} ref={box}>
      {variant === 'side' ? (
        <button className="side-link" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <Icon name="bell" size={16} />Chuyển khoản{badge}
        </button>
      ) : (
        <button className="icon-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Chuyển khoản" title="Chuyển khoản">
          <Icon name="bell" />{badge}
        </button>
      )}
      {open && (
        <div className="tx-panel">
          <div className="tx-panel-head">
            <strong>Tiền chuyển khoản</strong>
            <span className="hint">Tự cập nhật</span>
          </div>
          {perm === 'default' && (
            <button className="btn small tx-perm" onClick={async () => setPerm(await Notification.requestPermission())}>
              Bật thông báo khi đang ở tab khác
            </button>
          )}
          {list.length === 0 ? (
            <div className="empty-hint tx-empty"><Cat pose="sleep" coat="cam" size={72} /><br />Chưa có giao dịch nào.</div>
          ) : (
            <ul className="tx-list">
              {list.map((t) => (
                <li key={t.id}>
                  <div className="tx-row">
                    <strong className="tx-amount">+{money(t.amount)}</strong>
                    <span className="hint">{dateTimeVi(t.transferred_at)}</span>
                  </div>
                  {t.content && <div className="tx-content">{t.content}</div>}
                  {t.order_id && <span className="badge ok tx-order">Đơn {orderCode(t.order_id)}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
