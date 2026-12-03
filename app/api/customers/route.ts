import { NextResponse } from 'next/server';
import { execute, query, type RowDataPacket } from '@/lib/db';
import { assertCreditLimit, int, readJson, str, withAuth } from '@/lib/api';
import { applyRewards } from '@/lib/rewards';
import { safe } from '@/lib/analytics';

export const GET = withAuth(async () => {
  const [rows, fb] = await Promise.all([
    query<RowDataPacket>('SELECT id, name, balance, pending, created_at FROM customers ORDER BY id DESC'),
    safe(() => query<RowDataPacket>(
      `SELECT customer_id, AVG(rating) AS avg, COUNT(*) AS n FROM feedback
        WHERE customer_id IS NOT NULL GROUP BY customer_id`), [] as RowDataPacket[]),
  ]);
  const map = new Map(fb.map((r) => [Number(r.customer_id), r]));
  return NextResponse.json(rows.map((c) => {
    const f = map.get(c.id);
    return { ...c, avg_rating: f ? Math.round(Number(f.avg) * 10) / 10 : null, feedback_count: f ? Number(f.n) : 0 };
  }));
});

export const POST = withAuth(async (req, { user, audit }) => {
  const body = await readJson(req);
  const name = str(body.name, 'Tên khách hàng', { required: true });
  const initial = int(body.initialAmount, 'Số tiền');
  await assertCreditLimit(user, initial);
  const r = applyRewards(initial, 0);
  const res = await execute('INSERT INTO customers (name, balance, pending) VALUES (?, ?, ?)', [name, r.balance, r.pending]);
  audit({ id: res.insertId, name, initial });
  return NextResponse.json({ id: res.insertId, name, ...r }, { status: 201 });
});
