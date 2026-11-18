import 'server-only';
import type { ResultSetHeader } from 'mysql2';
import type { PoolConnection, RowDataPacket } from './db';
import { applyRewards } from './rewards';

/** Cộng tổng đơn vào khách trùng tên (tạo khách mới nếu chưa có). Gọi bên trong transaction. */
export async function earnPoints(conn: PoolConnection, orderId: number) {
  const [[o]] = await conn.query<RowDataPacket[]>('SELECT * FROM orders WHERE id = ? FOR UPDATE', [orderId]);
  if (!o || Number(o.points_added) > 0 || !(Number(o.total) > 0)) return null;

  const name = String(o.customer_name).trim();
  // collation utf8mb4_unicode_ci: so sánh tên không phân biệt hoa/thường
  const [[found]] = await conn.query<RowDataPacket[]>(
    'SELECT id, name, balance, pending FROM customers WHERE name = ? ORDER BY id LIMIT 1 FOR UPDATE', [name]);
  let created = false;
  let customer = found as { id: number; name: string; balance: number; pending: number } | undefined;
  if (!customer) {
    const [res] = await conn.query<ResultSetHeader>(
      'INSERT INTO customers (name, balance, pending) VALUES (?, 0, 0)', [name]);
    customer = { id: res.insertId, name, balance: 0, pending: 0 };
    created = true;
  }
  const r = applyRewards(Number(customer.balance) + Number(o.total), Number(customer.pending));
  await conn.query('UPDATE customers SET balance = ?, pending = ? WHERE id = ?', [r.balance, r.pending, customer.id]);
  await conn.query('UPDATE orders SET customer_id = ?, points_added = ? WHERE id = ?', [customer.id, o.total, orderId]);
  return { customerName: customer.name, created, pending: r.pending, amount: Number(o.total) };
}
