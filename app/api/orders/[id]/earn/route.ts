import { NextResponse } from 'next/server';
import { transaction } from '@/lib/db';
import { ApiError, idParam, withAuth } from '@/lib/api';
import { earnPoints } from '@/lib/orders';

type Ctx = { params: Promise<{ id: string }> };

export const POST = withAuth<Ctx>(async (_req, { params }) => {
  const id = await idParam(params);
  const earned = await transaction((conn) => earnPoints(conn, id));
  if (!earned) throw new ApiError(400, 'Đơn này đã tích điểm hoặc không hợp lệ.');
  return NextResponse.json(earned);
});
