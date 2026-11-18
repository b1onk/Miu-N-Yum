import { NextResponse } from 'next/server';
import { execute } from '@/lib/db';
import { ApiError, idParam, withAuth } from '@/lib/api';

type Ctx = { params: Promise<{ id: string }> };

export const DELETE = withAuth<Ctx>(async (_req, { params }) => {
  const id = await idParam(params);
  const res = await execute('DELETE FROM stock_imports WHERE id = ?', [id]);
  if (!res.affectedRows) throw new ApiError(404, 'Không tìm thấy phiếu nhập.');
  return NextResponse.json({ ok: true });
});
