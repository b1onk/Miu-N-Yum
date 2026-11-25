import { NextResponse } from 'next/server';
import { execute, query, type RowDataPacket } from '@/lib/db';
import { ApiError, idParam, readJson, withAuth } from '@/lib/api';

type Ctx = { params: Promise<{ id: string }> };

// POST { quantity } → kiểm kho: số lượng thực tế đang có, tồn kho tính tiếp từ mốc này
export const POST = withAuth<Ctx>(async (req, { params, audit }) => {
  const id = await idParam(params);
  const body = await readJson(req);
  const qty = Math.round(Number(body.quantity) * 1000) / 1000;
  if (body.quantity === '' || body.quantity == null || !Number.isFinite(qty) || qty < 0 || qty > 1e9) throw new ApiError(400, 'Số lượng không hợp lệ.');
  const [before] = await query<RowDataPacket>('SELECT name, counted_qty, counted_at FROM ingredients WHERE id = ?', [id]);
  if (!before) throw new ApiError(404, 'Không tìm thấy nguyên liệu.');
  await execute('UPDATE ingredients SET counted_qty = ?, counted_at = NOW() WHERE id = ?', [qty, id]);
  audit({ before, counted: qty });
  return NextResponse.json({ id, quantity: qty });
});
