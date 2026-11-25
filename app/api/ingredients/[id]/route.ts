import { NextResponse } from 'next/server';
import { execute, query, type RowDataPacket } from '@/lib/db';
import { ApiError, idParam, readJson, str, withAuth } from '@/lib/api';

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = withAuth<Ctx>(async (req, { params }) => {
  const id = await idParam(params);
  const body = await readJson(req);
  const name = str(body.name, 'Tên nguyên liệu', { required: true });
  const unit = str(body.unit, 'Đơn vị', { max: 20 }) || 'kg';
  try {
    const res = await execute('UPDATE ingredients SET name = ?, unit = ? WHERE id = ?', [name, unit, id]);
    if (!res.affectedRows) throw new ApiError(404, 'Không tìm thấy nguyên liệu.');
  } catch (err) {
    if ((err as { code?: string }).code === 'ER_DUP_ENTRY') throw new ApiError(409, 'Tên nguyên liệu bị trùng.');
    throw err;
  }
  return NextResponse.json({ id, name, unit });
}, { owner: true });

export const DELETE = withAuth<Ctx>(async (_req, { params, audit }) => {
  const id = await idParam(params);
  const [used] = await query<RowDataPacket>('SELECT COUNT(*) AS n FROM stock_imports WHERE ingredient_id = ?', [id]);
  if (Number(used.n) > 0) throw new ApiError(409, 'Nguyên liệu đã có phiếu nhập, hãy xoá các phiếu nhập trước.');
  audit({ deleted: await query<RowDataPacket>('SELECT * FROM ingredients WHERE id = ?', [id]) });
  const res = await execute('DELETE FROM ingredients WHERE id = ?', [id]);
  if (!res.affectedRows) throw new ApiError(404, 'Không tìm thấy nguyên liệu.');
  return NextResponse.json({ ok: true });
}, { owner: true });
