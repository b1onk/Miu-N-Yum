import 'server-only';
import type { ResultSetHeader } from 'mysql2';
import type { PoolConnection, RowDataPacket } from './db';
import { ApiError, MAX_ID, int, nowLocal, str } from './api';
import { findOrderCode, orderTotal, pointsBase } from './order-status';
import { PROMO_STATE_LABEL, isPromoKind, promoAmount, promoState, type PromoCart, type PromoKind } from './promotions';
import { rowToPromo } from './promotions-db';
import { applyRewards, revertRewards } from './rewards';
import { isSize, sizePrice, type Size, type SizedPrice } from './sizes';
import { THRESHOLD } from './types';

/* ---------- Đọc nội dung đơn gửi lên ---------- */
export interface OrderLine { menuId: number | null; name: string; price: number; qty: number; size: Size }
export interface AppliedPromo { id: number; name: string; kind: PromoKind; amount: number }
/** ship: phí ship khách trả (miễn ship thì 0) · discount: giảm tay + khuyến mãi. */
export interface OrderInput {
  name: string; phone: string; address: string; customNote: string;
  custom: number; ship: number; discount: number; lines: OrderLine[]; itemsTotal: number; total: number;
  promo: AppliedPromo | null;
}
/** Giá trị cột promo_id, promo_name, promo_kind, promo_amount. */
export const promoCols = (p: AppliedPromo | null) => (p ? [p.id, p.name, p.kind, p.amount] : [null, '', '', 0]);

/** Giá lấy từ thực đơn trong DB, không tin giá trình duyệt gửi lên. Khi sửa đơn (orderId), món cũ giữ nguyên giá đã bán. */
export async function readOrder(conn: PoolConnection, body: Record<string, unknown>, orderId?: number): Promise<OrderInput> {
  const name = str(body.name, 'Tên khách', { required: true });
  const phone = str(body.phone, 'Số điện thoại', { max: 20 });
  const address = str(body.address, 'Địa chỉ', { max: 300 });
  const customNote = str(body.customNote, 'Ghi chú', { max: 200 });
  const custom = int(body.custom, 'Tiền custom');
  const ship = int(body.ship, 'Phí ship', { max: 1e9 });
  const discount = int(body.discount, 'Giảm giá');
  const raw = Array.isArray(body.items) ? (body.items as { itemId?: unknown; menuId?: unknown; qty?: unknown; size?: unknown }[]) : [];
  if (raw.length > 100) throw new ApiError(400, 'Đơn có quá nhiều món.');
  const old = orderId
    ? (await conn.query<RowDataPacket[]>('SELECT id, menu_item_id, name, price, size FROM order_items WHERE order_id = ?', [orderId]))[0]
    : [];
  const lines: OrderLine[] = [];
  for (const l of raw) {
    const qty = int(l?.qty, 'Số lượng', { min: 1, max: 10000 });
    const size = l?.size ?? '';
    if (!isSize(size)) throw new ApiError(400, 'Size không hợp lệ.');
    const kept = old.find((x) => x.id === Number(l?.itemId));
    let line: OrderLine;
    if (kept && (kept.size === size || kept.menu_item_id === null)) {
      line = { menuId: kept.menu_item_id, name: kept.name, price: Number(kept.price), qty, size: kept.size };
    } else {
      const menuId = int(kept ? kept.menu_item_id : l?.menuId, 'Món', { min: 1 });
      const [[m]] = await conn.query<RowDataPacket[]>('SELECT id, name, price, price_small, price_large FROM menu_items WHERE id = ?', [menuId]);
      if (!m) throw new ApiError(400, 'Có món không còn trong thực đơn.');
      line = { menuId, name: m.name, price: sizePrice(m as unknown as SizedPrice, size), qty, size };
    }
    const same = lines.find((x) => x.menuId === line.menuId && x.name === line.name && x.size === line.size && x.price === line.price);
    if (same) same.qty += qty;
    else lines.push(line);
  }
  if (!lines.length && !custom) throw new ApiError(400, 'Hãy chọn món hoặc nhập thành tiền custom.');
  const itemsTotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const promo = await readPromoChoice(conn, body.promoId, { lines, itemsTotal, custom, ship }, orderId);
  // Miễn ship: khách không trả ship nên ship_fee = 0; giảm % / tiền: cộng vào giảm giá
  const shipCharged = promo?.kind === 'free_ship' ? 0 : ship;
  const allOff = discount + (promo && promo.kind !== 'free_ship' ? promo.amount : 0);
  if (allOff > (custom || itemsTotal) + shipCharged) throw new ApiError(400, 'Giảm giá không được lớn hơn tiền đơn.');
  return {
    name, phone, address, customNote, custom, ship: shipCharged, discount: allOff, lines, itemsTotal, promo,
    total: orderTotal(itemsTotal, custom, shipCharged, allOff),
  };
}

