import { NextResponse } from 'next/server';
import type { ResultSetHeader } from 'mysql2';
import { transaction, type RowDataPacket } from '@/lib/db';
import { ApiError, dateRange, decimal, int, isDate, readJson, str, todayLocal, withAuth } from '@/lib/api';
import { importSummary } from '@/lib/reports';

// GET /api/imports?from=&to=&ingredientId= → phiếu nhập + tổng tiền nhập kho trong khoảng ngày
export const GET = withAuth(async (req) => {
  const url = new URL(req.url);
  const { from, to } = dateRange(url);
  const ing = Number(url.searchParams.get('ingredientId')) || undefined;
  return NextResponse.json(await importSummary(from, to, ing));
});

// Tạo phiếu nhập. Có thể chọn nguyên liệu có sẵn (ingredientId) hoặc nhập tên mới (ingredientName).
// Thành tiền = số lượng × đơn giá, hoặc nhập thẳng thành tiền (total) thì đơn giá tự tính.
export const POST = withAuth(async (req, { user, audit }) => {
  const body = await readJson(req);
  const quantity = decimal(body.quantity, 'Số lượng');
  const supplier = str(body.supplier, 'Nhà cung cấp', { max: 150 });
  const note = str(body.note, 'Ghi chú', { max: 300 });
  const date = str(body.date, 'Ngày nhập', { max: 10 }) || todayLocal();
  if (!isDate(date)) throw new ApiError(400, 'Ngày nhập không hợp lệ.');

  let total: number;
  let unitPrice: number;
  if (body.total !== undefined && body.total !== null && body.total !== '') {
    total = int(body.total, 'Thành tiền', { min: 1 });
    unitPrice = Math.round(total / quantity);
  } else {
    unitPrice = int(body.unitPrice, 'Đơn giá', { min: 1 });
    total = Math.round(quantity * unitPrice);
  }

  return transaction(async (conn) => {
    let ingredientId = Number(body.ingredientId) || 0;
    if (ingredientId) {
      const [[found]] = await conn.query<RowDataPacket[]>('SELECT id FROM ingredients WHERE id = ?', [ingredientId]);
      if (!found) throw new ApiError(400, 'Nguyên liệu không tồn tại.');
    } else {
      const name = str(body.ingredientName, 'Tên nguyên liệu', { required: true });
      const unit = str(body.unit, 'Đơn vị', { max: 20 }) || 'kg';
      const [[found]] = await conn.query<RowDataPacket[]>('SELECT id FROM ingredients WHERE name = ?', [name]);
      if (found) ingredientId = found.id;
      else {
        const [res] = await conn.query<ResultSetHeader>('INSERT INTO ingredients (name, unit) VALUES (?, ?)', [name, unit]);
        ingredientId = res.insertId;
      }
    }
    const [res] = await conn.query<ResultSetHeader>(
      `INSERT INTO stock_imports (ingredient_id, quantity, unit_price, total, supplier, note, imported_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [ingredientId, quantity, unitPrice, total, supplier, note, date, user.uid]);
    audit({ id: res.insertId, ingredientId, quantity, total, supplier });
    return NextResponse.json({ id: res.insertId, total }, { status: 201 });
  });
});
