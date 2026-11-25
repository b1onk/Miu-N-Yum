import 'server-only';
import { query, type RowDataPacket } from './db';
import { analytics } from './analytics';
import type { ImportSummary, RevenueReport, StockImport } from './types';

const num = (v: unknown) => Number(v) || 0;

/** Tổng tiền nhập kho nguyên liệu trong khoảng ngày (tính theo ngày nhập). */
export async function importSummary(from: string, to: string, ingredientId?: number): Promise<ImportSummary> {
  const filter = ingredientId ? ' AND s.ingredient_id = ?' : '';
  const params = ingredientId ? [from, to, ingredientId] : [from, to];
  const rows = await query<RowDataPacket>(
    `SELECT s.id, s.ingredient_id, i.name AS ingredient_name, i.unit, s.quantity, s.unit_price, s.total,
            s.supplier, s.note, s.imported_at
       FROM stock_imports s JOIN ingredients i ON i.id = s.ingredient_id
      WHERE s.imported_at BETWEEN ? AND ?${filter}
      ORDER BY s.imported_at DESC, s.id DESC`, params);
  const imports: StockImport[] = rows.map((r) => ({
    id: r.id, ingredient_id: r.ingredient_id, ingredient_name: r.ingredient_name, unit: r.unit,
    quantity: num(r.quantity), unit_price: num(r.unit_price), total: num(r.total),
    supplier: r.supplier, note: r.note, imported_at: String(r.imported_at).slice(0, 10),
  }));

  const map = new Map<number, ImportSummary['by_ingredient'][number]>();
  for (const s of imports) {
    const g = map.get(s.ingredient_id) ?? { ingredient_id: s.ingredient_id, name: s.ingredient_name, unit: s.unit, quantity: 0, total: 0 };
    g.quantity = Math.round((g.quantity + s.quantity) * 1000) / 1000;
    g.total += s.total;
    map.set(s.ingredient_id, g);
  }
  return {
    from, to,
    total_cost: imports.reduce((s, x) => s + x.total, 0),
    count: imports.length,
    by_ingredient: [...map.values()].sort((a, b) => b.total - a.total),
    imports,
  };
}

