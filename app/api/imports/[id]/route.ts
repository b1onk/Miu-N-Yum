import { NextResponse } from 'next/server';
import { execute, query, type RowDataPacket } from '@/lib/db';
import { ApiError, idParam, withAuth } from '@/lib/api';

type Ctx = { params: Promise<{ id: string }> };

export const DELETE = withAuth<Ctx>(async (_req, { params, audit }) => {
  const id = await idParam(params);
  audit({ deleted: await query<RowDataPacket>('SELECT * FROM stock_imports WHERE id = ?', [id]) });
  const res = await execute('DELETE FROM stock_imports WHERE id = ?', [id]);
  if (!res.affectedRows) throw new ApiError(404, 'Không tìm thấy phiếu nhập.');
  return NextResponse.json({ ok: true });
}, { owner: true });
