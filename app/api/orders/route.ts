import { NextResponse } from 'next/server';
import type { ResultSetHeader } from 'mysql2';
import { query, transaction, type RowDataPacket } from '@/lib/db';
import { ApiError, int, readJson, str, withAuth } from '@/lib/api';
import { earnPoints } from '@/lib/orders';
import { safe } from '@/lib/analytics';
import { isSize, sizePrice, type Size, type SizedPrice } from '@/lib/sizes';

export const GET = withAuth(async (req) => {
  const url = new URL(req.url);
  const q = (url.searchParams.get('q') || '').trim();
  const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit')) || 200));
  const where = q ? 'WHERE customer_name LIKE ? OR phone LIKE ?' : '';
  const params = q ? [`%${q}%`, `%${q}%`] : [];
  const orders = await query<RowDataPacket>(
    `SELECT * FROM orders ${where} ORDER BY created_at DESC, id DESC LIMIT ${limit}`, params);
  const ids = orders.map((o) => o.id);
  const items = ids.length
    ? await query<RowDataPacket>(
        'SELECT order_id, menu_item_id, name, price, qty, size FROM order_items WHERE order_id IN (?) ORDER BY id', [ids])
    : [];
  const feedback = ids.length
    ? await safe(() => query<RowDataPacket>(
        'SELECT order_id, menu_item_id, item_name, rating, comment FROM feedback WHERE order_id IN (?) ORDER BY id', [ids]),
      [] as RowDataPacket[])
    : [];
  const [pending] = await query<RowDataPacket>(
    'SELECT COUNT(*) AS count, COALESCE(SUM(total), 0) AS total FROM orders WHERE points_added = 0 AND total > 0');
  return NextResponse.json({
    orders: orders.map((o) => ({
      ...o,
      items: items.filter((i) => i.order_id === o.id),
      feedback: feedback.filter((f) => f.order_id === o.id),
    })),
    pending: { count: Number(pending.count), total: Number(pending.total) },
  });
});

export const POST = withAuth(async (req, { user, audit }) => {
  const body = await readJson(req);
  const name = str(body.name, 'Tên khách', { required: true });
  const phone = str(body.phone, 'Số điện thoại', { max: 20 });
  const address = str(body.address, 'Địa chỉ', { max: 300 });
  const customNote = str(body.customNote, 'Ghi chú', { max: 200 });
  const custom = int(body.custom, 'Tiền custom');
  const rawLines = Array.isArray(body.items) ? (body.items as { menuId?: unknown; qty?: unknown; size?: unknown }[]) : [];
  if (rawLines.length > 100) throw new ApiError(400, 'Đơn có quá nhiều món.');

  return transaction(async (conn) => {
    // Giá lấy từ thực đơn trong DB, không tin giá do trình duyệt gửi lên
    const lines: { menuId: number; name: string; price: number; qty: number; size: Size }[] = [];
    for (const l of rawLines) {
      const menuId = int(l?.menuId, 'Món', { min: 1 });
      const qty = int(l?.qty, 'Số lượng', { min: 1, max: 10000 });
      const size = l?.size ?? '';
      if (!isSize(size)) throw new ApiError(400, 'Size không hợp lệ.');
      const [[m]] = await conn.query<RowDataPacket[]>('SELECT id, name, price, price_small, price_large FROM menu_items WHERE id = ?', [menuId]);
      if (!m) throw new ApiError(400, 'Có món không còn trong thực đơn.');
      const existing = lines.find((x) => x.menuId === menuId && x.size === size);
      if (existing) existing.qty += qty;
      else lines.push({ menuId, name: m.name, price: sizePrice(m as unknown as SizedPrice, size), qty, size });
    }
    if (!lines.length && !custom) throw new ApiError(400, 'Hãy chọn món hoặc nhập thành tiền custom.');

    const itemsTotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
    const total = custom || itemsTotal;
    const [res] = await conn.query<ResultSetHeader>(
      `INSERT INTO orders (customer_name, phone, address, items_total, custom_amount, custom_note, total, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [name, phone, address, itemsTotal, custom, customNote, total, user.uid]);
    const orderId = res.insertId;
    if (lines.length) {
      await conn.query('INSERT INTO order_items (order_id, menu_item_id, name, price, qty, size) VALUES ?',
        [lines.map((l) => [orderId, l.menuId, l.name, l.price, l.qty, l.size])]);
    }
    const earned = body.earn !== false && total > 0 ? await earnPoints(conn, orderId) : null;
    audit({ id: orderId, name, total, custom });
    return NextResponse.json({ id: orderId, total, earned }, { status: 201 });
  });
});
