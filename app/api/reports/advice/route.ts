import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';
import { adviceReport } from '@/lib/advisor';

// GET /api/reports/advice — lời khuyên theo tuần / tháng / quý hiện tại
export const GET = withAuth(async () => NextResponse.json(await adviceReport()));
