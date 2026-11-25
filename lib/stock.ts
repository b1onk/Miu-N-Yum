import 'server-only';
import { query, type RowDataPacket } from './db';

/* Tồn kho = số lần kiểm gần nhất + nhập sau đó − dùng sau đó (số phần bán × định lượng).
 * Chưa kiểm lần nào thì tính từ phiếu nhập đầu tiên, chỉ là ước tính. */
export interface StockRow {
  id: number; name: string; unit: string; total_qty: number; total_cost: number;
  min_qty: number | null; counted_at: string | null;
  stock: number; daily_use: number; days_left: number | null; level: 'ok' | 'low' | 'out';
}

const num = (v: unknown) => Number(v) || 0;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export async function stockRows(): Promise<StockRow[]> {
  const [ings, used, recent] = await Promise.all([
    query<RowDataPacket>(
      `SELECT i.id, i.name, i.unit, i.min_qty, i.counted_qty, i.counted_at,
              COALESCE(SUM(s.quantity), 0) AS total_qty, COALESCE(SUM(s.total), 0) AS total_cost,
              COALESCE(SUM(CASE WHEN i.counted_at IS NULL OR (s.created_at > i.counted_at AND s.imported_at >= DATE(i.counted_at))
                                THEN s.quantity ELSE 0 END), 0) AS qty_in
         FROM ingredients i LEFT JOIN stock_imports s ON s.ingredient_id = i.id
        GROUP BY i.id, i.name, i.unit, i.min_qty, i.counted_qty, i.counted_at ORDER BY i.name`),
    query<RowDataPacket>(
      `SELECT r.ingredient_id, SUM(r.quantity * oi.qty) AS qty
         FROM recipe_items r
         JOIN ingredients i ON i.id = r.ingredient_id
         LEFT JOIN (SELECT ingredient_id, MIN(imported_at) AS first_at FROM stock_imports GROUP BY ingredient_id) f ON f.ingredient_id = i.id
         JOIN order_items oi ON oi.menu_item_id = r.menu_item_id
         JOIN orders o ON o.id = oi.order_id AND o.status <> 'cancelled'
        WHERE o.created_at >= COALESCE(i.counted_at, f.first_at)
        GROUP BY r.ingredient_id`),
    query<RowDataPacket>(
      `SELECT r.ingredient_id, SUM(r.quantity * oi.qty) AS qty
         FROM recipe_items r
         JOIN order_items oi ON oi.menu_item_id = r.menu_item_id
         JOIN orders o ON o.id = oi.order_id AND o.status <> 'cancelled'
        WHERE o.created_at >= DATE_SUB(NOW(), INTERVAL 14 DAY)
        GROUP BY r.ingredient_id`),
  ]);
  const usedMap = new Map(used.map((r) => [num(r.ingredient_id), num(r.qty)]));
  const recentMap = new Map(recent.map((r) => [num(r.ingredient_id), num(r.qty)]));
  return ings.map((i) => {
    const min = i.min_qty == null ? null : num(i.min_qty);
    const stock = r3(num(i.counted_qty) + num(i.qty_in) - (usedMap.get(i.id) ?? 0));
    const daily = (recentMap.get(i.id) ?? 0) / 14;
    const days = daily > 0 ? Math.max(0, Math.floor(stock / daily)) : null;
    // Chưa kiểm kho và chưa đặt mức tối thiểu thì số chỉ là ước tính, không cảnh báo
    const tracked = min !== null || i.counted_at !== null;
    const level = !tracked ? 'ok' : stock <= 0 ? 'out'
      : (min !== null ? stock <= min : days !== null && days < 2) ? 'low' : 'ok';
    return {
      id: i.id, name: i.name, unit: i.unit, total_qty: num(i.total_qty), total_cost: num(i.total_cost),
      min_qty: min, counted_at: i.counted_at, stock, daily_use: r3(daily), days_left: days, level,
    };
  });
}
