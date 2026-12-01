import { NextResponse } from 'next/server';
import { dateRange, withAuth } from '@/lib/api';
import { analytics } from '@/lib/analytics';

// GET /api/reports/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD — phân tích tài chính, món, feedback, định lượng
export const GET = withAuth(async (req) => {
  const { from, to } = dateRange(new URL(req.url));
  return NextResponse.json(await analytics(from, to, { deep: true }));
});
