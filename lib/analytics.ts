import 'server-only';
import { query, type RowDataPacket } from './db';
import { nowLocal } from './api';
import type { Analytics, DeepAnalytics, DishStat, Feedback, IngredientUsage, PeriodTotals } from './types';

const num = (v: unknown) => Number(v) || 0;
const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const END = 'DATE_ADD(?, INTERVAL 1 DAY)'; // khoảng ngày [from, to] tính cả ngày cuối
/** Mốc kết thúc kỳ: hết ngày `to`, hoặc tới giờ `until` (HH:MM:SS) của ngày đó. */
const endAt = (to: string, until?: string) => (until ? `${to} ${until}` : `${addDays(to, 1)} 00:00:00`);

/** Bảng feedback / recipe_items mới thêm: chưa chạy db:init thì coi như chưa có dữ liệu thay vì báo lỗi. */
export class MissingTables { static hit = false }
export async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if ((e as { code?: string }).code === 'ER_NO_SUCH_TABLE') {
      MissingTables.hit = true;
      return fallback;
    }
    throw e;
  }
}

/* ---------- Ngày ---------- */
const toDate = (iso: string) => new Date(iso + 'T00:00:00Z');
const iso = (d: Date) => d.toISOString().slice(0, 10);
export function addDays(s: string, n: number): string {
  const d = toDate(s);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
}
export const daysBetween = (from: string, to: string) => Math.round((toDate(to).getTime() - toDate(from).getTime()) / 86_400_000) + 1;
export const lastDayOfMonth = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();

/** Kỳ so sánh: nếu lọc từ ngày 1 trong cùng 1 tháng thì so với cùng số ngày tháng trước, còn lại lấy khoảng liền trước. */
export function previousRange(from: string, to: string): { from: string; to: string } {
  if (from.endsWith('-01') && from.slice(0, 7) === to.slice(0, 7)) {
    const [y, m] = from.split('-').map(Number);
    const py = m === 1 ? y - 1 : y;
    const pm0 = m === 1 ? 11 : m - 2;
    const day = Math.min(Number(to.slice(8, 10)), lastDayOfMonth(py, pm0));
    const p = `${py}-${String(pm0 + 1).padStart(2, '0')}`;
    return { from: `${p}-01`, to: `${p}-${String(day).padStart(2, '0')}` };
  }
  const len = daysBetween(from, to);
  return { from: addDays(from, -len), to: addDays(from, -1) };
}

/* ---------- Giá vốn theo định lượng ---------- */
export interface CostBook {
  ingredientCost: Map<number, number>; // đơn giá bình quân gia quyền mỗi nguyên liệu
  recipes: Map<number, { ingredient_id: number; name: string; unit: string; quantity: number }[]>;
  dishCost: Map<number, number>; // giá vốn 1 phần mỗi món
}

export async function costBook(): Promise<CostBook> {
  const [costs, recipeRows] = await Promise.all([
    query<RowDataPacket>(
      `SELECT ingredient_id, SUM(total) / NULLIF(SUM(quantity), 0) AS unit_cost FROM stock_imports GROUP BY ingredient_id`),
    safe(() => query<RowDataPacket>(
      `SELECT r.menu_item_id, r.ingredient_id, r.quantity, i.name, i.unit
         FROM recipe_items r JOIN ingredients i ON i.id = r.ingredient_id`), [] as RowDataPacket[]),
  ]);
  const ingredientCost = new Map(costs.map((c) => [num(c.ingredient_id), num(c.unit_cost)]));
  const recipes: CostBook['recipes'] = new Map();
  const dishCost = new Map<number, number>();
  for (const r of recipeRows) {
    const id = num(r.menu_item_id);
    const list = recipes.get(id) ?? [];
    list.push({ ingredient_id: num(r.ingredient_id), name: r.name, unit: r.unit, quantity: num(r.quantity) });
    recipes.set(id, list);
    dishCost.set(id, (dishCost.get(id) ?? 0) + num(r.quantity) * (ingredientCost.get(num(r.ingredient_id)) ?? 0));
  }
  for (const [k, v] of dishCost) dishCost.set(k, Math.round(v));
  return { ingredientCost, recipes, dishCost };
}

