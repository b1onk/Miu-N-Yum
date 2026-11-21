import 'server-only';
import { query, type RowDataPacket } from './db';
import { todayLocal } from './api';
import { addDays, costBook, daysBetween, lastDayOfMonth } from './analytics';
import type { Forecast, ForecastPoint } from './types';

/* =====================================================================
 * Dự báo thống kê (không dùng AI):
 *  - Doanh thu & số đơn theo ngày: hệ số mùa vụ theo thứ trong tuần × Holt
 *    (làm trơn hàm mũ 2 lớp, xu hướng tắt dần), tham số chọn bằng lưới tìm SSE nhỏ nhất.
 *  - Khoảng dự báo 80% từ sai số 1 bước của chính mô hình.
 *  - Kiểm tra lại (backtest): giấu 14 ngày cuối, dự báo rồi so với thực tế,
 *    so với cách đơn giản "bằng cùng thứ tuần trước".
 *  - Món: trung bình trượt có trọng số 4 tuần gần nhất. Nguyên liệu = món × định lượng.
 * ===================================================================== */

const HISTORY_DAYS = 182;
const MIN_SPAN = 21;
const MIN_ACTIVE = 7;
const Z80 = 1.2816;
const num = (v: unknown) => Number(v) || 0;
const r0 = (n: number) => Math.max(0, Math.round(n));
const dow = (iso: string) => new Date(iso + 'T00:00:00Z').getUTCDay();

interface Fit { level: number; trend: number; alpha: number; beta: number; phi: number; sd: number; season: number[] }

/** Hệ số theo thứ: trung bình thứ đó / trung bình chung, co về 1 khi ít dữ liệu. */
function seasonIndex(dates: string[], y: number[]): number[] {
  const mean = y.reduce((s, v) => s + v, 0) / Math.max(1, y.length);
  if (!mean) return Array(7).fill(1);
  return Array.from({ length: 7 }, (_, d) => {
    const vals = y.filter((_, i) => dow(dates[i]) === d);
    if (!vals.length) return 1;
    const raw = vals.reduce((s, v) => s + v, 0) / vals.length / mean;
    const k = vals.length / (vals.length + 2);
    return Math.min(3, Math.max(0.15, 1 + (raw - 1) * k));
  });
}

export function holt(dates: string[], y: number[]): Fit {
  const season = seasonIndex(dates, y);
  const z = y.map((v, i) => v / season[dow(dates[i])]);
  const phi = 0.9;
  let best: Fit | null = null;
  let bestSse = Infinity;
  for (const alpha of [0.1, 0.2, 0.3, 0.4, 0.5, 0.6]) {
    for (const beta of [0.02, 0.05, 0.1, 0.2]) {
      let level = z.slice(0, 7).reduce((s, v) => s + v, 0) / Math.min(7, z.length);
      let trend = 0;
      let sse = 0;
      const errs: number[] = [];
      for (let i = 1; i < z.length; i++) {
        const pred = (level + phi * trend) * season[dow(dates[i])];
        const e = y[i] - pred;
        if (i >= 7) { sse += e * e; errs.push(e); }
        const prevLevel = level;
        level = alpha * z[i] + (1 - alpha) * (level + phi * trend);
        trend = beta * (level - prevLevel) + (1 - beta) * phi * trend;
      }
      if (sse < bestSse) {
        bestSse = sse;
        const sd = Math.sqrt(errs.reduce((s, e) => s + e * e, 0) / Math.max(1, errs.length - 2));
        best = { level, trend, alpha, beta, phi, sd, season };
      }
    }
  }
  return best!;
}

export function project(f: Fit, startDate: string, h: number): { date: string; value: number; low: number; high: number }[] {
  const out = [];
  let damp = 0;
  for (let k = 1; k <= h; k++) {
    damp += f.phi ** k;
    const date = addDays(startDate, k - 1);
    const s = f.season[dow(date)];
    const value = Math.max(0, (f.level + damp * f.trend) * s);
    const width = Z80 * f.sd * Math.sqrt(1 + (k - 1) * f.alpha * f.alpha);
    out.push({ date, value, low: Math.max(0, value - width), high: value + width });
  }
  return out;
}

/** Sai số tương đối theo tổng (WAPE): Σ|thực − dự báo| / Σ thực. */
const wape = (actual: number[], pred: number[]) => {
  const tot = actual.reduce((s, v) => s + v, 0);
  return tot ? actual.reduce((s, v, i) => s + Math.abs(v - pred[i]), 0) / tot : null;
};

