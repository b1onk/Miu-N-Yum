import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';
import { aiConfig } from '@/lib/ai';

// GET /api/ai/status — đã cấu hình AI chưa (không trả về key)
export const GET = withAuth(async () => {
  const c = aiConfig();
  return NextResponse.json({ configured: !!c.apiKey, model: c.model, provider: new URL(c.baseUrl).hostname });
});
