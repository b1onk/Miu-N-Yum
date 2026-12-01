import { NextResponse } from 'next/server';
import { execute, query, type RowDataPacket } from '@/lib/db';
import { ApiError, idParam, readJson, withAuth } from '@/lib/api';
import { PROMO_COLS, readPromo } from '@/lib/promotions-db';

type Ctx = { params: Promise<{ id: string }> };

const before = async (id: number) => {
  const [row] = await query<RowDataPacket>('SELECT * FROM promotions WHERE id = ?', [id]);
  if (!row) throw new ApiError(404, 'Không tìm thấy khuyến mãi.');
  return row;
};

// PUT → sửa toàn bộ. Đơn đã áp giữ nguyên số tiền giảm cũ.
export const PUT = withAuth<Ctx>(async (req, { params, audit }) => {
  const id = await idParam(params);
  const values = readPromo(await readJson(req));
  audit({ before: await before(id), after: values });
  await execute(`UPDATE promotions SET ${PROMO_COLS.map((c) => c + ' = ?').join(', ')} WHERE id = ?`, [...values, id]);
  return NextResponse.json({ id });
}, { owner: true });

// PATCH { active } → bật / tắt nhanh
export const PATCH = withAuth<Ctx>(async (req, { params, audit }) => {
  const id = await idParam(params);
  const { active } = await readJson(req);
  if (typeof active !== 'boolean') throw new ApiError(400, 'Dữ liệu không hợp lệ.');
  await before(id);
  await execute('UPDATE promotions SET active = ? WHERE id = ?', [active ? 1 : 0, id]);
  audit({ id, active });
  return NextResponse.json({ id, active });
}, { owner: true });

// Xoá khuyến mãi: đơn đã áp vẫn giữ tên và số tiền giảm.
export const DELETE = withAuth<Ctx>(async (_req, { params, audit }) => {
  const id = await idParam(params);
  audit({ deleted: await before(id) });
  await execute('DELETE FROM promotions WHERE id = ?', [id]);
  return NextResponse.json({ ok: true });
}, { owner: true });
