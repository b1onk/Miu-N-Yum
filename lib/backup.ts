import 'server-only';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { ResultSetHeader } from 'mysql2';
import { ApiError, MAX_ID } from './api';
import { isStatus, orderTotal } from './order-status';
import { isSize } from './sizes';
import { isPromoKind } from './promotions';
import { query, transaction, type PoolConnection, type RowDataPacket } from './db';

/* Sao lưu / khôi phục.
 *  - File bản 4 chứa MỌI dữ liệu kinh doanh, giữ nguyên ID nên các liên kết (định lượng, feedback, đơn) không đứt.
 *    Không chứa tài khoản, phiên đăng nhập, nhật ký.
 *  - Khôi phục = cập nhật theo ID + xoá dòng không có trong file, thay vì xoá sạch rồi thêm lại.
 *    (Xoá sạch thực đơn sẽ kéo theo mất định lượng và liên kết feedback.)
 *  - Bảng nào KHÔNG có trong file thì giữ nguyên.
 *  - File cũ (bản 1–2 của app HTML, ID dạng UUID): khớp khách / món theo tên để giữ ID đang dùng. */

type Row = Record<string, unknown>;
const VERSION = 5;
const MAX_ROWS = 20_000;
const TABLES = ['customers', 'menu', 'orders', 'ingredients', 'imports', 'recipes', 'feedback', 'transfers'] as const;

export async function exportData(conn?: PoolConnection) {
  const q = async (sql: string) => (conn ? (await conn.query<RowDataPacket[]>(sql))[0] : query<RowDataPacket>(sql));
  // Trong transaction phải chạy lần lượt trên 1 kết nối
  const customers = await q('SELECT id, name, balance, pending, created_at FROM customers ORDER BY id');
  const menu = await q('SELECT id, name, price, price_small, price_large, created_at FROM menu_items ORDER BY id');
  const orders = await q('SELECT * FROM orders ORDER BY id');
  const items = await q('SELECT order_id, menu_item_id, name, price, qty, size FROM order_items ORDER BY id');
  const ingredients = await q('SELECT id, name, unit, min_qty, counted_qty, counted_at, created_at FROM ingredients ORDER BY id');
  const imports = await q(`SELECT id, ingredient_id, quantity, unit_price, total, supplier, note, imported_at, created_by, created_at
                             FROM stock_imports ORDER BY id`);
  const recipes = await q('SELECT menu_item_id, ingredient_id, quantity FROM recipe_items ORDER BY menu_item_id, ingredient_id');
  const feedback = await q(`SELECT id, order_id, customer_id, customer_name, menu_item_id, item_name, rating, comment, created_by, created_at
                              FROM feedback ORDER BY id`);
  const transfers = await q(`SELECT provider_id, gateway, account_number, amount, content, reference_code, transferred_at, order_id, created_at
                               FROM bank_transfers ORDER BY id`);
  const byOrder = new Map<number, Row[]>();
  for (const { order_id, ...i } of items) {
    const list = byOrder.get(order_id);
    if (list) list.push(i);
    else byOrder.set(order_id, [i]);
  }
  return {
    version: VERSION,
    exportedAt: new Date().toISOString(),
    customers,
    menu,
    orders: orders.map((o) => ({
      id: o.id, createdAt: o.created_at, createdBy: o.created_by, name: o.customer_name, phone: o.phone, address: o.address,
      items: byOrder.get(o.id) ?? [],
      itemsTotal: o.items_total, custom: o.custom_amount, customNote: o.custom_note, ship: o.ship_fee, discount: o.discount, total: o.total,
      status: o.status, paidAt: o.paid_at, paidMethod: o.paid_method, paidAmount: o.paid_amount,
      customerId: o.customer_id, pointsAdded: o.points_added,
      promoId: o.promo_id, promoName: o.promo_name, promoKind: o.promo_kind, promoAmount: o.promo_amount,
    })),
    ingredients, imports, recipes, feedback, transfers,
  };
}

/* ---------- Bản chụp trước khi khôi phục ---------- */
const KEEP_POINTS = 5;

