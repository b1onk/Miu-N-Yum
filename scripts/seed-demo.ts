// Dữ liệu mẫu để thử mọi chức năng (báo cáo, cố vấn, dự báo, kho, định lượng, feedback, tích điểm, chuyển khoản):
//   npm run db:seed                → nạp vào database đang trống (từ xa: thêm --prod). Có dữ liệu rồi thì dừng.
//   npm run db:seed -- --clean     → chỉ xoá dữ liệu mẫu (từ xa: thêm --prod), giữ nguyên dữ liệu thật
//   npm run db:seed -- --dry       → chỉ tạo và in thống kê, không kết nối database
// Không đụng tới tài khoản đăng nhập. Nhận biết dữ liệu mẫu: tên khách "... mẫu", nhà cung cấp "... mẫu", chuyển khoản TEST.
import 'dotenv/config';
import mysql from 'mysql2/promise';
import { sslConfig } from '../lib/ssl';
import { applyRewards } from '../lib/rewards';
import { guardRemote } from './guard';

const DAYS = 200; // đủ quý này + quý trước
const TZ = process.env.DB_TIMEZONE || '+07:00';
const off = (Number(TZ.slice(1, 3)) * 60 + Number(TZ.slice(4, 6))) * (TZ[0] === '-' ? -1 : 1);
const nowLocal = new Date(Date.now() + off * 60_000); // dùng các hàm UTC trên mốc này = giờ địa phương
const sqlTime = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');

// Ngẫu nhiên có hạt giống: mỗi lần nạp trong cùng ngày ra gần như cùng dữ liệu
let seed = 20220;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
function weighted(ws: number[]) {
  let r = rnd() * ws.reduce((a, b) => a + b, 0);
  const i = ws.findIndex((w) => (r -= w) < 0);
  return i < 0 ? ws.length - 1 : i;
}

// [tên, đơn vị, đơn giá, số ngày giữa 2 lần nhập]
const INGREDIENTS: [string, string, number, number][] = [
  ['Trà đen', 'kg', 180_000, 21], ['Sữa tươi', 'lít', 32_000, 5], ['Trân châu', 'kg', 45_000, 10],
  ['Đường', 'kg', 22_000, 21], ['Đào ngâm', 'kg', 85_000, 12], ['Bột matcha', 'kg', 650_000, 30],
  ['Cà phê hạt', 'kg', 220_000, 14], ['Bánh tráng', 'kg', 60_000, 10], ['Gà viên', 'kg', 95_000, 5],
  ['Khoai tây', 'kg', 38_000, 7],
];
// [tên, giá, độ bán, điểm feedback TB, định lượng {thứ tự nguyên liệu: lượng}]
// Trà đào đang trend, bánh tráng trộn giảm + bị chê, gà viên lãi thấp, bạc xỉu chưa có định lượng.
const MENU: [string, number, number, number, Record<number, number>][] = [
  ['Trà sữa trân châu', 35_000, 10, 4.6, { 0: 0.012, 1: 0.15, 2: 0.05, 3: 0.025 }],
  ['Trà đào', 32_000, 6, 4.7, { 0: 0.01, 3: 0.025, 4: 0.07 }],
  ['Matcha latte', 42_000, 4, 4.8, { 1: 0.18, 3: 0.02, 5: 0.006 }],
  ['Cà phê sữa', 25_000, 7, 4.3, { 1: 0.03, 3: 0.015, 6: 0.02 }],
  ['Bánh tráng trộn', 25_000, 6, 3.1, { 7: 0.1 }],
  ['Gà viên chiên', 38_000, 6, 4.4, { 8: 0.2 }],
  ['Khoai tây chiên', 30_000, 5, 4.1, { 9: 0.2 }],
  ['Bạc xỉu', 29_000, 3, 4.5, {}],
  ['Sữa tươi trân châu đường đen', 39_000, 2, 4.9, { 1: 0.2, 2: 0.06, 3: 0.04 }],
];
const WEIGHT_SUM = MENU.reduce((s, m) => s + m[2], 0);
const NAMES = ['An', 'Bình', 'Chi', 'Dung', 'Giang', 'Hà', 'Hương', 'Khánh', 'Lan', 'Linh', 'Mai', 'Minh', 'Nam', 'Ngọc', 'Phương',
  'Quân', 'Thảo', 'Trang', 'Tú', 'Vy'].flatMap((n, i) => [`${n} mẫu`, ...(i % 2 ? [`${n} mẫu 2`] : [])]);
const SUPPLIERS = ['Chợ mẫu', 'Đại lý mẫu'];
const GOOD = ['Ngon lắm!', 'Sẽ ủng hộ tiếp', 'Vị vừa miệng, giao nhanh', 'Đóng gói đẹp', ''];
const BAD = ['Hơi mặn', 'Giao chậm, món nguội', 'Ít hơn lần trước', 'Vị không như mọi khi', ''];
const HOURS = [1, 2, 3, 4, 2, 2, 4, 5, 3, 2, 4, 6, 5, 2]; // 8h → 21h

