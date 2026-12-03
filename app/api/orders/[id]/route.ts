import { NextResponse } from 'next/server';
import { query, transaction, type PoolConnection, type RowDataPacket } from '@/lib/db';
import { ApiError, assertStaffOrder, idParam, readJson, withAuth } from '@/lib/api';
import { adjustPoints, earnPoints, insertLines, promoCols, readOrder, takeBackPoints } from '@/lib/orders';
import { isStatus, pointsBase } from '@/lib/order-status';

type Ctx = { params: Promise<{ id: string }> };

async function lockOrder(conn: PoolConnection, id: number) {
  const [[o]] = await conn.query<RowDataPacket[]>('SELECT * FROM orders WHERE id = ? FOR UPDATE', [id]);
  if (!o) throw new ApiError(404, 'Không tìm thấy đơn.');
  return o;
}
const linesOf = async (conn: PoolConnection, id: number) =>
  (await conn.query<RowDataPacket[]>('SELECT name, price, qty, size FROM order_items WHERE order_id = ?', [id]))[0];

export const GET = withAuth<Ctx>(async (_req, { params }) => {
  const id = await idParam(params);
  const [o] = await query<RowDataPacket>('SELECT * FROM orders WHERE id = ?', [id]);
  if (!o) throw new ApiError(404, 'Không tìm thấy đơn.');
  const items = await query<RowDataPacket>('SELECT id, menu_item_id, name, price, qty, size FROM order_items WHERE order_id = ? ORDER BY id', [id]);
  return NextResponse.json({ ...o, items });
});

// PATCH { status } → chuyển trạng thái. Huỷ đơn thì tự trừ lại điểm đã cộng.
export const PATCH = withAuth<Ctx>(async (req, { params, audit }) => {
  const id = await idParam(params);
  const { status } = await readJson(req);
  if (!isStatus(status)) throw new ApiError(400, 'Trạng thái không hợp lệ.');
  return transaction(async (conn) => {
    const o = await lockOrder(conn, id);
    let giftAlreadyTaken = 0;
    if (status === 'cancelled' && o.status !== 'cancelled') {
      giftAlreadyTaken = await takeBackPoints(conn, o);
      // Phần khách đã đổi quà thì giữ lại trên đơn, để mở lại đơn không được cộng lần nữa
      await conn.query('UPDATE orders SET points_added = ? WHERE id = ?', [giftAlreadyTaken, id]);
    }
    await conn.query('UPDATE orders SET status = ? WHERE id = ?', [status, id]);
    audit({ id, from: o.status, to: status, giftAlreadyTaken });
    return NextResponse.json({ id, status, giftAlreadyTaken });
  });
});

// PUT → sửa nội dung đơn. Điểm và tình trạng trả tiền được tính lại.
export const PUT = withAuth<Ctx>(async (req, { params, user, audit }) => {
  const id = await idParam(params);
  const body = await readJson(req);
  return transaction(async (conn) => {
    const before = await lockOrder(conn, id);
    if (before.status === 'cancelled') throw new ApiError(409, 'Đơn đã huỷ. Hãy mở lại đơn trước khi sửa.');
    const items = await linesOf(conn, id);
    const o = await readOrder(conn, body, id);
    assertStaffOrder(user.role, o);
    await conn.query(
      `UPDATE orders SET customer_name = ?, phone = ?, address = ?, items_total = ?, custom_amount = ?, custom_note = ?,
              ship_fee = ?, discount = ?, total = ?, promo_id = ?, promo_name = ?, promo_kind = ?, promo_amount = ?,
              paid_at = IF(paid_amount >= ? AND (paid_amount > 0 OR paid_at IS NOT NULL), COALESCE(paid_at, NOW()), NULL) WHERE id = ?`,
      [o.name, o.phone, o.address, o.itemsTotal, o.custom, o.customNote, o.ship, o.discount, o.total, ...promoCols(o.promo), o.total, id]);
    await conn.query('DELETE FROM order_items WHERE order_id = ?', [id]);
    await insertLines(conn, id, o.lines);
    let earned = null;
    if (Number(before.points_added) > 0) await adjustPoints(conn, before, o.name, pointsBase(o.total, o.ship));
    else if (body.earn === true) earned = await earnPoints(conn, id);
    audit({ id, before, items, after: o });
    return NextResponse.json({ id, total: o.total, earned });
  });
});

// DELETE /api/orders/:id?revert=1 → xoá đơn, có thể trừ lại điểm đã cộng
export const DELETE = withAuth<Ctx>(async (req, { params, audit }) => {
  const id = await idParam(params);
  const revert = new URL(req.url).searchParams.get('revert') === '1';
  return transaction(async (conn) => {
    const o = await lockOrder(conn, id);
    const items = await linesOf(conn, id);
    // Đơn đã huỷ thì điểm đã được trừ lúc huỷ
    const reverted = revert && o.status !== 'cancelled' && Number(o.points_added) > 0 && !!o.customer_id;
    const giftAlreadyTaken = reverted ? await takeBackPoints(conn, o) : 0; // số tiền không trừ lại được vì khách đã đổi quà
    await conn.query('UPDATE bank_transfers SET order_id = NULL WHERE order_id = ?', [id]);
    await conn.query('DELETE FROM orders WHERE id = ?', [id]);
    audit({ deleted: o, items, revert, reverted, giftAlreadyTaken }); // xoá rồi vẫn tra lại được đầy đủ đơn
    return NextResponse.json({ ok: true, reverted });
  });
}, { owner: true });
