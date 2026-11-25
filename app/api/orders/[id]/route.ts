import { NextResponse } from 'next/server';
import { transaction, type RowDataPacket } from '@/lib/db';
import { ApiError, idParam, withAuth } from '@/lib/api';
import { revertRewards } from '@/lib/rewards';
import { THRESHOLD } from '@/lib/types';

type Ctx = { params: Promise<{ id: string }> };

// DELETE /api/orders/:id?revert=1 → xoá đơn, có thể trừ lại điểm đã cộng
export const DELETE = withAuth<Ctx>(async (req, { params, audit }) => {
  const id = await idParam(params);
  const revert = new URL(req.url).searchParams.get('revert') === '1';
  return transaction(async (conn) => {
    const [[o]] = await conn.query<RowDataPacket[]>('SELECT * FROM orders WHERE id = ? FOR UPDATE', [id]);
    if (!o) throw new ApiError(404, 'Không tìm thấy đơn.');
    const [items] = await conn.query<RowDataPacket[]>('SELECT name, price, qty, size FROM order_items WHERE order_id = ?', [id]);
    let reverted = false;
    let giftAlreadyTaken = 0; // số tiền không trừ lại được vì khách đã đổi quà
    if (revert && Number(o.points_added) > 0 && o.customer_id) {
      const [[c]] = await conn.query<RowDataPacket[]>('SELECT * FROM customers WHERE id = ? FOR UPDATE', [o.customer_id]);
      if (c) {
        giftAlreadyTaken = Math.max(0, Number(o.points_added) - (Number(c.pending) * THRESHOLD + Number(c.balance)));
        const r = revertRewards(Number(c.balance), Number(c.pending), Number(o.points_added));
        await conn.query('UPDATE customers SET balance = ?, pending = ? WHERE id = ?', [r.balance, r.pending, c.id]);
        reverted = true;
      }
    }
    await conn.query('DELETE FROM orders WHERE id = ?', [id]);
    audit({ deleted: o, items, revert, reverted, giftAlreadyTaken }); // xoá rồi vẫn tra lại được đầy đủ đơn
    return NextResponse.json({ ok: true, reverted });
  });
}, { owner: true });
