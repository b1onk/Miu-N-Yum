import { NextResponse } from 'next/server';
import { clientIp, readJson, str, withAuth } from '@/lib/api';
import { ask } from '@/lib/ai';

// POST /api/ai/ask { question, history?: [{ role: 'user' | 'assistant', content }] }
export const POST = withAuth(async (req, { user }) => {
  const body = await readJson(req);
  const question = str(body.question, 'Câu hỏi', { required: true, max: 500 });
  const history = (Array.isArray(body.history) ? body.history : [])
    .filter((h): h is { role: 'user' | 'assistant'; content: string } =>
      !!h && typeof h === 'object' && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string')
    .slice(-6)
    // Chỉ dùng câu hỏi trước làm ngữ cảnh → cắt ngắn, tránh gửi body khổng lồ
    .map((h) => ({ role: h.role, content: h.content.slice(0, 500) }));
  const guest = user.guest ? { sid: user.sid, ip: clientIp(req) } : undefined;
  return NextResponse.json(await ask(user.uid, question, history, guest));
}, { audit: false });
