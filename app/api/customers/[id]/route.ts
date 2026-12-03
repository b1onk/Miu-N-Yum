import { NextResponse } from 'next/server';
import { execute, query, transaction, type RowDataPacket } from '@/lib/db';
import { ApiError, assertCreditLimit, idParam, int, readJson, str, withAuth } from '@/lib/api';
import { applyRewards } from '@/lib/rewards';

type Ctx = { params: Promise<{ id: string }> };

// action: rename | addMoney | redeem
export const PATCH = withAuth<Ctx>(async (req, { params, user, audit }) => {
  const id = await idParam(params);
  const body = await readJson(req);
  return transaction(async (conn) => {
    const [[c]] = await conn.query<RowDataPacket[]>('SELECT * FROM customers WHERE id = ? FOR UPDATE', [id]);
    if (!c) throw new ApiError(404, 'Không tìm thấy khách hàng.');
    let { name, balance, pending } = c as { name: string; balance: number; pending: number };
    let redeemed = 0;

    switch (body.action) {
      case 'rename':
        name = str(body.name, 'Tên khách hàng', { required: true });
        break;
      case 'addMoney': {
        const amount = int(body.amount, 'Số tiền', { min: 1 });
        await assertCreditLimit(user, amount);
        ({ balance, pending } = applyRewards(Number(balance) + amount, Number(pending)));
        break;
      }
      case 'redeem':
        if (pending < 1) throw new ApiError(400, 'Khách chưa đủ điều kiện đổi quà.');
        redeemed = pending;
        pending = 0;
        break;
      default:
        throw new ApiError(400, 'Thao tác không hợp lệ.');
    }
    await conn.query('UPDATE customers SET name = ?, balance = ?, pending = ? WHERE id = ?', [name, balance, pending, id]);
    audit({ action: body.action, redeemed, before: { name: c.name, balance: c.balance, pending: c.pending }, after: { name, balance, pending } });
    return NextResponse.json({ id, name, balance, pending, redeemed });
  });
});

export const DELETE = withAuth<Ctx>(async (_req, { params, audit }) => {
  const id = await idParam(params);
  audit({ deleted: await query<RowDataPacket>('SELECT * FROM customers WHERE id = ?', [id]) });
  const res = await execute('DELETE FROM customers WHERE id = ?', [id]);
  if (!res.affectedRows) throw new ApiError(404, 'Không tìm thấy khách hàng.');
  return NextResponse.json({ ok: true });
}, { owner: true });
