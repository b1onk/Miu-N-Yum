'use client';

import { useEffect, useRef, useState } from 'react';
import { speechScore } from '@/lib/speech-order';
import { Icon } from './icons';
import { Modal, api } from './ui';

/* Ghi đơn bằng giọng nói (tiếng Việt).
 * - Trình duyệt có nhận giọng nói sẵn (Chrome, Edge, Safari): chữ hiện ngay khi đang nói.
 *   Xin nhiều phương án nghe, chọn phương án khớp tên món / từ khoá / số nhiều nhất (đỡ nghe nhầm khi ồn).
 * - Không có (Firefox…): ghi âm qua bộ lọc tần số (bỏ tiếng gió, mưa rào rào) rồi gửi lên /api/ai/transcribe (Whisper).
 * Chữ nhận được luôn sửa được trước khi bấm OK; đoạn nghe kém chắc chắn sẽ được nhắc kiểm tra. */

interface Alt { transcript: string; confidence: number }
interface Result { isFinal: boolean; length: number; [i: number]: Alt }
interface Rec {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number;
  start(): void; stop(): void; abort(): void;
  onresult: ((e: { results: ArrayLike<Result> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type RecCtor = new () => Rec;
const nativeRec = (): RecCtor | null => {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};
const canRecord = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

const ERRORS: Record<string, string> = {
  'not-allowed': 'Chưa cho phép dùng micro. Hãy bật quyền micro cho trang này trong cài đặt trình duyệt.',
  'service-not-allowed': 'Trình duyệt không cho dùng nhận giọng nói ở đây.',
  'audio-capture': 'Không tìm thấy micro.',
  network: 'Nhận giọng nói cần có mạng, hãy kiểm tra kết nối.',
};
const MAX_RECORD_MS = 90_000;
const LOW_CONFIDENCE = 0.55; // dưới mức này coi là nghe chưa rõ (0 = trình duyệt không báo, bỏ qua)
const join = (a: string, b: string) => [a.trim(), b.trim()].filter(Boolean).join(' ');

/** Chọn phương án nghe hợp lý nhất: ưu tiên khớp thực đơn / từ khoá, hoà thì lấy phương án trình duyệt xếp đầu. */
function bestAlt(r: Result, menuNames: string[]): Alt {
  let best = r[0], score = speechScore(r[0].transcript, menuNames);
  for (let i = 1; i < r.length; i++) {
    const s = speechScore(r[i].transcript, menuNames);
    if (s > score) { best = r[i]; score = s; }
  }
  return best;
}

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
    // Nén nhẹ: giọng nhỏ (nói xa máy) to lên, tiếng động đột ngột bớt chói
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -40; comp.ratio.value = 4;
    const out = ctx.createMediaStreamDestination();
    src.connect(high).connect(low).connect(comp).connect(out);
    return { stream: out.stream, stop: () => { raw.getTracks().forEach((t) => t.stop()); ctx.close().catch(() => {}); } };
  } catch {
    return { stream: raw, stop: () => raw.getTracks().forEach((t) => t.stop()) };
  }
}

export function VoiceOrder({ menuNames, onClose, onDone }: { menuNames: string[]; onClose: () => void; onDone: (text: string) => void }) {
  const [text, setText] = useState('');
  const [interim, setInterim] = useState('');
  const [state, setState] = useState<'idle' | 'listening' | 'working'>('idle');
  const [error, setError] = useState('');
  const [unclear, setUnclear] = useState<string[]>([]); // các đoạn nghe kém chắc chắn
  const native = useRef<RecCtor | null>(null);
  const rec = useRef<Rec | null>(null);
  const media = useRef<{ rec: MediaRecorder; stop: () => void; timer: ReturnType<typeof setTimeout> } | null>(null);
  const want = useRef(false); // người dùng còn muốn nghe tiếp (nhận giọng nói tự dừng sau mỗi câu)
  const textRef = useRef('');
  textRef.current = text;
  const menuRef = useRef(menuNames);
  menuRef.current = menuNames;

  const stopAll = () => {
    want.current = false;
    rec.current?.stop();
    if (media.current) { clearTimeout(media.current.timer); if (media.current.rec.state !== 'inactive') media.current.rec.stop(); }
  };
  useEffect(() => {
    native.current = nativeRec();
    return () => {
      want.current = false;
      rec.current?.abort();
      const m = media.current;
      if (m) { clearTimeout(m.timer); m.rec.onstop = null; if (m.rec.state !== 'inactive') m.rec.stop(); m.stop(); }
    };
  }, []);

  const listenNative = (Ctor: RecCtor) => {
    // Không dùng continuous: Chrome Android bị lặp chữ. Thay vào đó nghe từng câu rồi tự bật lại.
    const r = new Ctor();
    r.lang = 'vi-VN';
    r.continuous = false;
    r.interimResults = true;
    r.maxAlternatives = 5;
    r.onresult = (e) => {
      let fin = '', mid = '';
      const weak: string[] = [];
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        if (!res.isFinal) { mid += res[0].transcript; continue; }
        const alt = bestAlt(res, menuRef.current);
        fin += alt.transcript;
        const c = res[0].confidence;
        if (c > 0 && c < LOW_CONFIDENCE && alt.transcript.trim()) weak.push(alt.transcript.trim());
      }
      if (fin) {
        setText((t) => join(t, fin));
        setInterim('');
        if (weak.length) setUnclear((u) => [...u, ...weak]);
      } else setInterim(mid);
    };
    r.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return; // ồn quá / im lặng: tự nghe lại
      want.current = false;
      setError(ERRORS[e.error] ?? 'Không nhận được giọng nói, thử lại nhé.');
    };
    r.onend = () => {
      setInterim('');
      if (want.current) { try { r.start(); return; } catch { /* đã dừng hẳn */ } }
      rec.current = null;
      setState('idle');
    };
    rec.current = r;
    r.start();
  };

