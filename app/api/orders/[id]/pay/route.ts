import { NextResponse } from 'next/server';
import { query, transaction, type RowDataPacket } from '@/lib/db';
import { ApiError, idParam, int, readJson, withAuth } from '@/lib/api';
import { applyTransfer } from '@/lib/orders';

type Ctx = { params: Promise<{ id: string }> };

async function payState(id: number) {
  const [o] = await query<RowDataPacket>('SELECT id, customer_name, status, total, paid_amount, paid_at, paid_method FROM orders WHERE id = ?', [id]);
  if (!o) throw new ApiError(404, 'Không tìm thấy đơn.');
  // Giao dịch 7 ngày qua chưa gắn đơn nào, đúng số tiền còn thiếu
  const due = Math.max(0, Number(o.total) - Number(o.paid_amount));
  const transfers = o.paid_at ? [] : await query<RowDataPacket>(
    `SELECT id, amount, content, transferred_at FROM bank_transfers
      WHERE order_id IS NULL AND amount = ? AND transferred_at >= DATE_SUB(NOW(), INTERVAL 7 DAY) ORDER BY id DESC LIMIT 5`, [due]);
  return { ...o, due, transfers };
}

export const GET = withAuth<Ctx>(async (_req, { params }) => NextResponse.json(await payState(await idParam(params))));

// POST { method: 'cash' | 'bank', transferId? } → đánh dấu đã trả
export const POST = withAuth<Ctx>(async (req, { params, audit }) => {
  const id = await idParam(params);
  const body = await readJson(req);
  const method = body.method;
  if (method !== 'cash' && method !== 'bank') throw new ApiError(400, 'Cách thanh toán không hợp lệ.');
  const transferId = body.transferId == null ? 0 : int(body.transferId, 'Giao dịch', { min: 1 });
  await transaction(async (conn) => {
    const [[o]] = await conn.query<RowDataPacket[]>('SELECT status, total, paid_at FROM orders WHERE id = ? FOR UPDATE', [id]);
    if (!o) throw new ApiError(404, 'Không tìm thấy đơn.');
    if (o.status === 'cancelled') throw new ApiError(409, 'Đơn đã huỷ.');
    if (o.paid_at) throw new ApiError(409, 'Đơn này đã được đánh dấu trả tiền.');
    if (transferId) {
      const [[t]] = await conn.query<RowDataPacket[]>('SELECT amount FROM bank_transfers WHERE id = ? AND order_id IS NULL FOR UPDATE', [transferId]);
      if (!t || !(await applyTransfer(conn, transferId, id, Number(t.amount)))) throw new ApiError(409, 'Giao dịch đã gắn với đơn khác.');
    } else {
      await conn.query('UPDATE orders SET paid_at = NOW(), paid_method = ?, paid_amount = GREATEST(paid_amount, total) WHERE id = ?', [method, id]);
    }
  });
  audit({ id, method, transferId });
  return NextResponse.json(await payState(id));
});

// DELETE → bỏ đánh dấu đã trả (bấm nhầm)
export const DELETE = withAuth<Ctx>(async (_req, { params, audit }) => {
  const id = await idParam(params);
  await transaction(async (conn) => {
    const [[o]] = await conn.query<RowDataPacket[]>('SELECT paid_amount, paid_method, paid_at FROM orders WHERE id = ? FOR UPDATE', [id]);
    if (!o) throw new ApiError(404, 'Không tìm thấy đơn.');
    await conn.query('UPDATE bank_transfers SET order_id = NULL WHERE order_id = ?', [id]);
    await conn.query("UPDATE orders SET paid_at = NULL, paid_method = '', paid_amount = 0 WHERE id = ?", [id]);
    audit({ id, before: o });
  });
  return NextResponse.json(await payState(id));
});
