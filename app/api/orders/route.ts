import { NextResponse } from 'next/server';
import type { ResultSetHeader } from 'mysql2';
import { query, transaction, type RowDataPacket } from '@/lib/db';
import { assertStaffOrder, readJson, withAuth } from '@/lib/api';
import { earnPoints, insertLines, promoCols, readOrder } from '@/lib/orders';
import { safe } from '@/lib/analytics';

const ACTIVE = "status IN ('new', 'cooking', 'shipping')";
const UNPAID = "paid_at IS NULL AND status <> 'cancelled' AND total > 0";
const EARN = "points_added = 0 AND total > ship_fee AND status <> 'cancelled'";
const VIEWS: Record<string, string> = {
  active: ACTIVE, unpaid: UNPAID, pending: EARN,
  feedback: 'EXISTS (SELECT 1 FROM feedback f WHERE f.order_id = orders.id)',
};

// ?view=active|unpaid|pending|feedback (mặc định: tất cả) &q= tên, SĐT hoặc mã đơn
export const GET = withAuth(async (req) => {
  const url = new URL(req.url);
  const q = (url.searchParams.get('q') || '').trim();
  const view = url.searchParams.get('view') || '';
  const limit = Math.min(500, Math.max(1, Math.floor(Number(url.searchParams.get('limit'))) || 200));
  const where: string[] = [];
  const params: unknown[] = [];
  if (Object.hasOwn(VIEWS, view)) where.push(VIEWS[view]);
  if (q) {
    const code = /^(?:miu)?(\d{1,9})$/i.exec(q);
    where.push(`(customer_name LIKE ? OR phone LIKE ?${code ? ' OR id = ?' : ''})`);
    params.push(`%${q}%`, `%${q}%`, ...(code ? [Number(code[1])] : []));
  }
  const orders = await query<RowDataPacket>(
    `SELECT * FROM orders ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${view === 'active' ? 'created_at, id' : 'created_at DESC, id DESC'} LIMIT ${limit}`, params);
  const ids = orders.map((o) => o.id);
  const items = ids.length
    ? await query<RowDataPacket>(
        'SELECT id, order_id, menu_item_id, name, price, qty, size FROM order_items WHERE order_id IN (?) ORDER BY id', [ids])
    : [];
  const feedback = ids.length
    ? await safe(() => query<RowDataPacket>(
        'SELECT order_id, menu_item_id, item_name, rating, comment FROM feedback WHERE order_id IN (?) ORDER BY id', [ids]),
      [] as RowDataPacket[])
    : [];
  const [c] = await query<RowDataPacket>(
    `SELECT SUM(${ACTIVE}) AS active, SUM(${UNPAID}) AS unpaid,
            SUM(CASE WHEN ${UNPAID} THEN total - LEAST(total, paid_amount) ELSE 0 END) AS unpaid_total,
            SUM(${EARN}) AS earn, SUM(CASE WHEN ${EARN} THEN total - ship_fee ELSE 0 END) AS earn_total FROM orders`);
  const itemsOf = Map.groupBy(items, (i) => i.order_id);
  const fbOf = Map.groupBy(feedback, (f) => f.order_id);
  return NextResponse.json({
    orders: orders.map((o) => ({ ...o, items: itemsOf.get(o.id) ?? [], feedback: fbOf.get(o.id) ?? [] })),
    pending: { count: Number(c.earn), total: Number(c.earn_total) },
    counts: { active: Number(c.active), unpaid: Number(c.unpaid), unpaid_total: Number(c.unpaid_total) },
  });
});

export const POST = withAuth(async (req, { user, audit }) => {
  const body = await readJson(req);
  return transaction(async (conn) => {
    const o = await readOrder(conn, body);
    assertStaffOrder(user.role, o);
    const [res] = await conn.query<ResultSetHeader>(
      `INSERT INTO orders (customer_name, phone, address, items_total, custom_amount, custom_note, ship_fee, discount, total,
                           promo_id, promo_name, promo_kind, promo_amount, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [o.name, o.phone, o.address, o.itemsTotal, o.custom, o.customNote, o.ship, o.discount, o.total, ...promoCols(o.promo), user.uid]);
    const orderId = res.insertId;
    await insertLines(conn, orderId, o.lines);
    const earned = body.earn !== false ? await earnPoints(conn, orderId) : null;
    audit({ id: orderId, name: o.name, total: o.total, custom: o.custom, ship: o.ship, discount: o.discount, promo: o.promo });
    return NextResponse.json({ id: orderId, total: o.total, earned, promo: o.promo }, { status: 201 });
  });
});
