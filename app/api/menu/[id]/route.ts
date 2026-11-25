import { NextResponse } from 'next/server';
import { execute, query, type RowDataPacket } from '@/lib/db';
import { ApiError, idParam, int, readJson, str, withAuth } from '@/lib/api';

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = withAuth<Ctx>(async (req, { params, audit }) => {
  const id = await idParam(params);
  const body = await readJson(req);
  const name = str(body.name, 'Tên món', { required: true });
  const price = int(body.price, 'Giá món');
  audit({ before: await query<RowDataPacket>('SELECT name, price FROM menu_items WHERE id = ?', [id]), after: { name, price } });
  const res = await execute('UPDATE menu_items SET name = ?, price = ? WHERE id = ?', [name, price, id]);
  if (!res.affectedRows) throw new ApiError(404, 'Không tìm thấy món.');
  return NextResponse.json({ id, name, price });
}, { owner: true });

export const DELETE = withAuth<Ctx>(async (_req, { params, audit }) => {
  const id = await idParam(params);
  audit({ deleted: await query<RowDataPacket>('SELECT * FROM menu_items WHERE id = ?', [id]) });
  const res = await execute('DELETE FROM menu_items WHERE id = ?', [id]);
  if (!res.affectedRows) throw new ApiError(404, 'Không tìm thấy món.');
  return NextResponse.json({ ok: true });
}, { owner: true });
