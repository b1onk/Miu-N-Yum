import { NextResponse } from 'next/server';
import { ApiError, clientIp, withAuth } from '@/lib/api';
import { aiConfig } from '@/lib/ai';
import { query, type RowDataPacket } from '@/lib/db';
import { consume, waitText } from '@/lib/ratelimit';

// POST /api/ai/transcribe (multipart: audio) → { text }
// Dự phòng cho trình duyệt không có nhận giọng nói sẵn (Firefox, một số bản iOS):
// gửi file ghi âm tới model Whisper của nhà cung cấp AI (Groq có gói miễn phí), nhận tiếng Việt.
const MAX_BYTES = 8 * 1024 * 1024;

export const POST = withAuth(async (req, { user }) => {
  const cfg = aiConfig();
  if (!cfg.apiKey) throw new ApiError(501, 'Chưa cấu hình AI_API_KEY nên không chuyển giọng nói thành chữ được.');
  // Khách trải nghiệm: ít lượt hơn, tính theo phiên + IP + tổng mọi khách trong ngày
  const DAY = 24 * 3600_000;
  const wait = await consume(user.guest
    ? [{ key: `stt:g:${user.sid}`, limit: 8, windowMs: DAY }, { key: `stt:gip:${clientIp(req).slice(0, 64)}`, limit: 15, windowMs: DAY },
       { key: 'stt:gall', limit: 300, windowMs: DAY }]
    : [{ key: `stt:${user.uid}`, limit: 40, windowMs: 3600_000 }]);
  if (wait && user.guest) throw new ApiError(402, 'Đã hết lượt trải nghiệm ghi âm.');
  if (wait) throw new ApiError(429, `Đã ghi âm quá nhiều lần, thử lại sau ${waitText(wait)}.`);

  const form = await req.formData().catch(() => null);
  const audio = form?.get('audio');
  if (!(audio instanceof Blob) || !audio.size) throw new ApiError(400, 'Không nhận được bản ghi âm.');
  if (audio.size > MAX_BYTES) throw new ApiError(413, 'Bản ghi âm quá dài, hãy nói ngắn hơn.');

  // Tên món làm gợi ý để Whisper viết đúng tên món của quán
  const menu = await query<RowDataPacket>('SELECT name FROM menu_items ORDER BY id LIMIT 80').catch(() => []);
  const prompt = ('Đơn hàng: ' + menu.map((r) => String(r.name)).join(', ')).slice(0, 800);

  const body = new FormData();
  body.append('file', audio, 'order.' + (audio.type.includes('mp4') ? 'mp4' : audio.type.includes('ogg') ? 'ogg' : 'webm'));
  body.append('model', process.env.AI_STT_MODEL || 'whisper-large-v3');
  body.append('language', 'vi');
  body.append('prompt', prompt);
  body.append('response_format', 'verbose_json'); // có điểm tin cậy từng đoạn để lọc tiếng ồn
  body.append('temperature', '0');

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30_000);
  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl}/audio/transcriptions`, { method: 'POST', headers: { Authorization: `Bearer ${cfg.apiKey}` }, body, signal: ctrl.signal });
  } catch (e) {
    throw new ApiError(504, (e as Error).name === 'AbortError' ? 'Chuyển giọng nói quá lâu, thử lại sau.' : 'Không kết nối được tới dịch vụ AI.');
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    console.error('STT error', res.status, (await res.text().catch(() => '')).slice(0, 300));
    if (res.status === 404) throw new ApiError(501, 'Nhà cung cấp AI hiện tại không hỗ trợ chuyển giọng nói (cần Groq hoặc OpenAI).');
    if (res.status === 429) throw new ApiError(429, 'Dịch vụ AI đang bận, thử lại sau ít phút.');
    throw new ApiError(502, 'Không chuyển được giọng nói thành chữ.');
  }
  const json = await res.json() as { text?: string; segments?: Segment[] };
  return NextResponse.json(cleanSegments(json));
}, { audit: false });

interface Segment { text: string; avg_logprob?: number; no_speech_prob?: number; compression_ratio?: number }

// Whisper hay "bịa" câu cuối video khi chỉ nghe thấy tiếng ồn (mưa, gió)
const HALLUCINATION = /(?:đăng ký kênh|subscribe|cảm ơn các bạn đã (?:xem|theo dõi|lắng nghe)|hẹn gặp lại các bạn|like và share|bấm chuông|ghiền mì gõ|vietsub|phụ đề|thuyết minh|amara\.org)/iu;

/** Bỏ đoạn chỉ có tiếng ồn / bịa, đánh dấu đoạn nghe kém chắc chắn. */
function cleanSegments(json: { text?: string; segments?: Segment[] }): { text: string; unclear: string[] } {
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
