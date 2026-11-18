import { NextResponse } from 'next/server';
import { dateRange, withAuth } from '@/lib/api';
import { revenueReport } from '@/lib/reports';

// GET /api/reports/revenue?from=YYYY-MM-DD&to=YYYY-MM-DD
export const GET = withAuth(async (req) => {
  const { from, to } = dateRange(new URL(req.url));
  return NextResponse.json(await revenueReport(from, to));
});
