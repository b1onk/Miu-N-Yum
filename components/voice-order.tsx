'use client';

import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { parseOrderMessage, type ParseMenuItem } from '@/lib/parse-order';
import { withSize } from '@/lib/sizes';
import { mergeSpeech, speechScore, type SpeechField } from '@/lib/speech-order';
import { SpeechSession, joinText as join, type Alt, type RecognizerCtor, type SpeechResult } from '@/lib/speech-session';
import { Icon } from './icons';
import { Modal, api, money } from './ui';

/* Ghi đơn bằng giọng nói (tiếng Việt).
 * - Mở ra là nghe luôn; nói tự nhiên, không cần đọc từ khoá. Chữ nghe được hiện ngay, đơn tự điền bên dưới.
 * - Phần nào sai / thiếu thì bấm micro ở dòng đó để nói riêng phần ấy.
 * - Trình duyệt có nhận giọng nói (Chrome, Edge, Safari): dùng SpeechSession (lib/speech-session.ts).
 *   Không có (Firefox…): ghi âm qua bộ lọc tiếng ồn rồi gửi lên Whisper (/api/ai/transcribe). */

const nativeRec = (): RecognizerCtor | null => {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognizerCtor; webkitSpeechRecognition?: RecognizerCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};
/** Đang chạy trong app điện thoại MiuNyum (nhận giọng nói bằng máy, không cần https). */
const isNativeApp = () => !!(window as unknown as { __miuNativeSpeech?: boolean }).__miuNativeSpeech;
/** Lỗi của bộ nhận giọng nói có sẵn mà ghi âm gửi lên máy chủ vẫn làm được. */
const SWITCH_TO_RECORD = new Set(['service-not-allowed', 'language-not-supported', 'network']);
const canRecord = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
const buzz = () => { try { navigator.vibrate?.(25); } catch { /* không hỗ trợ */ } };
const MAX_RECORD_MS = 90_000;

type Field = SpeechField;
type Target = 'all' | 'items' | Field;
const FIELD: Record<Field, { label: string; ask: string }> = {
  name: { label: 'Tên khách', ask: 'Nói tên khách' },
  phone: { label: 'SĐT', ask: 'Đọc số điện thoại' },
  address: { label: 'Địa chỉ', ask: 'Nói địa chỉ giao' },
  note: { label: 'Ghi chú', ask: 'Nói ghi chú' },
};
const WHAT: Record<Target, string> = { all: 'đơn', items: 'món thêm', name: 'tên khách', phone: 'số điện thoại', address: 'địa chỉ', note: 'ghi chú' };

/** Micro qua bộ lọc: bỏ tiếng ù dưới 150Hz (gió, xe) và tiếng rè trên 4kHz (mưa), giữ dải giọng nói. */
async function filteredMic(): Promise<{ stream: MediaStream; stop: () => void }> {
  const raw = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  });
  try {
    const ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(raw);
    const high = Object.assign(ctx.createBiquadFilter(), { type: 'highpass' as BiquadFilterType });
    high.frequency.value = 150;
    const low = Object.assign(ctx.createBiquadFilter(), { type: 'lowpass' as BiquadFilterType });
    low.frequency.value = 4000;
    const comp = ctx.createDynamicsCompressor(); // giọng nhỏ to lên, tiếng động đột ngột bớt chói
    comp.threshold.value = -40; comp.ratio.value = 4;
    const out = ctx.createMediaStreamDestination();
    src.connect(high).connect(low).connect(comp).connect(out);
    return { stream: out.stream, stop: () => { raw.getTracks().forEach((t) => t.stop()); ctx.close().catch(() => {}); } };
  } catch {
    return { stream: raw, stop: () => raw.getTracks().forEach((t) => t.stop()) };
  }
}