type Row = unknown[];
function generate() {
  const orders: Row[] = [], items: Row[] = [], feedback: Row[] = [], imports: Row[] = [], transfers: Row[] = [];
  const customers = new Map<string, { id: number; balance: number; pending: number; at: string }>();
  let orderId = 0, revenue = 0, skipped = 0;
  const today = Date.UTC(nowLocal.getUTCFullYear(), nowLocal.getUTCMonth(), nowLocal.getUTCDate());

  for (let ago = DAYS; ago >= 0; ago--) {
    const day = today - ago * 86_400_000;
    const dow = new Date(day).getUTCDay();
    const trend = 0.7 + 0.5 * (1 - ago / DAYS);
    const count = Math.max(1, Math.round((dow === 0 || dow === 6 ? 13 : dow === 1 ? 6 : 8) * trend * (0.8 + rnd() * 0.4)));
    const times = Array.from({ length: count },
      () => day + (8 + weighted(HOURS)) * 3_600_000 + int(0, 3599) * 1000).sort((a, b) => a - b);
    // Hôm nay: bỏ giờ chưa tới. Nếu chưa tới giờ mở cửa vẫn có 1 đơn để trang "hôm nay" không trống.
    let list = times.filter((t) => t <= nowLocal.getTime());
    if (!list.length) list = [Math.max(day, nowLocal.getTime() - 60_000)];

    for (const t of list) {
      const at = sqlTime(new Date(t));
      const id = ++orderId;
      const name = NAMES[Math.min(NAMES.length - 1, Math.floor(NAMES.length * rnd() ** 1.6))];
      const recent = ago < 25;
      const chosen = new Map<number, number>();
      for (let k = int(1, 3); k > 0; k--) {
        const m = weighted(MENU.map(([, , w], i) => (recent && i === 1 ? w * 2.5 : recent && i === 4 ? w * 0.4 : w)));
        chosen.set(m, (chosen.get(m) ?? 0) + (rnd() < 0.2 ? 2 : 1));
      }
      let itemsTotal = 0;
      for (const [m, qty] of chosen) {
        itemsTotal += MENU[m][1] * qty;
        items.push([id, m + 1, MENU[m][0], MENU[m][1], qty]);
      }
      const custom = rnd() < 0.05 ? Math.max(10_000, itemsTotal - 5_000) : 0;
      const total = custom || itemsTotal;
      revenue += total;

      // Vài đơn gần đây chưa cộng điểm, để thử nút cộng điểm
      let customerId: number | null = null, points = 0;
      if (ago < 3 && rnd() < 0.2) skipped++;
      else {
        const c = customers.get(name) ?? { id: customers.size + 1, balance: 0, pending: 0, at };
        customers.set(name, c);
        Object.assign(c, applyRewards(c.balance + total, c.pending));
        customerId = c.id;
        points = total;
      }
      orders.push([id, name, rnd() < 0.6 ? `0900000${String(NAMES.indexOf(name)).padStart(3, '0')}` : '',
        rnd() < 0.4 ? `${int(1, 200)} Đường Mẫu` : '', itemsTotal, custom, custom ? 'Giảm giá khách quen' : '', total, customerId, points, at]);

      const later = sqlTime(new Date(Math.min(t + int(1, 20) * 3_600_000, nowLocal.getTime())));
      if (rnd() < 0.25) {
        const whole = rnd() < 0.2;
        const m = pick([...chosen.keys()]);
        const rating = Math.min(5, Math.max(1, Math.round((whole ? 4.3 : MENU[m][3]) + (rnd() - 0.5) * 2)));
        feedback.push([id, customerId, name, whole ? null : m + 1, whole ? '' : MENU[m][0], rating, pick(rating >= 4 ? GOOD : BAD), later]);
      }
      if (rnd() < 0.35) {
        transfers.push([800_000_000 + id, 'TEST', '0000000000', total, `MAU DON ${id}`, `MAU${id}`, at, at]);
      }
    }

    // Phiếu nhập: đủ cho lượng bán tới lần nhập sau, giá tăng dần; gà viên nhập dư
    INGREDIENTS.forEach(([, , price, every], i) => {
      if ((DAYS - ago) % every) return;
      const perDay = (MENU.reduce((s, m) => s + m[2] * (m[4][i] ?? 0), 0) / WEIGHT_SUM) * 22 * trend;
      const qty = Math.max(0.5, Math.round(perDay * every * (i === 8 ? 1.9 : 1.1) * (0.9 + rnd() * 0.2) * 10) / 10);
      const unit = Math.round((price * (1 + 0.1 * (1 - ago / DAYS)) * (0.97 + rnd() * 0.06)) / 500) * 500;
      imports.push([i + 1, qty, unit, Math.round(qty * unit), pick(SUPPLIERS), '', sqlTime(new Date(day)).slice(0, 10)]);
    });
  }
  const start = sqlTime(new Date(today - DAYS * 86_400_000));
  return {
    revenue, skipped,
    tables: [
      ['customers', 'id, name, balance, pending, created_at', [...customers].map(([n, c]) => [c.id, n, c.balance, c.pending, c.at])],
      ['menu_items', 'id, name, price, created_at', MENU.map((m, i) => [i + 1, m[0], m[1], start])],
      ['ingredients', 'id, name, unit, created_at', INGREDIENTS.map((g, i) => [i + 1, g[0], g[1], start])],
      ['recipe_items', 'menu_item_id, ingredient_id, quantity',
        MENU.flatMap((m, i) => Object.entries(m[4]).map(([g, q]) => [i + 1, Number(g) + 1, q]))],
      ['stock_imports', 'ingredient_id, quantity, unit_price, total, supplier, note, imported_at', imports],
      ['orders', 'id, customer_name, phone, address, items_total, custom_amount, custom_note, total, customer_id, points_added, created_at', orders],
      ['order_items', 'order_id, menu_item_id, name, price, qty', items],
      ['feedback', 'order_id, customer_id, customer_name, menu_item_id, item_name, rating, comment, created_at', feedback],
      ['bank_transfers', 'provider_id, gateway, account_number, amount, content, reference_code, transferred_at, created_at', transfers],
    ] as [string, string, Row[]][],
  };
}