/* ---------- Tổng hợp 1 kỳ ---------- */
interface ItemRow { menu_item_id: number | null; name: string; qty: number; revenue: number; orders: number; customers: number }

async function itemRows(from: string, to: string, until?: string): Promise<ItemRow[]> {
  const rows = await query<RowDataPacket>(
    `SELECT oi.menu_item_id, oi.name, SUM(oi.qty) AS qty,
            SUM(CASE WHEN o.custom_amount = 0 THEN oi.price * oi.qty ELSE 0 END) AS revenue,
            COUNT(DISTINCT o.id) AS orders, COUNT(DISTINCT o.customer_name) AS customers
       FROM order_items oi JOIN orders o ON o.id = oi.order_id AND o.status <> 'cancelled'
      WHERE o.created_at >= ? AND o.created_at < ?
      GROUP BY oi.menu_item_id, oi.name`, [from, endAt(to, until)]);
  return rows.map((r) => ({
    menu_item_id: r.menu_item_id == null ? null : num(r.menu_item_id), name: r.name,
    qty: num(r.qty), revenue: num(r.revenue), orders: num(r.orders), customers: num(r.customers),
  }));
}

const cogsOf = (items: ItemRow[], book: CostBook) =>
  items.reduce((s, i) => s + (i.menu_item_id ? (book.dishCost.get(i.menu_item_id) ?? 0) * i.qty : 0), 0);

export async function periodTotals(from: string, to: string, book: CostBook, items?: ItemRow[], until?: string): Promise<PeriodTotals> {
  const end = endAt(to, until);
  const [[o], [ret], [imp], [fb], rows] = await Promise.all([
    query<RowDataPacket>(
      `SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS revenue, COUNT(DISTINCT customer_name) AS customers
         FROM orders WHERE status <> 'cancelled' AND created_at >= ? AND created_at < ?`, [from, end]),
    query<RowDataPacket>(
      `SELECT COUNT(DISTINCT o.customer_name) AS n FROM orders o
        WHERE o.status <> 'cancelled' AND o.created_at >= ? AND o.created_at < ?
          AND EXISTS (SELECT 1 FROM orders p WHERE p.status <> 'cancelled' AND p.customer_name = o.customer_name AND p.created_at < ?)`, [from, end, from]),
    query<RowDataPacket>('SELECT COALESCE(SUM(total), 0) AS cost FROM stock_imports WHERE imported_at BETWEEN ? AND ?', [from, to]),
    safe(() => query<RowDataPacket>(
      `SELECT COUNT(*) AS n, AVG(rating) AS avg FROM feedback WHERE created_at >= ? AND created_at < ?`, [from, end]),
      [{ n: 0, avg: null }] as RowDataPacket[]),
    items ? Promise.resolve(items) : itemRows(from, to),
  ]);
  const revenue = num(o.revenue);
  const orders = num(o.orders);
  const cogs = cogsOf(rows, book);
  const importCost = num(imp.cost);
  return {
    from, to, revenue, orders,
    avg_order: orders ? Math.round(revenue / orders) : 0,
    items_sold: rows.reduce((s, i) => s + i.qty, 0),
    import_cost: importCost, cogs,
    gross_profit: revenue - cogs,
    cash_profit: revenue - importCost,
    customers: num(o.customers), returning_customers: num(ret.n),
    feedback_count: num(fb.n), avg_rating: fb.avg == null ? null : round(num(fb.avg), 2),
  };
}

