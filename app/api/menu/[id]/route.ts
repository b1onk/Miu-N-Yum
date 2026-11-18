import { NextResponse } from 'next/server';
import { execute } from '@/lib/db';
import { ApiError, idParam, int, readJson, str, withAuth } from '@/lib/api';

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = withAuth<Ctx>(async (req, { params }) => {
  const id = await idParam(params);
  const body = await readJson(req);
  const name = str(body.name, 'Tên món', { required: true });
  const price = int(body.price, 'Giá món');
  const res = await execute('UPDATE menu_items SET name = ?, price = ? WHERE id = ?', [name, price, id]);
  if (!res.affectedRows) throw new ApiError(404, 'Không tìm thấy món.');
  return NextResponse.json({ id, name, price });
});

export const DELETE = withAuth<Ctx>(async (_req, { params }) => {
  const id = await idParam(params);
  const res = await execute('DELETE FROM menu_items WHERE id = ?', [id]);
  if (!res.affectedRows) throw new ApiError(404, 'Không tìm thấy món.');
  return NextResponse.json({ ok: true });
});
