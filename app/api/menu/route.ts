import { NextResponse } from 'next/server';
import { execute, query, type RowDataPacket } from '@/lib/db';
import { int, readJson, str, withAuth } from '@/lib/api';

export const GET = withAuth(async () => {
  const rows = await query<RowDataPacket>('SELECT id, name, price FROM menu_items ORDER BY name');
  return NextResponse.json(rows);
});

export const POST = withAuth(async (req) => {
  const body = await readJson(req);
  const name = str(body.name, 'Tên món', { required: true });
  const price = int(body.price, 'Giá món');
  const res = await execute('INSERT INTO menu_items (name, price) VALUES (?, ?)', [name, price]);
  return NextResponse.json({ id: res.insertId, name, price }, { status: 201 });
});