/* ---------- Phân tích món ---------- */
async function dishStats(from: string, to: string, prev: ItemRow[], book: CostBook, cur: ItemRow[]) {
  const [menu, ratings] = await Promise.all([
    query<RowDataPacket>('SELECT id, name, price FROM menu_items'),
    safe(() => query<RowDataPacket>(
      `SELECT item_name, AVG(rating) AS avg, COUNT(*) AS n FROM feedback
        WHERE item_name <> '' AND created_at >= ? AND created_at < ${END} GROUP BY item_name`, [from, to]),
      [] as RowDataPacket[]),
  ]);
  const menuByName = new Map(menu.map((m) => [String(m.name).toLocaleLowerCase('vi'), m]));
  const rate = new Map(ratings.map((r) => [String(r.item_name).toLocaleLowerCase('vi'), { avg: round(num(r.avg), 2), n: num(r.n) }]));

  // Gộp theo tên món (giống báo cáo món bán chạy cũ)
  const group = (rows: ItemRow[]) => {
    const m = new Map<string, ItemRow>();
    for (const r of rows) {
      const k = r.name.toLocaleLowerCase('vi');
      const g = m.get(k);
      if (g) {
        g.qty += r.qty; g.revenue += r.revenue; g.orders += r.orders; g.customers += r.customers;
        g.menu_item_id = g.menu_item_id ?? r.menu_item_id;
      } else m.set(k, { ...r });
    }
    return m;
  };
  const curG = group(cur);
  const prevG = group(prev);
  const totalQty = [...curG.values()].reduce((s, r) => s + r.qty, 0) || 1;
  const maxQty = Math.max(1, ...[...curG.values()].map((r) => r.qty));

  const build = (k: string, r: ItemRow | undefined, p: ItemRow | undefined): DishStat => {
    const base = (r ?? p)!;
    const m = menuByName.get(k);
    const menuId = base.menu_item_id ?? (m ? num(m.id) : null);
    const price = m ? num(m.price) : r && r.qty ? Math.round(r.revenue / r.qty) : 0;
    const unitCost = menuId ? book.dishCost.get(menuId) ?? 0 : 0;
    const qty = r?.qty ?? 0;
    const prevQty = p?.qty ?? 0;
    const rt = rate.get(k);
    const popularity = qty / maxQty;
    const ratingPart = (rt?.avg ?? 3.5) / 5; // chưa có đánh giá: coi là trung bình khá
    return {
      name: base.name, menu_item_id: menuId,
      qty, revenue: r?.revenue ?? 0, orders: r?.orders ?? 0, customers: r?.customers ?? 0,
      share: round((qty / totalQty) * 100),
      prev_qty: prevQty,
      growth: prevQty ? round(((qty - prevQty) / prevQty) * 100) : null,
      avg_rating: rt?.avg ?? null, feedback_count: rt?.n ?? 0,
      unit_cost: unitCost, price,
      margin: unitCost && price ? round(((price - unitCost) / price) * 100) : null,
      has_recipe: !!(menuId && book.recipes.has(menuId)),
      favorite_score: qty ? Math.round((0.6 * popularity + 0.4 * ratingPart) * 100) : 0,
    };
  };

  const dishes = [...curG.entries()].map(([k, r]) => build(k, r, prevG.get(k)))
    .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue);
  const gone = [...prevG.entries()].filter(([k]) => !curG.has(k)).map(([k, p]) => build(k, undefined, p));

  const favorite = [...dishes].sort((a, b) => b.favorite_score - a.favorite_score)[0] ?? null;
  const trending = dishes
    .filter((d) => d.qty >= 3 && (d.prev_qty === 0 || (d.growth ?? 0) >= 15))
    .sort((a, b) => (b.qty - b.prev_qty) - (a.qty - a.prev_qty))
    .slice(0, 5);
  const declining = [...dishes, ...gone]
    .filter((d) => d.prev_qty >= 3 && (d.growth ?? -100) <= -15)
    .sort((a, b) => (a.qty - a.prev_qty) - (b.qty - b.prev_qty))
    .slice(0, 5);
  return { dishes, favorite, trending, declining };
}

