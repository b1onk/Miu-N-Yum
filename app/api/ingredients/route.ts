import { NextResponse } from 'next/server';
import { execute, query, type RowDataPacket } from '@/lib/db';
import { ApiError, readJson, str, withAuth } from '@/lib/api';

// Danh sách nguyên liệu kèm tổng số lượng và tổng tiền đã nhập từ trước tới nay
export const GET = withAuth(async () => {
  const rows = await query<RowDataPacket>(
    `SELECT i.id, i.name, i.unit,
            COALESCE(SUM(s.quantity), 0) AS total_qty,
            COALESCE(SUM(s.total), 0) AS total_cost
       FROM ingredients i
       LEFT JOIN stock_imports s ON s.ingredient_id = i.id
      GROUP BY i.id
      ORDER BY i.name`);
  return NextResponse.json(rows.map((r) => ({ ...r, total_qty: Number(r.total_qty), total_cost: Number(r.total_cost) })));
});

export const POST = withAuth(async (req) => {
  const body = await readJson(req);
  const name = str(body.name, 'Tên nguyên liệu', { required: true });
  const unit = str(body.unit, 'Đơn vị', { max: 20 }) || 'kg';
  try {
    const res = await execute('INSERT INTO ingredients (name, unit) VALUES (?, ?)', [name, unit]);
    return NextResponse.json({ id: res.insertId, name, unit }, { status: 201 });
  } catch (err) {
    if ((err as { code?: string }).code === 'ER_DUP_ENTRY') throw new ApiError(409, 'Nguyên liệu này đã có.');
    throw err;
  }
});
