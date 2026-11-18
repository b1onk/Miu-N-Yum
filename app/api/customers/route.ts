import { NextResponse } from 'next/server';
import { execute, query, type RowDataPacket } from '@/lib/db';
import { int, readJson, str, withAuth } from '@/lib/api';
import { applyRewards } from '@/lib/rewards';

export const GET = withAuth(async () => {
  const rows = await query<RowDataPacket>('SELECT id, name, balance, pending, created_at FROM customers ORDER BY id DESC');
  return NextResponse.json(rows);
});

export const POST = withAuth(async (req) => {
  const body = await readJson(req);
  const name = str(body.name, 'Tên khách hàng', { required: true });
  const r = applyRewards(int(body.initialAmount, 'Số tiền'), 0);
  const res = await execute('INSERT INTO customers (name, balance, pending) VALUES (?, ?, ?)', [name, r.balance, r.pending]);
  return NextResponse.json({ id: res.insertId, name, ...r }, { status: 201 });
});