/** Khuyến mãi khách được hưởng. Đơn mới: phải đang chạy. Sửa đơn: giữ khuyến mãi cũ dù đã hết giờ, chỉ tính lại tiền. */
async function readPromoChoice(conn: PoolConnection, raw: unknown, cart: PromoCart, orderId?: number): Promise<AppliedPromo | null> {
  if (raw == null || raw === '' || raw === 0) return null;
  const id = int(raw, 'Khuyến mãi', { min: 1, max: MAX_ID });
  const [[old]] = orderId
    ? await conn.query<RowDataPacket[]>('SELECT promo_id, promo_name, promo_kind, promo_amount FROM orders WHERE id = ?', [orderId])
    : [[undefined]];
  const kept = old && Number(old.promo_id) === id;
  const [[row]] = await conn.query<RowDataPacket[]>('SELECT * FROM promotions WHERE id = ?', [id]);
  if (!row) {
    if (!kept) throw new ApiError(400, 'Khuyến mãi không còn nữa.');
    // Khuyến mãi đã bị xoá: giữ số tiền giảm cũ, không vượt tiền đơn
    const kind = isPromoKind(old.promo_kind) ? old.promo_kind : 'amount';
    const cap = kind === 'free_ship' ? cart.ship : cart.custom || cart.itemsTotal;
    return { id, name: String(old.promo_name), kind, amount: Math.min(Number(old.promo_amount), cap) };
  }
  const p = rowToPromo(row);
  if (!kept) {
    const state = promoState(p, nowLocal());
    if (state !== 'running') throw new ApiError(400, `Khuyến mãi "${p.name}" ${PROMO_STATE_LABEL[state].toLocaleLowerCase('vi')}, hãy chọn lại.`);
  }
  const { amount, reason } = promoAmount(p, cart);
  if (!amount) throw new ApiError(400, `Không áp được "${p.name}": ${reason}`);
  return { id, name: p.name, kind: p.kind, amount };
}

export async function insertLines(conn: PoolConnection, orderId: number, lines: OrderLine[]) {
  if (!lines.length) return;
  await conn.query('INSERT INTO order_items (order_id, menu_item_id, name, price, qty, size) VALUES ?',
    [lines.map((l) => [orderId, l.menuId, l.name, l.price, l.qty, l.size])]);
}

/* ---------- Tích điểm ---------- */
interface CustomerRow { id: number; name: string; balance: number; pending: number }

/** Cộng tiền đơn (không tính ship) vào khách trùng tên, tạo khách mới nếu chưa có. Gọi bên trong transaction. */
export async function earnPoints(conn: PoolConnection, orderId: number) {
  const [[o]] = await conn.query<RowDataPacket[]>('SELECT * FROM orders WHERE id = ? FOR UPDATE', [orderId]);
  if (!o || o.status === 'cancelled' || Number(o.points_added) > 0) return null;
  const amount = pointsBase(Number(o.total), Number(o.ship_fee));
  if (amount <= 0) return null;

  const name = String(o.customer_name).trim();
  // collation utf8mb4_unicode_ci: so sánh tên không phân biệt hoa/thường
  const [[found]] = await conn.query<RowDataPacket[]>(
    'SELECT id, name, balance, pending FROM customers WHERE name = ? ORDER BY id LIMIT 1 FOR UPDATE', [name]);
  let created = false;
  let customer = found as CustomerRow | undefined;
  if (!customer) {
    const [res] = await conn.query<ResultSetHeader>(
      'INSERT INTO customers (name, balance, pending) VALUES (?, 0, 0)', [name]);
    customer = { id: res.insertId, name, balance: 0, pending: 0 };
    created = true;
  }
  const r = applyRewards(Number(customer.balance) + amount, Number(customer.pending));
  await conn.query('UPDATE customers SET balance = ?, pending = ? WHERE id = ?', [r.balance, r.pending, customer.id]);
  await conn.query('UPDATE orders SET customer_id = ?, points_added = ? WHERE id = ?', [customer.id, amount, orderId]);
  return { customerName: customer.name, created, pending: r.pending, amount };
}

