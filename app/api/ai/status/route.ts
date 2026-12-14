import { NextResponse } from 'next/server';
import { rateIp, withAuth } from '@/lib/api';
import { aiConfig, aiReady } from '@/lib/ai';
import { GUEST_AI, exhausted, guestQuota } from '@/lib/guest/quota';

// GET /api/ai/status — đã cấu hình AI chưa (không trả về key)
// Tài khoản trải nghiệm: kèm hạn mức token còn lại (guest.left = 0 → hiện guest.message)
export const GET = withAuth(async (req, { user }) => {
  const c = aiConfig();
  const guest = user.guest ? { ...(await guestQuota(user.sid, rateIp(req))), max_question: GUEST_AI.maxQuestion, message: exhausted() } : undefined;
  // Nhà cung cấp và model AI chỉ chủ quán cần biết; nhân viên và khách chỉ cần biết AI đã bật chưa
  if (user.role !== 'owner') return NextResponse.json({ configured: aiReady(c), guest });
  const main = c.apiKey ? { model: c.model, provider: new URL(c.baseUrl).hostname } : c.backup && { model: c.backup.model, provider: new URL(c.backup.baseUrl).hostname };
  return NextResponse.json({
    configured: aiReady(c), ...main,
    backup: c.apiKey && c.backup ? { model: c.backup.model, provider: new URL(c.backup.baseUrl).hostname } : null,
    guest,
  });
});
