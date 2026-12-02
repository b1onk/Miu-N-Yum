import { NextResponse } from 'next/server';
import { clientIp, withAuth } from '@/lib/api';
import { aiConfig } from '@/lib/ai';
import { GUEST_AI, guestQuota } from '@/lib/guest/quota';

// GET /api/ai/status — đã cấu hình AI chưa (không trả về key)
// Tài khoản trải nghiệm: kèm hạn mức token còn lại (guest.left = 0 → "Đã hết lượt trải nghiệm")
export const GET = withAuth(async (req, { user }) => {
  const c = aiConfig();
  const guest = user.guest ? { ...(await guestQuota(user.sid, clientIp(req))), max_question: GUEST_AI.maxQuestion } : undefined;
  return NextResponse.json({ configured: !!c.apiKey, model: c.model, provider: new URL(c.baseUrl).hostname, guest });
});