export function VoiceOrder({ menu, onClose, onDone }: {
  menu: ParseMenuItem[]; onClose: () => void; onDone: (message: string, warnings: string[]) => void;
}) {
  const menuNames = useMemo(() => menu.map((m) => m.name), [menu]);
  const [text, setText] = useState('');
  const [parts, setParts] = useState<Partial<Record<Field, string>>>({});
  const [live, setLive] = useState(''); // chữ đang nghe, chưa chốt
  const [mic, setMic] = useState({ listening: false, hearing: false });
  const [working, setWorking] = useState(false); // đang chờ Whisper
  const [target, setTarget] = useState<Target>('all');
  const [error, setError] = useState('');
  const [unclear, setUnclear] = useState<string[]>([]);
  const session = useRef<SpeechSession | null>(null);
  const media = useRef<{ rec: MediaRecorder; stop: () => void; timer: ReturnType<typeof setTimeout> } | null>(null);
  const targetRef = useRef<Target>('all');
  const menuRef = useRef(menuNames);
  menuRef.current = menuNames;

  /** Đưa chữ đã chốt vào đúng chỗ: câu chính hay ô đang nói riêng. */
  const add = (said: string) => {
    const t = targetRef.current;
    if (t === 'all' || t === 'items') setText((x) => join(x, said));
    else setParts((p) => ({ ...p, [t]: join(p[t] ?? '', said) }));
  };

  useEffect(() => {
    if (!window.isSecureContext && !isNativeApp()) {
      setError('Micro chỉ chạy khi mở app bằng địa chỉ https:// (hoặc localhost trên máy tính). Hãy mở app bằng địa chỉ https.');
      return;
    }
    const Ctor = nativeRec();
    if (!Ctor) return; // không có nhận giọng nói sẵn: người dùng bấm micro để ghi âm (Whisper)
    // Chọn cách nghe khớp thực đơn / từ khoá nhất trong các phương án trình duyệt đưa ra
    const pick = (r: SpeechResult): Alt => {
      let best = r[0], score = speechScore(r[0].transcript, menuRef.current);
      for (let i = 1; i < r.length; i++) { const s = speechScore(r[i].transcript, menuRef.current); if (s > score) { best = r[i]; score = s; } }
      return best;
    };
    const s = new SpeechSession(Ctor, {
      live: setLive,
      commit: (t, weak) => { add(t); if (weak.length) setUnclear((u) => [...u, ...weak]); },
      state: (x) => setMic((m) => { if (m.listening !== x.listening) buzz(); return x; }),
      error: (msg, code) => {
        // Máy không có / không cho dùng bộ nhận giọng nói → chuyển hẳn sang ghi âm gửi lên máy chủ (Whisper, ElevenLabs)
        if (code && SWITCH_TO_RECORD.has(code) && canRecord()) {
          s.stop();
          if (session.current === s) session.current = null;
          setError('Máy này không tự nhận giọng nói được, đã chuyển sang ghi âm: bấm micro, nói xong bấm dừng.');
          return;
        }
        setError(msg);
      },
    }, pick, () => menuRef.current);
    session.current = s;
    s.start(); // mở ra là nghe luôn
    return () => { s.cancel(); session.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => {
    const m = media.current;
    if (m) { clearTimeout(m.timer); m.rec.onstop = null; if (m.rec.state !== 'inactive') m.rec.stop(); m.stop(); }
  }, []);

  /* ---------- Dự phòng: ghi âm + Whisper ---------- */
  const record = async () => {
    const m = await filteredMic();
    const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported?.(t));
    const r = new MediaRecorder(m.stream, type ? { mimeType: type } : undefined);
    const chunks: Blob[] = [];
    r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    r.onstop = async () => {
      m.stop();
      media.current = null;
      setMic({ listening: false, hearing: false });
      buzz();
      const blob = new Blob(chunks, { type: r.mimeType || type || 'audio/webm' });
      if (blob.size < 1500) return;
      setWorking(true);
      try {
        const form = new FormData();
        form.append('audio', blob);
        const res = await api<{ text: string; unclear: string[] }>('/api/ai/transcribe', { method: 'POST', body: form });
        if (res.text) { add(res.text); if (res.unclear?.length) setUnclear((u) => [...u, ...res.unclear]); }
        else setError('Không nghe rõ. Hãy nói lại, gần micro hơn.');
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setWorking(false);
      }
    };
    media.current = { rec: r, stop: m.stop, timer: setTimeout(stop, MAX_RECORD_MS) };
    r.start();
    setMic({ listening: true, hearing: false });
    buzz();
  };

  function stop() {
    session.current?.stop();
    const m = media.current;
    if (m) { clearTimeout(m.timer); if (m.rec.state !== 'inactive') m.rec.stop(); }
  }

  const start = async (t: Target) => {
    session.current?.flush(); // chữ đang nghe thuộc phần cũ
    targetRef.current = t;
    setTarget(t);
    setError('');
    if (t !== 'all' && t !== 'items') setParts((p) => ({ ...p, [t]: '' })); // nói lại ô này từ đầu
    if (session.current) { session.current.start(t !== 'all' && t !== 'items'); return; }
    if (!window.isSecureContext && !isNativeApp()) return;
    try {
      if (canRecord()) await record();
      else setError('Trình duyệt này không ghi âm được. Hãy dùng Chrome hoặc Safari.');
    } catch (e) {
      const name = (e as Error).name;
      setError(name === 'NotAllowedError' ? 'Chưa cho phép dùng micro. Bấm biểu tượng ổ khoá cạnh địa chỉ trang → cho phép Micro.'
        : name === 'NotFoundError' ? 'Không tìm thấy micro.' : (e as Error).message);
    }
  };

  const { listening, hearing } = mic;
  const speaking = target === 'all' || target === 'items';
  const liveMain = speaking ? join(text, live) : text;
  const liveParts = useMemo(() => (!speaking && live ? { ...parts, [target]: join(parts[target as Field] ?? '', live) } : parts), [parts, target, live, speaking]);
  // Đọc đơn ở mức ưu tiên thấp để chữ hiện ngay cả khi máy yếu
  const lazyMain = useDeferredValue(liveMain);
  const lazyParts = useDeferredValue(liveParts);
  const built = useMemo(() => mergeSpeech(lazyMain, lazyParts, menuNames), [lazyMain, lazyParts, menuNames]);
  const order = useMemo(() => parseOrderMessage(built.message, menu), [built.message, menu]);
  const itemsTotal = order.lines.reduce((s, l) => s + l.price * l.qty, 0);
  const hasAny = !!(liveMain.trim() || Object.values(liveParts).some((v) => v?.trim()));
  const heard = join(text, live);

  const clear = () => {
    session.current?.cancel();
    setText(''); setParts({}); setLive(''); setError(''); setUnclear([]);
    targetRef.current = 'all'; setTarget('all');
    session.current?.start();
  };
  const finish = (close: () => void) => {
    const fresh = mergeSpeech(liveMain, liveParts, menuNames); // gồm cả chữ đang nghe dở
    session.current?.cancel();
    stop();
    onDone(fresh.message, fresh.warnings);
    close();
  };

  const status = working ? 'Đang chuyển giọng nói thành chữ…'
    : listening ? (hearing ? `Đang nghe ${WHAT[target]}…` : `Micro đang mở — hãy nói ${WHAT[target]}`)
      : hasAny ? 'Đã dừng. Bấm micro để nói thêm' : 'Bấm micro rồi đọc đơn';

  const row = (f: Field, value: string) => {
    const on = listening && target === f;
    return (
      <div className={'vp-row' + (value ? '' : ' empty') + (on ? ' live' : '')}>
        <span className="vp-label">{FIELD[f].label}</span>
        <span className="vp-value">{value || 'Chưa có'}</span>
        <button type="button" className="vp-mic" aria-label={`${FIELD[f].ask}${value ? ' lại' : ''}`} title={FIELD[f].ask}
          disabled={working} onClick={() => (on ? stop() : start(f))}>
          <Icon name={on ? 'stop' : 'mic'} size={16} strokeWidth={2.3} />
        </button>
      </div>
    );
  };

  return (
    <Modal title="Ghi đơn bằng giọng nói" onClose={() => { session.current?.cancel(); stop(); onClose(); }} wide={false}>
      {(close) => (
        <div className="voice">
          <div className="voice-top">
            <button type="button" className={'voice-mic' + (listening ? ' on' : '') + (hearing ? ' hearing' : '')} disabled={working}
              aria-label={listening ? 'Dừng nghe' : 'Bắt đầu nói'} aria-pressed={listening}
              onClick={() => (listening ? stop() : start(hasAny ? 'items' : 'all'))}>
              <Icon name={listening ? 'stop' : 'mic'} size={30} strokeWidth={2.2} />
            </button>
            <div className="voice-state" role="status" aria-live="polite">
              <b>{status}</b>
              {!heard && <small>Ví dụ: “Chị Lan ở 25 Hải Phòng, lấy 2 hộp gà cá mix vừa, số 0905 123 456”</small>}
            </div>
          </div>
          {error && <div className="error-box">{error}</div>}

          {/* Chữ nghe được hiện ngay, to, để biết app đã nghe đúng chưa */}
          {heard && <div className={'voice-heard' + (live ? ' live' : '')} aria-live="polite">{heard.length > 220 ? '…' + heard.slice(-220) : heard}</div>}

          <div className="voice-preview" aria-label="Đơn đang ghi">
            {row('name', order.name)}
            {row('phone', order.phone)}
            {row('address', order.address)}
            <div className={'vp-row vp-items' + (order.lines.length || order.unknown.length ? '' : ' empty') + (listening && target === 'items' ? ' live' : '')}>
              <span className="vp-label">Món</span>
              <span className="vp-value">
                {order.lines.length || order.unknown.length ? (
                  <ul>
                    {order.lines.map((l, i) => <li key={i}><b>{l.qty}×</b> {withSize(l.name, l.size)}<small>{money(l.price * l.qty)}</small></li>)}
                    {order.unknown.map((u, i) => <li key={'u' + i} className="vp-unknown">{u}<small>ngoài thực đơn</small></li>)}
                  </ul>
                ) : 'Chưa có'}
              </span>
              <button type="button" className="vp-mic" aria-label="Nói thêm món" title="Nói thêm món" disabled={working}
                onClick={() => (listening && target === 'items' ? stop() : start('items'))}>
                <Icon name={listening && target === 'items' ? 'stop' : 'plus'} size={16} strokeWidth={2.4} />
              </button>
            </div>
            {row('note', order.notes.join('; '))}
            {itemsTotal > 0 && <div className="vp-total"><span>Tiền món</span><b>{money(itemsTotal)}</b></div>}
          </div>

          {(unclear.length > 0 || built.warnings.length > 0) && (
            <div className="voice-unclear" role="status">
              {unclear.length > 0 && <><b>Có đoạn nghe chưa rõ, kiểm tra lại:</b><ul>{unclear.slice(-3).map((u, i) => <li key={i}>“{u}”</li>)}</ul></>}
              {built.warnings.map((f, i) => <div key={i}>{f}</div>)}
            </div>
          )}

          {!listening && text && (
            <details className="voice-raw">
              <summary>Sửa chữ nghe được</summary>
              <textarea aria-label="Chữ nghe được" className="input voice-text" rows={4} maxLength={3000} value={text} onChange={(e) => setText(e.target.value)} />
            </details>
          )}

          <div className="modal-actions">
            {hasAny && <button type="button" className="btn ghost" onClick={clear}>Nói lại từ đầu</button>}
            <button type="button" className="btn primary" disabled={!hasAny || working} onClick={() => finish(close)}>OK, ghi đơn</button>
          </div>
        </div>
      )}
    </Modal>
  );
}
