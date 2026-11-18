import { NextResponse } from 'next/server';
import { transaction, type RowDataPacket } from '@/lib/db';
import { ApiError, idParam, withAuth } from '@/lib/api';
import { revertRewards } from '@/lib/rewards';

type Ctx = { params: Promise<{ id: string }> };

// DELETE /api/orders/:id?revert=1 → xoá đơn, có thể trừ lại điểm đã cộng
export const DELETE = withAuth<Ctx>(async (req, { params }) => {
  const id = await idParam(params);
  const revert = new URL(req.url).searchParams.get('revert') === '1';
  return transaction(async (conn) => {
    const [[o]] = await conn.query<RowDataPacket[]>('SELECT * FROM orders WHERE id = ? FOR UPDATE', [id]);
    if (!o) throw new ApiError(404, 'Không tìm thấy đơn.');
    let reverted = false;
    if (revert && Number(o.points_added) > 0 && o.customer_id) {
      const [[c]] = await conn.query<RowDataPacket[]>('SELECT * FROM customers WHERE id = ? FOR UPDATE', [o.customer_id]);
      if (c) {
        const r = revertRewards(Number(c.balance), Number(c.pending), Number(o.points_added));
        await conn.query('UPDATE customers SET balance = ?, pending = ? WHERE id = ?', [r.balance, r.pending, c.id]);
        reverted = true;
      }
    }
    await conn.query('DELETE FROM orders WHERE id = ?', [id]);
    return NextResponse.json({ ok: true, reverted });
  });
});
