import { NextResponse } from 'next/server';
import { execute, query, type RowDataPacket } from '@/lib/db';
import { int, optInt, readJson, str, withAuth } from '@/lib/api';
import { costBook, safe } from '@/lib/analytics';

// Kèm điểm feedback và giá vốn 1 phần theo định lượng (để hiện trong Thực đơn)
export const GET = withAuth(async () => {
  const [rows, ratings, book] = await Promise.all([
    query<RowDataPacket>('SELECT id, name, price, price_small, price_large FROM menu_items ORDER BY name'),
    safe(() => query<RowDataPacket>(
      `SELECT menu_item_id, AVG(rating) AS avg, COUNT(*) AS n FROM feedback
        WHERE menu_item_id IS NOT NULL GROUP BY menu_item_id`), [] as RowDataPacket[]),
    costBook(),
  ]);
  const rate = new Map(ratings.map((r) => [Number(r.menu_item_id), r]));
  return NextResponse.json(rows.map((m) => {
    const r = rate.get(m.id);
    return {
      ...m,
      avg_rating: r ? Math.round(Number(r.avg) * 10) / 10 : null,
      feedback_count: r ? Number(r.n) : 0,
      unit_cost: book.dishCost.get(m.id) ?? 0,
      recipe_count: book.recipes.get(m.id)?.length ?? 0,
    };
  }));
});

export const POST = withAuth(async (req) => {
  const body = await readJson(req);
  const name = str(body.name, 'Tên món', { required: true });
  const price = int(body.price, 'Giá món');
  const small = optInt(body.price_small, 'Giá size nhỏ');
  const large = optInt(body.price_large, 'Giá size to');
  const res = await execute('INSERT INTO menu_items (name, price, price_small, price_large) VALUES (?, ?, ?, ?)', [name, price, small, large]);
  return NextResponse.json({ id: res.insertId, name, price, price_small: small, price_large: large }, { status: 201 });
}, { owner: true });