async function saveRestorePoint(conn: PoolConnection, username: string): Promise<number> {
  const data = gzipSync(JSON.stringify(await exportData(conn)));
  const [res] = await conn.query<ResultSetHeader>(
    'INSERT INTO restore_points (created_by, size, data) VALUES (?, ?, ?)', [username, data.length, data]);
  const [old] = await conn.query<RowDataPacket[]>('SELECT id FROM restore_points ORDER BY id DESC LIMIT 100');
  const drop = old.slice(KEEP_POINTS).map((r) => r.id);
  if (drop.length) await conn.query('DELETE FROM restore_points WHERE id IN (?)', [drop]);
  return res.insertId;
}

export const listRestorePoints = () =>
  query<RowDataPacket>('SELECT id, created_by, size, created_at FROM restore_points ORDER BY id DESC LIMIT 20');

export async function readRestorePoint(id: number): Promise<string> {
  const [row] = await query<RowDataPacket>('SELECT data FROM restore_points WHERE id = ?', [id]);
  if (!row) throw new ApiError(404, 'Không tìm thấy bản chụp.');
  return gunzipSync(row.data as Buffer).toString('utf8');
}

/* ---------- Làm sạch dữ liệu trong file ---------- */
const toNumber = (v: unknown) => (typeof v === 'number' || typeof v === 'string' ? Number(v) : NaN);
const n = (v: unknown, max = 1e13) => Math.min(max, Math.max(0, Math.floor(toNumber(v) || 0)));
const dec = (v: unknown) => { const x = toNumber(v); return Number.isFinite(x) && x > 0 ? Math.min(x, 1e9) : 0; };
const s = (v: unknown, max: number) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
const id = (v: unknown) => { const x = toNumber(v); return Number.isInteger(x) && x > 0 && x <= MAX_ID ? x : null; };
const fold = (v: string) => v.toLocaleLowerCase('vi');
const isRow = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);

/** Chuyển "2025-10-17T10:00:00.000Z" (bản cũ) hoặc "2025-10-17 17:00:00" thành DATETIME giờ địa phương. */
function toDateTime(v: unknown): string {
  const raw = typeof v === 'string' ? v : '';
  const plain = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/.exec(raw);
  if (plain && !Number.isNaN(Date.parse(`${plain[1]}T${plain[2]}Z`))) return raw;
  const t = plain ? NaN : Date.parse(raw);
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(process.env.DB_TIMEZONE || '+07:00');
  const off = m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 420;
  return new Date((Number.isNaN(t) ? Date.now() : t) + off * 60_000).toISOString().slice(0, 19).replace('T', ' ');
}

function toDate(v: unknown): string | null {
  const d = typeof v === 'string' ? v.slice(0, 10) : '';
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) ? d : null;
}

/* ---------- Ghi theo lô ---------- */
async function bulk(conn: PoolConnection, sql: string, rows: unknown[][], tail = '') {
  for (let i = 0; i < rows.length; i += 500) await conn.query(`${sql} VALUES ? ${tail}`, [rows.slice(i, i + 500)]);
}
const onDup = (cols: string[]) => 'ON DUPLICATE KEY UPDATE ' + cols.map((c) => `${c} = VALUES(${c})`).join(', ');

async function deleteMissing(conn: PoolConnection, table: 'customers' | 'menu_items' | 'ingredients' | 'orders', keep: Set<number>) {
  const [rows] = await conn.query<RowDataPacket[]>(`SELECT id FROM ${table}`);
  const drop = rows.map((r) => Number(r.id)).filter((x) => !keep.has(x));
  for (let i = 0; i < drop.length; i += 1000) await conn.query(`DELETE FROM ${table} WHERE id IN (?)`, [drop.slice(i, i + 1000)]);
}

/** Gán ID cho từng dòng: giữ ID trong file (bản ≥ 3); file cũ thì khớp theo tên với dòng đang có; còn lại null = thêm mới. */
async function matchIds(conn: PoolConnection, table: 'customers' | 'menu_items', rows: Row[], keepIds: boolean) {
  const free = new Map<string, number[]>();
  if (!keepIds) {
    const [cur] = await conn.query<RowDataPacket[]>(`SELECT id, name FROM ${table} ORDER BY id`);
    for (const c of cur) free.set(fold(c.name), [...(free.get(fold(c.name)) ?? []), Number(c.id)]);
  }
  const used = new Set<number>();
  return rows.map((r) => {
    const candidate = keepIds ? id(r.id) : free.get(fold(s(r.name, 100)))?.shift() ?? null;
    const rowId = candidate !== null && !used.has(candidate) ? candidate : null;
    if (rowId !== null) used.add(rowId);
    return { row: r, rowId };
  });
}

