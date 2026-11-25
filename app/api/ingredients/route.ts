import { NextResponse } from 'next/server';
import { execute } from '@/lib/db';
import { stockRows } from '@/lib/stock';
import { ApiError, readJson, str, withAuth } from '@/lib/api';

// Danh sách nguyên liệu kèm tồn kho, mức báo sắp hết và tổng tiền đã nhập
export const GET = withAuth(async () => {
  return NextResponse.json(await stockRows());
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
