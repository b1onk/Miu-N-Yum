import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';
import { forecast } from '@/lib/forecast';

// GET /api/reports/forecast — dự báo doanh thu, số đơn, món và nguyên liệu
export const GET = withAuth(async () => NextResponse.json(await forecast()));
