import { NextResponse } from 'next/server';
import { ApiError, rateIp, withAuth } from '@/lib/api';
import { aiConfig } from '@/lib/ai';

const GEMINI_HOST = 'https://generativelanguage.googleapis.com';
import { query, type RowDataPacket } from '@/lib/db';
import { consume, waitText } from '@/lib/ratelimit';
import { exhausted } from '@/lib/guest/quota';

// POST /api/ai/transcribe (multipart: audio) → { text, unclear }
// Dự phòng khi máy / trình duyệt không có nhận giọng nói sẵn: gửi file ghi âm lên dịch vụ chuyển giọng nói.
//  1. Whisper của nhà cung cấp AI (AI_API_KEY, Groq có gói miễn phí)
//  2. Hỏng / hết lượt / không ra chữ → ElevenLabs Scribe (ELEVENLABS_API_KEY), nghe chỗ ồn tốt hơn
//  3. Vẫn hỏng → Gemini (AI_BACKUP_API_KEY, khi nhà cung cấp dự phòng là Gemini)
const MAX_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 30_000;

type Result = { text: string; unclear: string[] };
/** Lỗi của 1 dịch vụ: status dùng để báo người dùng khi không còn dịch vụ nào khác. */
class SttError extends Error { constructor(public status: number, message: string) { super(message); } }

export const POST = withAuth(async (req, { user }) => {
  const cfg = aiConfig();
  const eleven = process.env.ELEVENLABS_API_KEY;
  const gemini = cfg.backup && cfg.backup.baseUrl.startsWith(GEMINI_HOST) ? cfg.backup.apiKey : '';
  if (!cfg.apiKey && !eleven && !gemini) throw new ApiError(501, 'Chưa cấu hình AI_API_KEY / ELEVENLABS_API_KEY / AI_BACKUP_API_KEY nên không chuyển giọng nói thành chữ được.');
  // Khách trải nghiệm: ít lượt hơn, tính theo phiên + IP + tổng mọi khách trong ngày
  const DAY = 24 * 3600_000;
  const wait = await consume(user.guest
    ? [{ key: `stt:g:${user.sid}`, limit: 5, windowMs: DAY }, { key: `stt:gip:${rateIp(req)}`, limit: 8, windowMs: DAY },
       { key: 'stt:gall', limit: 150, windowMs: DAY }]
    : [{ key: `stt:${user.uid}`, limit: 40, windowMs: 3600_000 }]);
  if (wait && user.guest) throw new ApiError(402, exhausted('ghi âm'));
  if (wait) throw new ApiError(429, `Đã ghi âm quá nhiều lần, thử lại sau ${waitText(wait)}.`);

  const form = await req.formData().catch(() => null);
  const audio = form?.get('audio');
  if (!(audio instanceof Blob) || !audio.size) throw new ApiError(400, 'Không nhận được bản ghi âm.');
  if (audio.size > MAX_BYTES) throw new ApiError(413, 'Bản ghi âm quá dài, hãy nói ngắn hơn.');

  // Tên món làm gợi ý để viết đúng tên món của quán
  const menu = (await query<RowDataPacket>('SELECT name FROM menu_items ORDER BY id LIMIT 80').catch(() => [])).map((r) => String(r.name));
  const file = 'order.' + (audio.type.includes('mp4') ? 'mp4' : audio.type.includes('ogg') ? 'ogg' : 'webm');

  const providers: Array<[string, () => Promise<Result>]> = [];
  if (cfg.apiKey) providers.push(['whisper', () => whisper(cfg.baseUrl, cfg.apiKey!, audio, file, menu)]);
  if (eleven) providers.push(['elevenlabs', () => elevenLabs(eleven, audio, file)]);
  if (gemini) providers.push(['gemini', () => geminiStt(gemini, audio, menu)]);

  let last: SttError | null = null;
  let empty = false;
  for (const [name, run] of providers) {
    try {
      const r = await run();
      if (r.text) return NextResponse.json(r);
      empty = true; // không ra chữ: để dịch vụ sau nghe lại
    } catch (e) {
      last = e instanceof SttError ? e : new SttError(502, 'Không chuyển được giọng nói thành chữ.');
      console.error('STT', name, 'failed:', (e as Error).message);
    }
  }
  if (empty) return NextResponse.json({ text: '', unclear: [] });
  throw new ApiError(last?.status ?? 502, last?.message ?? 'Không chuyển được giọng nói thành chữ.');
}, { audit: false });

async function post(url: string, init: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, method: 'POST', signal: ctrl.signal });
  } catch (e) {
    throw new SttError(504, (e as Error).name === 'AbortError' ? 'Chuyển giọng nói quá lâu, thử lại sau.' : 'Không kết nối được tới dịch vụ chuyển giọng nói.');
  } finally {
    clearTimeout(timer);
  }
}

async function failed(name: string, res: Response): Promise<never> {
  console.error('STT', name, res.status, (await res.text().catch(() => '')).slice(0, 300));
  if (res.status === 429) throw new SttError(429, 'Dịch vụ chuyển giọng nói đang bận, thử lại sau ít phút.');
  if (res.status === 404 && name === 'whisper') throw new SttError(501, 'Nhà cung cấp AI hiện tại không hỗ trợ chuyển giọng nói (cần Groq hoặc OpenAI).');
  throw new SttError(502, 'Không chuyển được giọng nói thành chữ.');
}