/* ---------- Toàn bộ phân tích ---------- */
export async function analytics(
  from: string, to: string, opts: { charts?: boolean; deep?: boolean; prev?: { from: string; to: string } } = {},
): Promise<Analytics> {
  MissingTables.hit = false;
  const charts = opts.charts ?? true;
  const prev = opts.prev ?? previousRange(from, to);
  // Hôm nay chưa hết ngày → kỳ trước cũng chỉ tính tới đúng giờ này của ngày cuối, nếu không sáng nào cũng báo "giảm".
  // Hai kỳ lệch số ngày (vd. 31/10 so với 30/9) thì ngày cuối không tương ứng nên giữ trọn ngày.
  const now = nowLocal();
  const until = to === now.slice(0, 10) && daysBetween(from, to) === daysBetween(prev.from, prev.to) ? now.slice(11) : undefined;
  const book = await costBook();
  const [curItems, prevItems] = await Promise.all([itemRows(from, to), itemRows(prev.from, prev.to, until)]);
  const [current, previous, dish, [prevFull]] = await Promise.all([
    periodTotals(from, to, book, curItems),
    periodTotals(prev.from, prev.to, book, prevItems, until),
    dishStats(from, to, prevItems, book, curItems),
    query<RowDataPacket>(`SELECT COALESCE(SUM(total), 0) AS revenue FROM orders WHERE status <> 'cancelled' AND created_at >= ? AND created_at < ?`, [prev.from, endAt(prev.to)]),
  ]);

  const range = [from, to];
  const [weekdayRows, hourRows, fbDist, fbRecent, imports, deep] = await Promise.all([
    query<RowDataPacket>(
      `SELECT DAYOFWEEK(created_at) - 1 AS d, COUNT(*) AS orders, SUM(total) AS revenue
         FROM orders WHERE status <> 'cancelled' AND created_at >= ? AND created_at < ${END} GROUP BY d`, range),
    query<RowDataPacket>(
      `SELECT HOUR(created_at) AS h, COUNT(*) AS orders, SUM(total) AS revenue
         FROM orders WHERE status <> 'cancelled' AND created_at >= ? AND created_at < ${END} GROUP BY h`, range),
    safe(() => query<RowDataPacket>(
      `SELECT rating, COUNT(*) AS n FROM feedback WHERE created_at >= ? AND created_at < ${END} GROUP BY rating`, range),
      [] as RowDataPacket[]),
    safe(() => query<RowDataPacket>(
      `SELECT id, order_id, customer_id, customer_name, menu_item_id, item_name, rating, comment, created_at
         FROM feedback WHERE created_at >= ? AND created_at < ${END} ORDER BY created_at DESC, id DESC LIMIT 30`, range),
      [] as RowDataPacket[]),
    query<RowDataPacket>(
      `SELECT ingredient_id, SUM(quantity) AS qty FROM stock_imports WHERE imported_at BETWEEN ? AND ? GROUP BY ingredient_id`, range),
    opts.deep ? deepAnalytics(from, to, prev) : Promise.resolve(undefined),
  ]);

  const wd = new Map(weekdayRows.map((r) => [num(r.d), r]));
  const hr = new Map(hourRows.map((r) => [num(r.h), r]));
  const dist = [1, 2, 3, 4, 5].map((s) => num(fbDist.find((r) => num(r.rating) === s)?.n));

  // Tiêu hao nguyên liệu dự kiến = số phần bán × định lượng
  const importedQty = new Map(imports.map((r) => [num(r.ingredient_id), num(r.qty)]));
  const usageMap = new Map<number, IngredientUsage>();
  for (const it of curItems) {
    if (!it.menu_item_id) continue;
    for (const line of book.recipes.get(it.menu_item_id) ?? []) {
      const u = usageMap.get(line.ingredient_id) ?? {
        ingredient_id: line.ingredient_id, name: line.name, unit: line.unit, used: 0,
        imported: importedQty.get(line.ingredient_id) ?? 0,
        unit_cost: Math.round(book.ingredientCost.get(line.ingredient_id) ?? 0), used_cost: 0,
      };
      u.used += line.quantity * it.qty;
      usageMap.set(line.ingredient_id, u);
    }
  }
  const usage = [...usageMap.values()].map((u) => ({
    ...u, used: round(u.used, 3), used_cost: Math.round(u.used * (book.ingredientCost.get(u.ingredient_id) ?? 0)),
  })).sort((a, b) => b.used_cost - a.used_cost);

  return {
    current, previous, previous_full_revenue: num(prevFull.revenue),
    monthly: charts ? await monthly(to, book) : [],
    weekday: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ day: d, orders: num(wd.get(d)?.orders), revenue: num(wd.get(d)?.revenue) })),
    hours: Array.from({ length: 24 }, (_, h) => ({ hour: h, orders: num(hr.get(h)?.orders), revenue: num(hr.get(h)?.revenue) })),
    ...dish,
    feedback: {
      distribution: dist,
      recent: fbRecent.map((r) => ({ ...r, rating: num(r.rating) }) as Feedback),
      by_dish: dish.dishes.filter((d) => d.feedback_count).map((d) => ({ name: d.name, avg: d.avg_rating!, count: d.feedback_count }))
        .sort((a, b) => a.avg - b.avg),
    },
    usage,
    deep,
    missing_tables: MissingTables.hit,
  };
}

