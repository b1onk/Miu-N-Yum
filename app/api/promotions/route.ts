import { NextResponse } from 'next/server';
import { execute, query, type RowDataPacket } from '@/lib/db';
import { nowLocal, readJson, withAuth } from '@/lib/api';
import { safe } from '@/lib/analytics';
import { PROMO_COLS, readPromo, rowToPromo } from '@/lib/promotions-db';

// Danh sách khuyến mãi + số đơn đã dùng, tổng tiền đã giảm. now: giờ máy chủ để giao diện tính trạng thái cho khớp.
export const GET = withAuth(async () => {
  const [rows, used] = await Promise.all([
    query<RowDataPacket>('SELECT * FROM promotions ORDER BY active DESC, COALESCE(ends_at, \'9999-12-31\') DESC, id DESC'),
    safe(() => query<RowDataPacket>(
      `SELECT promo_id, COUNT(*) AS n, SUM(promo_amount) AS off FROM orders
        WHERE promo_id IS NOT NULL AND status <> 'cancelled' GROUP BY promo_id`), [] as RowDataPacket[]),
  ]);
  const stat = new Map(used.map((u) => [Number(u.promo_id), u]));
  return NextResponse.json({
    now: nowLocal(),
    promotions: rows.map((r) => {
      const s = stat.get(Number(r.id));
      return { ...rowToPromo(r), used_orders: s ? Number(s.n) : 0, used_amount: s ? Number(s.off) : 0 };
    }),
  });
});

export const POST = withAuth(async (req, { audit }) => {
  const values = readPromo(await readJson(req));
  const res = await execute(`INSERT INTO promotions (${PROMO_COLS.join(', ')}) VALUES (?)`, [values]);
  audit({ id: res.insertId, values });
  return NextResponse.json({ id: res.insertId }, { status: 201 });
}, { owner: true });