function eachDay(from: string, to: string): string[] {
  const days: string[] = [];
  const d = new Date(from + 'T00:00:00Z');
  const end = new Date(to + 'T00:00:00Z');
  while (d <= end && days.length < 1000) {
    days.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return days;
}

/** Báo cáo doanh thu: doanh thu đơn hàng, chi phí nhập kho, lãi gộp theo ngày. */
export async function revenueReport(from: string, to: string): Promise<RevenueReport> {
  const range = [from, to];
  const orderDays = await query<RowDataPacket>(
    `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS d, COUNT(*) AS orders, SUM(total) AS revenue,
            SUM(CASE WHEN custom_amount > 0 THEN total ELSE 0 END) AS custom_revenue
       FROM orders
      WHERE status <> 'cancelled' AND created_at >= ? AND created_at < DATE_ADD(?, INTERVAL 1 DAY)
      GROUP BY d`, range);
  const importDays = await query<RowDataPacket>(
    `SELECT DATE_FORMAT(imported_at, '%Y-%m-%d') AS d, SUM(total) AS cost
       FROM stock_imports WHERE imported_at BETWEEN ? AND ? GROUP BY d`, range);
  // Món bán chạy: số lượng tính mọi đơn; doanh thu món chỉ tính đơn không dùng tiền custom
  const top = await query<RowDataPacket>(
    `SELECT oi.name, SUM(oi.qty) AS qty,
            SUM(CASE WHEN o.custom_amount = 0 THEN oi.price * oi.qty ELSE 0 END) AS revenue
       FROM order_items oi JOIN orders o ON o.id = oi.order_id AND o.status <> 'cancelled'
      WHERE o.created_at >= ? AND o.created_at < DATE_ADD(?, INTERVAL 1 DAY)
      GROUP BY oi.name ORDER BY qty DESC, revenue DESC LIMIT 20`, range);

  const o = new Map(orderDays.map((r) => [r.d as string, r]));
  const im = new Map(importDays.map((r) => [r.d as string, num(r.cost)]));
  const daily = eachDay(from, to).map((date) => {
    const revenue = num(o.get(date)?.revenue);
    const cost = im.get(date) ?? 0;
    return { date, orders: num(o.get(date)?.orders), revenue, import_cost: cost, profit: revenue - cost };
  });

  const revenue = daily.reduce((s, d) => s + d.revenue, 0);
  const orders = daily.reduce((s, d) => s + d.orders, 0);
  const importCost = daily.reduce((s, d) => s + d.import_cost, 0);
  return {
    from, to, revenue, orders,
    avg_order: orders ? Math.round(revenue / orders) : 0,
    import_cost: importCost,
    profit: revenue - importCost,
    daily,
    top_items: top.map((t) => ({ name: t.name, qty: num(t.qty), revenue: num(t.revenue) })),
    custom_revenue: orderDays.reduce((s, r) => s + num(r.custom_revenue), 0),
  };
}

const vnDate = (iso: string) => iso.split('-').reverse().join('/');

/** Xuất báo cáo doanh thu ra file Excel (.xlsx). */
export async function revenueWorkbook(from: string, to: string): Promise<Buffer> {
  const ExcelJS = (await import('exceljs')).default;
  const [report, imports, an] = await Promise.all([revenueReport(from, to), importSummary(from, to), analytics(from, to, { charts: false })]);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'MiuNyum';
  wb.created = new Date();
  const MONEY = '#,##0" đ"';
  const header = (ws: import('exceljs').Worksheet) => {
    const row = ws.getRow(ws.rowCount);
    row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    row.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF173B32' } }; });
  };

  const sum = wb.addWorksheet('Tổng quan');
  sum.columns = [{ width: 32 }, { width: 22 }];
  sum.addRow(['BÁO CÁO DOANH THU']).font = { bold: true, size: 14 };
  sum.addRow([`Từ ${vnDate(from)} đến ${vnDate(to)}`]);
  sum.addRow([]);
  sum.addRow(['Chỉ tiêu', 'Giá trị']); header(sum);
  const lines: [string, number, boolean][] = [
    ['Số đơn hàng', report.orders, false],
    ['Doanh thu', report.revenue, true],
    ['Giá trị trung bình / đơn', report.avg_order, true],
    ['Trong đó: doanh thu đơn tiền custom', report.custom_revenue, true],
    ['Tiền nhập kho nguyên liệu', report.import_cost, true],
    ['Lãi gộp (doanh thu − nhập kho)', report.profit, true],
  ];
  for (const [label, value, money] of lines) {
    const r = sum.addRow([label, value]);
    if (money) r.getCell(2).numFmt = MONEY;
  }
  sum.getRow(sum.rowCount).font = { bold: true };

  const day = wb.addWorksheet('Theo ngày');
  day.columns = [{ width: 14 }, { width: 10 }, { width: 18 }, { width: 18 }, { width: 18 }];
  day.addRow(['Ngày', 'Số đơn', 'Doanh thu', 'Nhập kho', 'Lãi gộp']); header(day);
  for (const d of report.daily) day.addRow([vnDate(d.date), d.orders, d.revenue, d.import_cost, d.profit]);
  const t = day.addRow(['Tổng', report.orders, report.revenue, report.import_cost, report.profit]);
  t.font = { bold: true };
  [3, 4, 5].forEach((c) => { day.getColumn(c).numFmt = MONEY; });

  const top = wb.addWorksheet('Món bán chạy');
  top.columns = [{ width: 32 }, { width: 12 }, { width: 18 }];
  top.addRow(['Món', 'Số lượng', 'Doanh thu món']); header(top);
  for (const it of report.top_items) top.addRow([it.name, it.qty, it.revenue]);
  top.getColumn(3).numFmt = MONEY;

  const imp = wb.addWorksheet('Nhập kho');
  imp.columns = [{ width: 12 }, { width: 26 }, { width: 12 }, { width: 8 }, { width: 16 }, { width: 18 }, { width: 22 }, { width: 28 }];
  imp.addRow(['Ngày', 'Nguyên liệu', 'Số lượng', 'Đơn vị', 'Đơn giá', 'Thành tiền', 'Nhà cung cấp', 'Ghi chú']); header(imp);
  for (const s of imports.imports) {
    imp.addRow([vnDate(s.imported_at), s.ingredient_name, s.quantity, s.unit, s.unit_price, s.total, s.supplier, s.note]);
  }
  const it = imp.addRow(['Tổng', '', '', '', '', imports.total_cost]);
  it.font = { bold: true };
  [5, 6].forEach((c) => { imp.getColumn(c).numFmt = MONEY; });

  const dish = wb.addWorksheet('Phân tích món');
  dish.columns = [{ width: 30 }, { width: 10 }, { width: 12 }, { width: 14 }, { width: 18 }, { width: 10 }, { width: 10 }, { width: 14 }, { width: 10 }, { width: 12 }];
  dish.addRow(['Món', 'SL', 'Kỳ trước', 'Thay đổi %', 'Doanh thu', 'Sao TB', 'Lượt ĐG', 'Giá vốn/phần', 'Lãi %', 'Điểm yêu thích']); header(dish);
  for (const d of an.dishes) {
    dish.addRow([d.name, d.qty, d.prev_qty, d.growth, d.revenue, d.avg_rating, d.feedback_count, d.unit_cost || null, d.margin, d.favorite_score]);
  }
  [5, 8].forEach((c) => { dish.getColumn(c).numFmt = MONEY; });

  const fb = wb.addWorksheet('Feedback');
  fb.columns = [{ width: 18 }, { width: 22 }, { width: 26 }, { width: 8 }, { width: 60 }];
  fb.addRow(['Thời gian', 'Khách', 'Món', 'Sao', 'Nhận xét']); header(fb);
  for (const f of an.feedback.recent) fb.addRow([f.created_at, f.customer_name, f.item_name || 'Cả đơn', f.rating, f.comment]);

  return Buffer.from(await wb.xlsx.writeBuffer());
}