/* ---------- Phân tích chuyên sâu (trang Báo cáo) ---------- */
const BUCKETS: [string, number][] = [['< 50k', 50_000], ['50–100k', 100_000], ['100–200k', 200_000], ['200–500k', 500_000], ['≥ 500k', Infinity]];

async function deepAnalytics(from: string, to: string, prev: { from: string; to: string }): Promise<DeepAnalytics> {
  const end = endAt(to);
  const range = [from, end];
  const [[o], [c], totals, custs, [lost], pairs] = await Promise.all([
    query<RowDataPacket>(
      `SELECT COALESCE(SUM(CASE WHEN custom_amount = 0 THEN items_total ELSE 0 END), 0) AS items_total,
              COALESCE(SUM(custom_amount), 0) AS custom_amount, COALESCE(SUM(ship_fee), 0) AS ship_fee,
              COALESCE(SUM(discount), 0) AS discount, COALESCE(SUM(discount > 0), 0) AS discount_orders,
              COALESCE(SUM(address <> ''), 0) AS delivery_orders, COALESCE(SUM(address = ''), 0) AS pickup_orders,
              COALESCE(SUM(CASE WHEN paid_at IS NOT NULL AND paid_method = 'cash' THEN paid_amount ELSE 0 END), 0) AS paid_cash,
              COALESCE(SUM(CASE WHEN paid_at IS NOT NULL AND paid_method = 'bank' THEN paid_amount ELSE 0 END), 0) AS paid_bank,
              COALESCE(SUM(paid_at IS NULL), 0) AS unpaid_orders,
              COALESCE(SUM(CASE WHEN paid_at IS NULL THEN total ELSE 0 END), 0) AS unpaid_value
         FROM orders WHERE status <> 'cancelled' AND created_at >= ? AND created_at < ?`, range),
    query<RowDataPacket>(
      `SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS value FROM orders
        WHERE status = 'cancelled' AND created_at >= ? AND created_at < ?`, range),
    query<RowDataPacket>(
      `SELECT total FROM orders WHERE status <> 'cancelled' AND created_at >= ? AND created_at < ?`, range),
    query<RowDataPacket>(
      `SELECT o.customer_name AS name, COUNT(*) AS orders, SUM(o.total) AS revenue, MAX(o.created_at) AS last_at, f.first_at
         FROM orders o
         JOIN (SELECT customer_name, MIN(created_at) AS first_at FROM orders WHERE status <> 'cancelled' GROUP BY customer_name) f
           ON f.customer_name = o.customer_name
        WHERE o.status <> 'cancelled' AND o.created_at >= ? AND o.created_at < ?
        GROUP BY o.customer_name, f.first_at
        ORDER BY revenue DESC`, range),
    query<RowDataPacket>(
      `SELECT COUNT(DISTINCT p.customer_name) AS n FROM orders p
        WHERE p.status <> 'cancelled' AND p.created_at >= ? AND p.created_at < ?
          AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.status <> 'cancelled' AND o.customer_name = p.customer_name
                            AND o.created_at >= ? AND o.created_at < ?)`, [prev.from, endAt(prev.to), from, end]),
    query<RowDataPacket>(
      `SELECT a.name AS a, b.name AS b, COUNT(DISTINCT a.order_id) AS n
         FROM order_items a
         JOIN order_items b ON b.order_id = a.order_id AND a.name < b.name
         JOIN orders o ON o.id = a.order_id AND o.status <> 'cancelled'
        WHERE o.created_at >= ? AND o.created_at < ?
        GROUP BY a.name, b.name HAVING n >= 2
        ORDER BY n DESC LIMIT 8`, range),
  ]);

  const buckets = BUCKETS.map(([label]) => ({ label, orders: 0, revenue: 0 }));
  for (const r of totals) {
    const t = num(r.total);
    const i = BUCKETS.findIndex(([, max]) => t < max);
    buckets[i].orders += 1;
    buckets[i].revenue += t;
  }

  // dateStrings: true → so sánh chuỗi 'YYYY-MM-DD…' là đủ
  const isNew = (r: RowDataPacket) => String(r.first_at).slice(0, 10) >= from;
  let newCustomers = 0, newRevenue = 0, returningRevenue = 0, oneTime = 0;
  for (const r of custs) {
    if (isNew(r)) { newCustomers++; newRevenue += num(r.revenue); } else returningRevenue += num(r.revenue);
    if (num(r.orders) === 1) oneTime++;
  }

  return {
    orders: {
      items_total: num(o.items_total), custom_amount: num(o.custom_amount), ship_fee: num(o.ship_fee), discount: num(o.discount),
      discount_orders: num(o.discount_orders), delivery_orders: num(o.delivery_orders), pickup_orders: num(o.pickup_orders),
      cancelled: num(c.n), cancelled_value: num(c.value),
      paid_cash: num(o.paid_cash), paid_bank: num(o.paid_bank), unpaid_orders: num(o.unpaid_orders), unpaid_value: num(o.unpaid_value),
      buckets,
    },
    customers: {
      new_customers: newCustomers, new_revenue: newRevenue, returning_revenue: returningRevenue,
      one_time: oneTime, lost: num(lost.n),
      top: custs.filter((r) => String(r.name).trim()).slice(0, 8).map((r) => ({
        name: r.name, orders: num(r.orders), revenue: num(r.revenue), last_at: String(r.last_at), is_new: isNew(r),
      })),
    },
    pairs: pairs.map((r) => ({ a: r.a, b: r.b, orders: num(r.n) })),
  };
}

