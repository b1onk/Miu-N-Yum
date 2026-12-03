import { NextResponse } from 'next/server';
import { query, transaction, type RowDataPacket } from '@/lib/db';
import { ApiError, int, isDate, readJson, str, withAuth } from '@/lib/api';

const COLS = 'id, order_id, customer_id, customer_name, menu_item_id, item_name, rating, comment, created_at';

// GET /api/feedback?orderId=&customerId=&customer=&menuItemId=&item=&from=&to=&limit=
export const GET = withAuth(async (req) => {
  const p = new URL(req.url).searchParams;
  const where: string[] = [];
  const params: unknown[] = [];
  const idFilter = (key: string, col: string) => {
    const v = p.get(key);
    if (v) { where.push(`${col} = ?`); params.push(int(v, key, { min: 1 })); }
  };
  idFilter('orderId', 'order_id');
  idFilter('menuItemId', 'menu_item_id');
  // Khách: khớp theo id hoặc theo tên (đơn cũ chưa gắn khách vẫn có tên)
  const cid = p.get('customerId');
  const cname = p.get('customer');
  if (cid && cname) { where.push('(customer_id = ? OR customer_name = ?)'); params.push(int(cid, 'customerId', { min: 1 }), cname); }
  else if (cid) { where.push('customer_id = ?'); params.push(int(cid, 'customerId', { min: 1 })); }
  else if (cname) { where.push('customer_name = ?'); params.push(cname); }
  const item = p.get('item');
  if (item) { where.push('item_name = ?'); params.push(item); }
  const from = p.get('from');
  const to = p.get('to');
  if (from && isDate(from)) { where.push('created_at >= ?'); params.push(from); }
  if (to && isDate(to)) { where.push('created_at < DATE_ADD(?, INTERVAL 1 DAY)'); params.push(to); }
  const limit = Math.min(500, Math.max(1, Math.floor(Number(p.get('limit'))) || 100));
  const rows = await query<RowDataPacket>(
    `SELECT ${COLS} FROM feedback ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY created_at DESC, id DESC LIMIT ${limit}`, params);
  return NextResponse.json(rows);
});

/** POST: { orderId?, customerId?, customerName?, entries: [{ menuItemId?, itemName?, rating, comment? }] }
 *  Mỗi entry là 1 đánh giá cho 1 món, hoặc cho cả đơn nếu không có món.
 *  Gửi lại cho cùng 1 đơn sẽ thay toàn bộ đánh giá cũ của đơn đó. */
export const POST = withAuth(async (req, { user }) => {
  const body = await readJson(req);
  const raw = Array.isArray(body.entries) ? (body.entries as Record<string, unknown>[]) : [body];
  if (!raw.length || raw.length > 50) throw new ApiError(400, 'Số đánh giá không hợp lệ.');
  const orderId = body.orderId ? int(body.orderId, 'Đơn hàng', { min: 1 }) : null;

  return transaction(async (conn) => {
    let customerName = str(body.customerName, 'Tên khách');
    let customerId: number | null = body.customerId ? int(body.customerId, 'Khách hàng', { min: 1 }) : null;
    if (orderId) {
      const [[o]] = await conn.query<RowDataPacket[]>('SELECT customer_name, customer_id FROM orders WHERE id = ?', [orderId]);
      if (!o) throw new ApiError(404, 'Không tìm thấy đơn hàng.');
      customerName = o.customer_name;
      customerId = o.customer_id ?? null;
    }
    if (!customerId && customerName) {
      const [[c]] = await conn.query<RowDataPacket[]>('SELECT id FROM customers WHERE name = ? ORDER BY id LIMIT 1', [customerName]);
      customerId = c?.id ?? null;
    } else if (customerId && !customerName) {
      const [[c]] = await conn.query<RowDataPacket[]>('SELECT name FROM customers WHERE id = ?', [customerId]);
      if (!c) throw new ApiError(404, 'Không tìm thấy khách hàng.');
      customerName = c.name;
    }

    const entries: unknown[][] = [];
    for (const e of raw) {
      const rating = int(e?.rating, 'Số sao', { min: 1, max: 5 });
      let menuItemId: number | null = e?.menuItemId ? int(e.menuItemId, 'Món', { min: 1 }) : null;
      let itemName = str(e?.itemName, 'Tên món');
      if (menuItemId) {
        const [[m]] = await conn.query<RowDataPacket[]>('SELECT name FROM menu_items WHERE id = ?', [menuItemId]);
        if (m) itemName = itemName || m.name;
        else menuItemId = null;
      } else if (itemName) {
        const [[m]] = await conn.query<RowDataPacket[]>('SELECT id FROM menu_items WHERE name = ? LIMIT 1', [itemName]);
        menuItemId = m?.id ?? null;
      }
      entries.push([orderId, customerId, customerName, menuItemId, itemName, rating, str(e?.comment, 'Nhận xét', { max: 500 }), user.uid]);
    }
    if (orderId) await conn.query('DELETE FROM feedback WHERE order_id = ?', [orderId]);
    await conn.query(
      'INSERT INTO feedback (order_id, customer_id, customer_name, menu_item_id, item_name, rating, comment, created_by) VALUES ?',
      [entries]);
    return NextResponse.json({ ok: true, count: entries.length }, { status: 201 });
  });
});