async function lockCustomer(conn: PoolConnection, id: unknown): Promise<CustomerRow | null> {
  if (!id) return null;
  const [[c]] = await conn.query<RowDataPacket[]>('SELECT id, name, balance, pending FROM customers WHERE id = ? FOR UPDATE', [id]);
  return (c as CustomerRow | undefined) ?? null;
}

/** Trừ lại điểm của đơn. Trả về số tiền không trừ được vì khách đã đổi quà. */
export async function takeBackPoints(conn: PoolConnection, o: RowDataPacket): Promise<number> {
  const added = Number(o.points_added);
  const c = added > 0 ? await lockCustomer(conn, o.customer_id) : null;
  if (!c) return 0;
  const stuck = Math.max(0, added - (Number(c.pending) * THRESHOLD + Number(c.balance)));
  const r = revertRewards(Number(c.balance), Number(c.pending), added);
  await conn.query('UPDATE customers SET balance = ?, pending = ? WHERE id = ?', [r.balance, r.pending, c.id]);
  return stuck;
}

/** Sửa đơn đã tích điểm: chỉ cộng / trừ phần chênh lệch để khách đã đổi quà không được tính điểm 2 lần. */
export async function adjustPoints(conn: PoolConnection, o: RowDataPacket, name: string, amount: number): Promise<void> {
  const added = Number(o.points_added);
  if (added <= 0) return;
  const c = await lockCustomer(conn, o.customer_id);
  const renamed = name.toLocaleLowerCase('vi') !== String(o.customer_name).trim().toLocaleLowerCase('vi');
  if (!c) return; // khách đã bị xoá khỏi sổ
  if (renamed) {
    if (await takeBackPoints(conn, o) > 0) throw new ApiError(409, `Khách ${c.name} đã đổi quà bằng điểm của đơn này nên không đổi tên khách được.`);
    await conn.query('UPDATE orders SET points_added = 0, customer_id = NULL WHERE id = ?', [o.id]);
    await earnPoints(conn, o.id);
    return;
  }
  const delta = amount - added;
  if (!delta) return;
  let final = amount;
  let r;
  if (delta > 0) r = applyRewards(Number(c.balance) + delta, Number(c.pending));
  else {
    final += Math.max(0, -delta - (Number(c.pending) * THRESHOLD + Number(c.balance)));
    r = revertRewards(Number(c.balance), Number(c.pending), -delta);
  }
  await conn.query('UPDATE customers SET balance = ?, pending = ? WHERE id = ?', [r.balance, r.pending, c.id]);
  await conn.query('UPDATE orders SET points_added = ? WHERE id = ?', [final, o.id]);
}

/* ---------- Thanh toán ---------- */
/** Ghi nhận 1 giao dịch chuyển khoản vào đơn. Đủ tiền thì đánh dấu đã trả. */
export async function applyTransfer(conn: PoolConnection, transferId: number, orderId: number, amount: number): Promise<boolean> {
  const [[o]] = await conn.query<RowDataPacket[]>('SELECT id, status, total, paid_amount, paid_at FROM orders WHERE id = ? FOR UPDATE', [orderId]);
  if (!o || o.status === 'cancelled') return false;
  const [res] = await conn.query<ResultSetHeader>('UPDATE bank_transfers SET order_id = ? WHERE id = ? AND order_id IS NULL', [orderId, transferId]);
  if (!res.affectedRows) return false;
  const paid = Number(o.paid_amount) + amount;
  await conn.query(
    "UPDATE orders SET paid_amount = ?, paid_method = IF(paid_method = '', 'bank', paid_method), paid_at = IF(? >= total, COALESCE(paid_at, NOW()), NULL) WHERE id = ?",
    [paid, paid, orderId]);
  return true;
}

export async function matchTransfer(conn: PoolConnection, transferId: number, content: string, amount: number): Promise<boolean> {
  const orderId = findOrderCode(content);
  return orderId ? applyTransfer(conn, transferId, orderId, amount) : false;
}