/* ---------- Whisper (Groq / OpenAI) ---------- */
async function whisper(baseUrl: string, key: string, audio: Blob, file: string, menu: string[]): Promise<Result> {
  const body = new FormData();
  body.append('file', audio, file);
  body.append('model', process.env.AI_STT_MODEL || 'whisper-large-v3');
  body.append('language', 'vi');
  body.append('prompt', ('Đơn hàng: ' + menu.join(', ')).slice(0, 800));
  body.append('response_format', 'verbose_json'); // có điểm tin cậy từng đoạn để lọc tiếng ồn
  body.append('temperature', '0');
  const res = await post(`${baseUrl}/audio/transcriptions`, { headers: { Authorization: `Bearer ${key}` }, body });
  if (!res.ok) return failed('whisper', res);
  return cleanSegments(await res.json() as { text?: string; segments?: Segment[] });
}

interface Segment { text: string; avg_logprob?: number; no_speech_prob?: number; compression_ratio?: number }

// Whisper hay "bịa" câu cuối video khi chỉ nghe thấy tiếng ồn (mưa, gió)
const HALLUCINATION = /(?:đăng ký kênh|subscribe|cảm ơn các bạn đã (?:xem|theo dõi|lắng nghe)|hẹn gặp lại các bạn|like và share|bấm chuông|ghiền mì gõ|vietsub|phụ đề|thuyết minh|amara\.org)/iu;

/** Bỏ đoạn chỉ có tiếng ồn / bịa, đánh dấu đoạn nghe kém chắc chắn. */
function cleanSegments(json: { text?: string; segments?: Segment[] }): Result {
  if (!json.segments?.length) {
    const t = (json.text ?? '').trim();
    return { text: HALLUCINATION.test(t) ? '' : t, unclear: [] };
  }
  const kept: string[] = [];
  const unclear: string[] = [];
  for (const s of json.segments) {
    const t = s.text.trim();
    const logp = s.avg_logprob ?? 0;
    if (!t || HALLUCINATION.test(t)) continue;
    if ((s.no_speech_prob ?? 0) > 0.6 && logp < -0.7) continue; // gần như chỉ có tiếng ồn
    if ((s.compression_ratio ?? 0) > 2.4) continue; // lặp đi lặp lại = bịa
    kept.push(t);
    if (logp < -0.9) unclear.push(t);
  }
  return { text: kept.join(' '), unclear };
}

/* ---------- ElevenLabs Scribe ---------- */
interface Word { text: string; type?: string; logprob?: number }

async function elevenLabs(key: string, audio: Blob, file: string): Promise<Result> {
  const body = new FormData();
  body.append('file', audio, file);
  body.append('model_id', process.env.ELEVENLABS_STT_MODEL || 'scribe_v1');
  body.append('language_code', 'vi');
  body.append('tag_audio_events', 'false'); // không chèn "(tiếng mưa)" vào chữ
  const res = await post('https://api.elevenlabs.io/v1/speech-to-text', { headers: { 'xi-api-key': key }, body });
  if (!res.ok) return failed('elevenlabs', res);
  const json = await res.json() as { text?: string; words?: Word[] };
  const words = (json.words ?? []).filter((w) => !w.type || w.type === 'word');
  const text = (words.length ? words.map((w) => w.text.trim()).filter(Boolean).join(' ') : json.text ?? '').trim();
  // Từ nghe kém chắc chắn → đánh dấu để người dùng xem lại
  const weak = words.filter((w) => (w.logprob ?? 0) < -1.5).map((w) => w.text.trim()).filter(Boolean);
  return { text: HALLUCINATION.test(text) ? '' : text, unclear: weak.length ? [weak.join(' ')] : [] };
}

/* ---------- Gemini (dự phòng cuối) ---------- */
const NO_SPEECH = 'KHONG_CO_GIONG_NOI';

async function geminiStt(key: string, audio: Blob, menu: string[]): Promise<Result> {
  // Gemini nhận audio/webm, audio/ogg, audio/m4a…; bản ghi mp4 của iPhone là m4a
  const base = audio.type.split(';')[0] || 'audio/webm';
  const mime = base === 'audio/mp4' || base === 'video/mp4' ? 'audio/m4a' : base;
  const data = Buffer.from(await audio.arrayBuffer()).toString('base64');
  const model = process.env.AI_BACKUP_STT_MODEL || 'gemini-flash-latest';
  const prompt = `Chép lại nguyên văn lời nói tiếng Việt trong đoạn ghi âm đặt món này. Chỉ trả về đúng lời nói, không giải thích, không thêm chữ.
Tên món của quán (viết đúng chính tả nếu nghe thấy): ${menu.join(', ').slice(0, 800)}
Nếu không nghe thấy lời nói nào, trả về đúng: ${NO_SPEECH}`;
  const res = await post(`${GEMINI_HOST}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }, { inline_data: { mime_type: mime, data } }] }],
      generationConfig: { temperature: 0 },
    }),
  });
  if (!res.ok) return failed('gemini', res);
  const json = await res.json() as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
  const text = (json.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('').trim();
  if (!text || text.includes(NO_SPEECH) || HALLUCINATION.test(text)) return { text: '', unclear: [] };
  return { text, unclear: [] };
}