export async function forecast(): Promise<Forecast> {
  const today = todayLocal();
  const end = addDays(today, -1); // hôm nay chưa hết ngày → không dùng để huấn luyện
  const start = addDays(end, -(HISTORY_DAYS - 1));
  const [daily, todayRow, items, book, imp30] = await Promise.all([
    query<RowDataPacket>(
      `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS d, COUNT(*) AS orders, SUM(total) AS revenue
         FROM orders WHERE created_at >= ? AND created_at < DATE_ADD(?, INTERVAL 1 DAY) GROUP BY d`, [start, end]),
    query<RowDataPacket>(
      `SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS revenue FROM orders
        WHERE created_at >= ? AND created_at < DATE_ADD(?, INTERVAL 1 DAY)`, [today, today]),
    query<RowDataPacket>(
      `SELECT DATE_FORMAT(o.created_at, '%Y-%m-%d') AS d, oi.menu_item_id, oi.name, SUM(oi.qty) AS qty
         FROM order_items oi JOIN orders o ON o.id = oi.order_id
        WHERE o.created_at >= ? AND o.created_at < DATE_ADD(?, INTERVAL 1 DAY)
        GROUP BY d, oi.menu_item_id, oi.name`, [addDays(end, -27), end]),
    costBook(),
    query<RowDataPacket>(
      `SELECT ingredient_id, SUM(quantity) AS qty FROM stock_imports WHERE imported_at BETWEEN ? AND ? GROUP BY ingredient_id`,
      [addDays(end, -29), today]),
  ]);

  // Chuỗi ngày liên tục từ ngày có đơn đầu tiên tới hôm qua (ngày không bán = 0)
  const byDay = new Map(daily.map((r) => [r.d as string, r]));
  const first = [...byDay.keys()].sort()[0];
  const dates: string[] = [];
  if (first) for (let d = first; d <= end; d = addDays(d, 1)) dates.push(d);
  const rev = dates.map((d) => num(byDay.get(d)?.revenue));
  const ord = dates.map((d) => num(byDay.get(d)?.orders));
  const active = rev.filter((v) => v > 0).length;
  const history = dates.slice(-28).map((d) => ({ date: d, revenue: num(byDay.get(d)?.revenue), orders: num(byDay.get(d)?.orders) }));
  const todayActual = { revenue: num(todayRow[0]?.revenue), orders: num(todayRow[0]?.orders) };

  const base: Omit<Forecast, 'ready' | 'reason'> = {
    generated_at: new Date().toISOString(), today, history_days: dates.length, active_days: active,
    history, today_actual: todayActual,
    daily: [], next7: null, next30: null, month: null, quarter: null, accuracy: null, method: '', dishes: [], ingredients: [],
  };
  if (dates.length < MIN_SPAN || active < MIN_ACTIVE) {
    return {
      ...base, ready: false,
      reason: `Cần ít nhất ${MIN_SPAN} ngày lịch sử và ${MIN_ACTIVE} ngày có đơn để dự báo (hiện có ${dates.length} ngày, ${active} ngày có đơn).`,
    };
  }

  const fr = holt(dates, rev);
  const fo = holt(dates, ord);
  const H = 92;
  const pr = project(fr, today, H);
  const po = project(fo, today, H);
  const daily14: ForecastPoint[] = pr.slice(0, 14).map((p, i) => ({
    date: p.date, revenue: r0(p.value), low: r0(p.low), high: r0(p.high), orders: Math.round(po[i].value * 10) / 10,
  }));
  const sum = (n: number) => pr.slice(0, n).reduce((s, p) => s + p.value, 0);
  const band = (n: number) => {
    // khoảng cho tổng n ngày: sai số cộng dồn (giả định độc lập, ước lượng thận trọng)
    const w = pr.slice(0, n).reduce((s, p) => s + ((p.high - p.value) / Z80) ** 2, 0);
    return Z80 * Math.sqrt(w);
  };
  const total = (n: number) => ({ revenue: r0(sum(n)), low: r0(sum(n) - band(n)), high: r0(sum(n) + band(n)), orders: Math.round(po.slice(0, n).reduce((s, p) => s + p.value, 0)) });

  // Cuối tháng / cuối quý = thực tế đến hôm qua + dự báo từ hôm nay
  const [y, m] = today.split('-').map(Number);
  const monthStart = today.slice(0, 8) + '01';
  const monthEnd = `${today.slice(0, 8)}${String(lastDayOfMonth(y, m - 1)).padStart(2, '0')}`;
  const q0 = Math.floor((m - 1) / 3) * 3;
  const qStart = `${y}-${String(q0 + 1).padStart(2, '0')}-01`;
  const qEndM = q0 + 3;
  const qEnd = `${y}-${String(qEndM).padStart(2, '0')}-${String(lastDayOfMonth(y, qEndM - 1)).padStart(2, '0')}`;
  const actualSince = (from: string) => dates.reduce((s, d, i) => (d >= from ? s + rev[i] : s), 0);
  const projTo = (from: string, to: string) => {
    const n = daysBetween(today, to);
    const actual = actualSince(from);
    return { actual: r0(actual), forecast: r0(sum(n)), total: r0(actual + sum(n)), low: r0(actual + sum(n) - band(n)), high: r0(actual + sum(n) + band(n)), days_left: n, to };
  };

  // Backtest 14 ngày
  let accuracy: Forecast['accuracy'] = null;
  if (dates.length >= 35) {
    const cut = dates.length - 14;
    const f = holt(dates.slice(0, cut), rev.slice(0, cut));
    const pred = project(f, dates[cut], 14).map((p) => p.value);
    const actual = rev.slice(cut);
    const naive = actual.map((_, i) => rev[cut + i - 7]);
    const wm = wape(actual, pred);
    const wn = wape(actual, naive);
    if (wm !== null) {
      accuracy = {
        model_error: Math.round(wm * 1000) / 10, naive_error: wn === null ? null : Math.round(wn * 1000) / 10,
        days: 14, actual_total: r0(actual.reduce((s, v) => s + v, 0)), predicted_total: r0(pred.reduce((s, v) => s + v, 0)),
      };
    }
  }

  // Món: trung bình trượt có trọng số theo tuần (tuần gần nhất nặng nhất)
  const weekOf = (d: string) => Math.floor((daysBetween(d, end) - 1) / 7); // 0 = 7 ngày gần nhất
  const W = [0.4, 0.3, 0.2, 0.1];
  const dish = new Map<string, { name: string; menu_item_id: number | null; weeks: number[] }>();
  for (const r of items) {
    const k = String(r.name).toLocaleLowerCase('vi');
    const g = dish.get(k) ?? { name: r.name, menu_item_id: r.menu_item_id == null ? null : num(r.menu_item_id), weeks: [0, 0, 0, 0] };
    const w = weekOf(r.d);
    if (w >= 0 && w < 4) g.weeks[w] += num(r.qty);
    g.menu_item_id = g.menu_item_id ?? (r.menu_item_id == null ? null : num(r.menu_item_id));
    dish.set(k, g);
  }
  const dishes = [...dish.values()].map((g) => {
    const next7 = g.weeks.reduce((s, v, i) => s + v * W[i], 0);
    const prior = (g.weeks[1] + g.weeks[2] + g.weeks[3]) / 3;
    return {
      name: g.name, menu_item_id: g.menu_item_id, last7: g.weeks[0], avg4w: Math.round((g.weeks.reduce((s, v) => s + v, 0) / 4) * 10) / 10,
      next7: Math.round(next7 * 10) / 10,
      direction: (prior && g.weeks[0] > prior * 1.15 ? 'up' : prior && g.weeks[0] < prior * 0.85 ? 'down' : 'flat') as 'up' | 'down' | 'flat',
    };
  }).filter((d) => d.next7 > 0).sort((a, b) => b.next7 - a.next7);

  // Nguyên liệu cần cho 7 ngày tới theo định lượng; tồn ước tính = nhập 30 ngày − dùng 30 ngày (theo định lượng)
  const imported = new Map(imp30.map((r) => [num(r.ingredient_id), num(r.qty)]));
  const used30 = new Map<number, number>();
  const used30Items = await query<RowDataPacket>(
    `SELECT oi.menu_item_id, SUM(oi.qty) AS qty FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE o.created_at >= ? AND oi.menu_item_id IS NOT NULL GROUP BY oi.menu_item_id`, [addDays(end, -29)]);
  for (const r of used30Items) {
    for (const l of book.recipes.get(num(r.menu_item_id)) ?? []) used30.set(l.ingredient_id, (used30.get(l.ingredient_id) ?? 0) + l.quantity * num(r.qty));
  }
  const need = new Map<number, { name: string; unit: string; qty: number }>();
  for (const d of dishes) {
    if (!d.menu_item_id) continue;
    for (const l of book.recipes.get(d.menu_item_id) ?? []) {
      const n = need.get(l.ingredient_id) ?? { name: l.name, unit: l.unit, qty: 0 };
      n.qty += l.quantity * d.next7;
      need.set(l.ingredient_id, n);
    }
  }
  const rq = (n: number) => Math.round(n * 1000) / 1000;
  const ingredients = [...need.entries()].map(([id, n]) => {
    const stock = Math.max(0, (imported.get(id) ?? 0) - (used30.get(id) ?? 0));
    const unitCost = book.ingredientCost.get(id) ?? 0;
    const buy = Math.max(0, n.qty * 1.1 - stock); // dư 10% phòng hao hụt
    return {
      ingredient_id: id, name: n.name, unit: n.unit, need7: rq(n.qty), est_stock: rq(stock), suggest_buy: rq(buy),
      est_cost: Math.round(buy * unitCost),
    };
  }).sort((a, b) => b.est_cost - a.est_cost);

  return {
    ...base, ready: true, reason: '',
    method: `Holt-Winters theo thứ trong tuần (α=${fr.alpha}, β=${fr.beta}, φ=${fr.phi}) trên ${dates.length} ngày lịch sử`,
    daily: daily14, next7: total(7), next30: total(30),
    month: today <= monthEnd ? projTo(monthStart, monthEnd) : null,
    quarter: projTo(qStart, qEnd),
    accuracy, dishes: dishes.slice(0, 20), ingredients,
  };
}
