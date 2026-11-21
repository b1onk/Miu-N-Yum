import { NextResponse } from 'next/server';
import type { ResultSetHeader } from 'mysql2';
import { query, transaction, type RowDataPacket } from '@/lib/db';
import { ApiError, readText, withAuth } from '@/lib/api';

// GET: xuất toàn bộ dữ liệu thành JSON
export const GET = withAuth(async () => {
  const [customers, menu, orders, items, ingredients, imports] = await Promise.all([
    query<RowDataPacket>('SELECT id, name, balance, pending, created_at FROM customers ORDER BY id'),
    query<RowDataPacket>('SELECT id, name, price FROM menu_items ORDER BY id'),
    query<RowDataPacket>('SELECT * FROM orders ORDER BY id'),
    query<RowDataPacket>('SELECT order_id, name, price, qty FROM order_items ORDER BY id'),
    query<RowDataPacket>('SELECT id, name, unit FROM ingredients ORDER BY id'),
    query<RowDataPacket>('SELECT ingredient_id, quantity, unit_price, total, supplier, note, imported_at FROM stock_imports ORDER BY id'),
  ]);
  const data = {
    version: 3,
    exportedAt: new Date().toISOString(),
    customers,
    menu,
    orders: orders.map((o) => ({
      id: o.id, createdAt: o.created_at, name: o.customer_name, phone: o.phone, address: o.address,
      items: items.filter((i) => i.order_id === o.id).map(({ name, price, qty }) => ({ name, price, qty })),
      itemsTotal: o.items_total, custom: o.custom_amount, customNote: o.custom_note, total: o.total,
      customerId: o.customer_id, pointsAdded: o.points_added,
    })),
    ingredients,
    imports,
  };
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="sao-luu-miunyum.json"',
    },
  });
});

// Netlify Functions nhận body tối đa ~6 MB; giới hạn số dòng để 1 lần nhập không chạy quá thời gian
const MAX_BACKUP_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 20_000;

const n = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));
const s = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

/** Chuyển "2025-10-17T10:00:00.000Z" (bản cũ) hoặc "2025-10-17 17:00:00" thành DATETIME giờ địa phương. */
function toDateTime(v: unknown): string {
  const raw = String(v ?? '');
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)) return raw;
  const t = Date.parse(raw);
  const tz = process.env.DB_TIMEZONE || '+07:00';
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(tz);
  const off = m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 420;
  const d = new Date((Number.isNaN(t) ? Date.now() : t) + off * 60_000);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

// POST: nhập file sao lưu (cả file JSON của app cũ). Thay thế khách hàng, thực đơn, đơn hàng.
export const POST = withAuth(async (req, { user }) => {
  let parsed: Record<string, unknown> | unknown[];
  const text = await readText(req, MAX_BACKUP_BYTES);
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ApiError(400, 'File không hợp lệ.');
  }
  const obj = (Array.isArray(parsed) ? { customers: parsed } : parsed) as Record<string, unknown>;
  if (!Array.isArray(obj.customers)) throw new ApiError(400, 'File không có danh sách khách hàng.');
  for (const key of ['customers', 'menu', 'orders'] as const) {
    if (Array.isArray(obj[key]) && (obj[key] as unknown[]).length > MAX_ROWS) {
      throw new ApiError(413, `File sao lưu có quá nhiều dòng (${key} tối đa ${MAX_ROWS}).`);
    }
  }

  const result = await transaction(async (conn) => {
    const idMap = new Map<string, number>();
    await conn.query('DELETE FROM customers');
    for (const c of obj.customers as Record<string, unknown>[]) {
      if (!c || typeof c.name !== 'string' || !c.name.trim()) continue;
      const [res] = await conn.query<ResultSetHeader>(
        'INSERT INTO customers (name, balance, pending) VALUES (?, ?, ?)', [s(c.name, 100), n(c.balance), n(c.pending)]);
      idMap.set(String(c.id), res.insertId);
    }

    let menuCount = 0;
    if (Array.isArray(obj.menu)) {
      await conn.query('DELETE FROM menu_items');
      for (const m of obj.menu as Record<string, unknown>[]) {
        if (!m || typeof m.name !== 'string' || !m.name.trim()) continue;
        await conn.query('INSERT INTO menu_items (name, price) VALUES (?, ?)', [s(m.name, 100), n(m.price)]);
        menuCount++;
      }
    }

    let orderCount = 0;
    if (Array.isArray(obj.orders)) {
      await conn.query('DELETE FROM orders');
      for (const o of obj.orders as Record<string, unknown>[]) {
        if (!o || typeof o.name !== 'string') continue;
        const items = (Array.isArray(o.items) ? o.items.slice(0, 200) : [])
          .filter((l: Record<string, unknown>) => l && typeof l.name === 'string')
          .map((l: Record<string, unknown>) => ({ name: s(l.name, 100), price: n(l.price), qty: Math.max(1, n(l.qty)) }));
        const itemsTotal = items.reduce((t: number, l: { price: number; qty: number }) => t + l.price * l.qty, 0);
        const custom = n(o.custom);
        const customerId = o.customerId != null ? idMap.get(String(o.customerId)) ?? null : null;
        const [res] = await conn.query<ResultSetHeader>(
          `INSERT INTO orders (customer_name, phone, address, items_total, custom_amount, custom_note, total,
                               customer_id, points_added, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [s(o.name, 100), s(o.phone, 20), s(o.address, 300), itemsTotal, custom, s(o.customNote, 200),
            custom || itemsTotal, customerId, n(o.pointsAdded), user.uid, toDateTime(o.createdAt)]);
        if (items.length) {
          await conn.query('INSERT INTO order_items (order_id, name, price, qty) VALUES ?',
            [items.map((l: { name: string; price: number; qty: number }) => [res.insertId, l.name, l.price, l.qty])]);
        }
        orderCount++;
      }
    }
    return { customers: idMap.size, menu: menuCount, orders: orderCount };
  });
  return NextResponse.json(result);
});