async function main() {
  const { tables, revenue, skipped } = generate();
  const report = () => {
    for (const [t, , rows] of tables) console.log(`  ${t.padEnd(16)} ${rows.length}`);
    console.log(`  Doanh thu ${revenue.toLocaleString('vi-VN')}đ · ${skipped} đơn chưa cộng điểm`);
  };
  if (process.argv.includes('--dry')) return report();

  guardRemote('db:seed');
  const database = process.env.DB_NAME || 'miunyum';
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database,
    charset: 'utf8mb4',
    ssl: sslConfig(),
  });
  try {
    await conn.query('SET time_zone = ?', [TZ]);
    await conn.beginTransaction();
    if (process.argv.includes('--clean')) {
      const del = async (sql: string, params: unknown[]) => {
        const [r] = await conn.query<mysql.ResultSetHeader>(sql, params);
        console.log(`  - ${r.affectedRows} dòng: ${sql.split(' ')[2]}`);
      };
      const dishes = MENU.map((m) => m[0]);
      await del('DELETE FROM feedback WHERE customer_name IN (?)', [NAMES]);
      await del('DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE customer_name IN (?))', [NAMES]);
      await del('DELETE FROM orders WHERE customer_name IN (?)', [NAMES]);
      await del('DELETE FROM customers WHERE name IN (?)', [NAMES]);
      await del('DELETE FROM stock_imports WHERE supplier IN (?)', [SUPPLIERS]);
      await del("DELETE FROM bank_transfers WHERE gateway = 'TEST' AND reference_code LIKE 'MAU%'", []);
      // Món / nguyên liệu mẫu đã được dùng trong đơn hoặc phiếu nhập thật thì giữ lại
      await del('DELETE FROM menu_items WHERE name IN (?) AND id NOT IN (SELECT menu_item_id FROM order_items WHERE menu_item_id IS NOT NULL)', [dishes]);
      await del(`DELETE FROM ingredients WHERE name IN (?) AND id NOT IN (SELECT ingredient_id FROM stock_imports)
                   AND id NOT IN (SELECT ingredient_id FROM recipe_items)`, [INGREDIENTS.map((g) => g[0])]);
      await conn.commit();
      return console.log('✔ Đã dọn dữ liệu mẫu.');
    }
    for (const [t] of tables) {
      const [found] = await conn.query<mysql.RowDataPacket[]>(`SELECT 1 FROM ${t} LIMIT 1`);
      if (found.length) throw new Error(`Bảng ${t} đã có dữ liệu, không nạp thêm. Dọn dữ liệu mẫu cũ: --clean`);
    }
    for (const [t, cols, rows] of tables) {
      for (let i = 0; i < rows.length; i += 500) await conn.query(`INSERT INTO ${t} (${cols}) VALUES ?`, [rows.slice(i, i + 500)]);
    }
    // Đơn mẫu đều là đơn cũ: đã xong, đã trả tiền (bảng orders trống trước khi nạp)
    await conn.query("UPDATE orders SET status = 'done', paid_at = created_at, paid_amount = total");
    await conn.commit();
    console.log(`✔ Đã nạp dữ liệu mẫu vào ${database}:`);
    report();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    await conn.end();
  }
}

main().catch((e) => { console.error('✖', (e as Error).message); process.exit(1); });