/** Cập nhật dòng có ID theo lô, thêm từng dòng chưa có ID. Trả về ánh xạ ID trong file → ID thật. */
async function upsert(conn: PoolConnection, table: 'customers' | 'menu_items', cols: string[],
  list: { row: Row; rowId: number | null }[], values: (r: Row) => unknown[]) {
  await deleteMissing(conn, table, new Set(list.flatMap((x) => (x.rowId === null ? [] : [x.rowId]))));
  const map = new Map<string, number>();
  const known = list.filter((x) => x.rowId !== null);
  await bulk(conn, `INSERT INTO ${table} (id, ${cols.join(', ')})`, known.map((x) => [x.rowId, ...values(x.row)]), onDup(cols));
  for (const x of known) map.set(String(x.row.id), x.rowId!);
  for (const x of list) {
    if (x.rowId !== null) continue;
    const [res] = await conn.query<ResultSetHeader>(`INSERT INTO ${table} (${cols.join(', ')}) VALUES ?`, [[values(x.row)]]);
    map.set(String(x.row.id), res.insertId);
  }
  return map;
}

export async function restoreData(input: unknown, user: { uid: number; username: string }) {
  const obj = (Array.isArray(input) ? { customers: input } : input) as Row;
  if (!isRow(obj) || !Array.isArray(obj.customers)) throw new ApiError(400, 'File không có danh sách khách hàng.');
  const rows = {} as Record<(typeof TABLES)[number], Row[] | null>;
  for (const key of TABLES) {
    const list = obj[key];
    if (Array.isArray(list) && list.length > MAX_ROWS) throw new ApiError(413, `File sao lưu có quá nhiều dòng (${key} tối đa ${MAX_ROWS}).`);
    rows[key] = Array.isArray(list) ? list.filter(isRow) : null;
  }
  // Chặn file rỗng / hỏng xoá sạch dữ liệu
  const named = (list: Row[] | null) => (list ?? []).filter((r) => s(r.name, 100));
  const customers = named(rows.customers);
  const menu = rows.menu && named(rows.menu);
  const orders = rows.orders && named(rows.orders);
  if (!customers.length && !menu?.length && !orders?.length) throw new ApiError(400, 'File sao lưu rỗng, không có gì để nhập.');
  const keepIds = n(obj.version) >= 3;
  const exact = n(obj.version) >= 4; // file đủ thông tin → giữ nguyên cả giá trị trống, không suy đoán

  return transaction(async (conn) => {
    const point = await saveRestorePoint(conn, user.username);
    const [users] = await conn.query<RowDataPacket[]>('SELECT id FROM users');
    const userIds = new Set(users.map((u) => Number(u.id)));
    const author = (v: unknown) => { const x = id(v); return x !== null && userIds.has(x) ? x : exact ? null : user.uid; };

    const customerMap = await upsert(conn, 'customers', ['name', 'balance', 'pending', 'created_at'],
      await matchIds(conn, 'customers', customers, keepIds),
      (c) => [s(c.name, 100), n(c.balance), n(c.pending, 1e9), toDateTime(c.created_at)]);

    let menuMap: Map<string, number> | null = null;
    if (menu) {
      // File trước khi có size: không đụng tới giá size đang dùng
      const sized = menu.some((m) => 'price_small' in m || 'price_large' in m);
      menuMap = await upsert(conn, 'menu_items', ['name', 'price', 'created_at', ...(sized ? ['price_small', 'price_large'] : [])],
        await matchIds(conn, 'menu_items', menu, keepIds),
        (m) => [s(m.name, 100), n(m.price), toDateTime(m.created_at), ...(sized ? [n(m.price_small) || null, n(m.price_large) || null] : [])]);
    }
    const [menuRows] = await conn.query<RowDataPacket[]>('SELECT id, name FROM menu_items');
    const menuIds = new Set(menuRows.map((m) => Number(m.id)));
    const menuByName = new Map(menuRows.map((m) => [fold(m.name), Number(m.id)]));
    const menuRef = (v: unknown, name: string) => {
      const x = keepIds ? id(v) : menuMap?.get(String(v)) ?? null;
      return x !== null && menuIds.has(x) ? x : exact ? null : menuByName.get(fold(name)) ?? null;
    };

    // Nguyên liệu trước, rồi tới phiếu nhập và định lượng (chỉ file bản ≥ 3 mới có)
    if (rows.ingredients && keepIds) {
      const seen = new Set<string>();
      const list = rows.ingredients.filter((i) => {
        const name = fold(s(i.name, 100));
        if (id(i.id) === null || !name || seen.has(name) || seen.has('#' + id(i.id))) return false;
        seen.add(name).add('#' + id(i.id));
        return true;
      });
      const keep = new Set(list.map((i) => id(i.id)!));
      if (rows.imports) await conn.query('DELETE FROM stock_imports');
      // Không có phiếu nhập trong file thì giữ các nguyên liệu đang được phiếu nhập dùng
      else for (const r of (await conn.query<RowDataPacket[]>('SELECT DISTINCT ingredient_id AS id FROM stock_imports'))[0]) keep.add(Number(r.id));
      await deleteMissing(conn, 'ingredients', keep);
      // Tên là UNIQUE: đổi tên tạm để file hoán đổi tên giữa 2 nguyên liệu không bị trùng
      await conn.query("UPDATE ingredients SET name = CONCAT('~tmp~', id) WHERE id IN (?)", [list.length ? list.map((i) => id(i.id)) : [0]]);
      const counted = list.some((i) => 'counted_at' in i || 'min_qty' in i);
      const ingCols = ['name', 'unit', 'created_at', ...(counted ? ['min_qty', 'counted_qty', 'counted_at'] : [])];
      await bulk(conn, `INSERT INTO ingredients (id, ${ingCols.join(', ')})`,
        list.map((i) => [id(i.id), s(i.name, 100), s(i.unit, 20) || 'kg', toDateTime(i.created_at),
          ...(counted ? [i.min_qty == null ? null : dec(i.min_qty), i.counted_at ? dec(i.counted_qty) : null, i.counted_at ? toDateTime(i.counted_at) : null] : [])]), onDup(ingCols));
      const ingIds = new Set(list.map((i) => id(i.id)!));
      if (rows.imports) {
        await bulk(conn, `INSERT INTO stock_imports
            (id, ingredient_id, quantity, unit_price, total, supplier, note, imported_at, created_by, created_at)`,
        rows.imports.filter((i) => ingIds.has(id(i.ingredient_id) ?? 0) && dec(i.quantity) > 0 && toDate(i.imported_at))
          .map((i) => [id(i.id), id(i.ingredient_id), dec(i.quantity), n(i.unit_price), n(i.total), s(i.supplier, 150), s(i.note, 300),
            toDate(i.imported_at), author(i.created_by), toDateTime(i.created_at)]));
      }
      if (rows.recipes) {
        await conn.query('DELETE FROM recipe_items');
        await bulk(conn, 'INSERT INTO recipe_items (menu_item_id, ingredient_id, quantity)',
          rows.recipes.filter((r) => menuIds.has(id(r.menu_item_id) ?? 0) && ingIds.has(id(r.ingredient_id) ?? 0) && dec(r.quantity) > 0)
            .map((r) => [id(r.menu_item_id), id(r.ingredient_id), Math.min(dec(r.quantity), 1e6)]), onDup(['quantity']));
      }
    }

    if (orders) {
      await conn.query('DELETE FROM order_items');
      const used = new Set<number>();
      const list = orders.map((o) => {
        const x = keepIds ? id(o.id) : null;
        const rowId = x !== null && !used.has(x) ? x : null;
        if (rowId !== null) used.add(rowId);
        return { o, rowId };
      });
      await deleteMissing(conn, 'orders', used);
      const lines: unknown[][] = [];
      const cols = ['customer_name', 'phone', 'address', 'items_total', 'custom_amount', 'custom_note', 'total',
        'customer_id', 'points_added', 'created_by', 'created_at', 'ship_fee', 'discount', 'status', 'paid_at', 'paid_method', 'paid_amount',
        'promo_id', 'promo_name', 'promo_kind', 'promo_amount'];
      const prepared = list.map(({ o, rowId }) => {
        const items = (Array.isArray(o.items) ? o.items.slice(0, 200) : []).filter((l) => isRow(l) && s(l.name, 100)) as Row[];
        const clean = items.map((l) => ({
          menu: menuRef(l.menu_item_id, s(l.name, 100)), name: s(l.name, 100), price: n(l.price, 1e10), qty: Math.max(1, n(l.qty, 1e5)),
          size: isSize(l.size) ? l.size : '',
        }));
        const itemsTotal = clean.reduce((t, l) => t + l.price * l.qty, 0);
        const custom = n(o.custom);
        const ship = n(o.ship);
        const discount = n(o.discount);
        const total = custom || itemsTotal ? orderTotal(itemsTotal, custom, ship, discount) : n(o.total);
        // File trước khi có trạng thái: coi như đã giao xong và đã trả tiền
        const tracked = isStatus(o.status);
        return {
          rowId, clean,
          values: [s(o.name, 100), s(o.phone, 20), s(o.address, 300), itemsTotal, custom, s(o.customNote, 200), total,
            o.customerId != null ? customerMap.get(String(o.customerId)) ?? null : null, n(o.pointsAdded), author(o.createdBy), toDateTime(o.createdAt),
            ship, discount, tracked ? o.status : 'done', tracked ? (o.paidAt ? toDateTime(o.paidAt) : null) : toDateTime(o.createdAt),
            o.paidMethod === 'cash' || o.paidMethod === 'bank' ? o.paidMethod : '', tracked ? n(o.paidAmount) : total,
            id(o.promoId), s(o.promoName, 100), isPromoKind(o.promoKind) ? o.promoKind : '', n(o.promoAmount)],
        };
      });
      const known = prepared.filter((p) => p.rowId !== null);
      await bulk(conn, `INSERT INTO orders (id, ${cols.join(', ')})`, known.map((p) => [p.rowId, ...p.values]), onDup(cols));
      for (const p of prepared) {
        let orderId = p.rowId;
        if (orderId === null) {
          const [res] = await conn.query<ResultSetHeader>(`INSERT INTO orders (${cols.join(', ')}) VALUES ?`, [[p.values]]);
          orderId = res.insertId;
        }
        for (const l of p.clean) lines.push([orderId, l.menu, l.name, l.price, l.qty, l.size]);
      }
      await bulk(conn, 'INSERT INTO order_items (order_id, menu_item_id, name, price, qty, size)', lines);
    }

    if (rows.feedback && keepIds) {
      const [orderRows] = await conn.query<RowDataPacket[]>('SELECT id FROM orders');
      const orderIds = new Set(orderRows.map((o) => Number(o.id)));
      const customerIds = new Set(customerMap.values());
      const ref = (v: unknown, set: Set<number>) => { const x = id(v); return x !== null && set.has(x) ? x : null; };
      await conn.query('DELETE FROM feedback');
      await bulk(conn, `INSERT INTO feedback
          (id, order_id, customer_id, customer_name, menu_item_id, item_name, rating, comment, created_by, created_at)`,
      rows.feedback.map((f) => [id(f.id), ref(f.order_id, orderIds), ref(f.customer_id, customerIds), s(f.customer_name, 100),
        ref(f.menu_item_id, menuIds), s(f.item_name, 100), Math.min(5, Math.max(1, n(f.rating))), s(f.comment, 500),
        author(f.created_by), toDateTime(f.created_at)]));
    }

    // Giao dịch ngân hàng chỉ bổ sung, không bao giờ xoá hay sửa
    if (rows.transfers) {
      await bulk(conn, `INSERT INTO bank_transfers
          (provider_id, gateway, account_number, amount, content, reference_code, transferred_at, order_id, created_at)`,
      rows.transfers.filter((t) => Number.isSafeInteger(toNumber(t.provider_id)) && toNumber(t.provider_id) > 0)
        .map((t) => [toNumber(t.provider_id), s(t.gateway, 50), s(t.account_number, 30), n(t.amount), s(t.content, 500),
          s(t.reference_code, 100), toDateTime(t.transferred_at), id(t.order_id), toDateTime(t.created_at)]),
      'ON DUPLICATE KEY UPDATE provider_id = VALUES(provider_id)');
    }
    return { customers: customers.length, menu: menu?.length ?? 0, orders: orders?.length ?? 0, restorePoint: point };
  });
}