/** Doanh thu / chi phí 12 tháng gần nhất tính tới tháng của ngày `to`. */
async function monthly(to: string, book: CostBook) {
  const [y, m] = to.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 12, 1));
  const from = iso(start);
  const [orders, imports, items] = await Promise.all([
    query<RowDataPacket>(
      `SELECT DATE_FORMAT(created_at, '%Y-%m') AS mo, COUNT(*) AS orders, SUM(total) AS revenue
         FROM orders WHERE status <> 'cancelled' AND created_at >= ? AND created_at < ${END} GROUP BY mo`, [from, to]),
    query<RowDataPacket>(
      `SELECT DATE_FORMAT(imported_at, '%Y-%m') AS mo, SUM(total) AS cost
         FROM stock_imports WHERE imported_at BETWEEN ? AND ? GROUP BY mo`, [from, to]),
    query<RowDataPacket>(
      `SELECT DATE_FORMAT(o.created_at, '%Y-%m') AS mo, oi.menu_item_id, SUM(oi.qty) AS qty
         FROM order_items oi JOIN orders o ON o.id = oi.order_id AND o.status <> 'cancelled'
        WHERE o.created_at >= ? AND o.created_at < ${END} AND oi.menu_item_id IS NOT NULL
        GROUP BY mo, oi.menu_item_id`, [from, to]),
  ]);
  const cogs = new Map<string, number>();
  for (const r of items) cogs.set(r.mo, (cogs.get(r.mo) ?? 0) + num(r.qty) * (book.dishCost.get(num(r.menu_item_id)) ?? 0));
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 12 + i, 1));
    const mo = iso(d).slice(0, 7);
    const o = orders.find((r) => r.mo === mo);
    return {
      month: mo, orders: num(o?.orders), revenue: num(o?.revenue),
      import_cost: num(imports.find((r) => r.mo === mo)?.cost), cogs: Math.round(cogs.get(mo) ?? 0),
    };
  });
}