  const listenRecord = async () => {
    const mic = await filteredMic();
    const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported?.(t));
    const r = new MediaRecorder(mic.stream, type ? { mimeType: type } : undefined);
    const chunks: Blob[] = [];
    r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    r.onstop = async () => {
      mic.stop();
      media.current = null;
      const blob = new Blob(chunks, { type: r.mimeType || type || 'audio/webm' });
      if (blob.size < 1500) { setState('idle'); return; }
      setState('working');
      try {
        const form = new FormData();
        form.append('audio', blob);
        const res = await api<{ text: string; unclear: string[] }>('/api/ai/transcribe', { method: 'POST', body: form });
        if (res.text) {
          setText((t) => join(t, res.text));
          if (res.unclear?.length) setUnclear((u) => [...u, ...res.unclear]);
        } else setError('Không nghe rõ, có thể do ồn. Hãy nói lại gần micro hơn.');
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setState('idle');
      }
    };
    media.current = { rec: r, stop: mic.stop, timer: setTimeout(stopAll, MAX_RECORD_MS) };
    r.start();
  };

  const start = async () => {
    setError('');
    setInterim('');
    want.current = true;
    setState('listening');
    try {
      if (native.current) listenNative(native.current);
      else if (canRecord()) await listenRecord();
      else throw new Error('Trình duyệt này không ghi âm được. Hãy dùng Chrome, Edge hoặc Safari.');
    } catch (e) {
      want.current = false;
      setState('idle');
      const name = (e as Error).name;
      setError(name === 'NotAllowedError' ? ERRORS['not-allowed'] : name === 'NotFoundError' ? ERRORS['audio-capture'] : (e as Error).message);
    }
  };

  const listening = state === 'listening';
  const shown = join(text, interim);
  const clear = () => { setText(''); setError(''); setUnclear([]); };

  return (
    <Modal title="Ghi đơn bằng giọng nói" onClose={() => { stopAll(); onClose(); }} wide={false}>
      {(close) => (
        <div className="voice">
          <button type="button" className={'voice-mic' + (listening ? ' on' : '')} disabled={state === 'working'}
            aria-label={listening ? 'Dừng ghi âm' : 'Bắt đầu nói'} aria-pressed={listening} onClick={() => (listening ? stopAll() : start())}>
            <Icon name={listening ? 'stop' : 'mic'} size={34} strokeWidth={2.2} />
          </button>
          <div className="voice-state" role="status" aria-live="polite">
            {state === 'working' ? 'Đang chuyển giọng nói thành chữ…' : listening ? 'Đang nghe… nói xong bấm nút để dừng' : text ? 'Bấm micro để nói thêm' : 'Bấm micro rồi đọc đơn'}
          </div>
          {error && <div className="error-box">{error}</div>}
          <textarea aria-label="Nội dung đơn nghe được" className="input voice-text" rows={5} maxLength={3000} value={listening ? shown : text} readOnly={listening}
            placeholder={'Ví dụ: “Chị Lan, hai hộp gà cá mix size vừa, số điện thoại 0905 123 456, địa chỉ 25 Hải Phòng, phí ship 15 nghìn.”'}
            onChange={(e) => setText(e.target.value)} />
          {unclear.length > 0 && (
            <div className="voice-unclear" role="status">
              <b>Có đoạn nghe chưa rõ (có thể do ồn), kiểm tra lại:</b>
              <ul>{unclear.slice(-4).map((u, i) => <li key={i}>“{u}”</li>)}</ul>
            </div>
          )}
          <p className="hint">Nói “tên…”, “số điện thoại…”, “địa chỉ…”, “phí ship…”, “ghi chú…” để app tách đúng ô. Nói nhầm thì nói “à không…” rồi nói lại, app tự sửa. Chỗ ồn: đưa micro sát miệng, nói chậm từng ý.</p>
          <div className="modal-actions">
            {text && !listening && <button type="button" className="btn ghost" onClick={clear}>Xoá</button>}
            <button type="button" className="btn ghost" onClick={() => close()}>Huỷ</button>
            <button type="button" className="btn primary" disabled={!shown || state === 'working'}
              onClick={() => { const t = join(textRef.current, interim); stopAll(); onDone(t); close(); }}>OK, ghi đơn</button>
          </div>
        </div>
      )}
    </Modal>
  );
}
