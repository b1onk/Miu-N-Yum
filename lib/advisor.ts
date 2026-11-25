import 'server-only';
import { todayLocal } from './api';
import { addDays, analytics, daysBetween, lastDayOfMonth } from './analytics';
import { forecast } from './forecast';
import type { Advice, AdvicePeriod, AdviceReport, Analytics } from './types';

const vnd = (n: number) => new Intl.NumberFormat('vi-VN').format(Math.round(n)) + 'đ';
const pct = (n: number) => (n > 0 ? '+' : '') + Math.round(n) + '%';
const change = (cur: number, prev: number) => (prev ? ((cur - prev) / prev) * 100 : null);
const WEEKDAYS = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

interface Window { key: AdvicePeriod['key']; label: string; noun: string; from: string; to: string; prevFrom: string; prevTo: string; daysTotal: number }

/** Tuần (từ thứ 2), tháng, quý hiện tại — so với cùng số ngày của kỳ trước. */
export function windows(today: string): Window[] {
  const d = new Date(today + 'T00:00:00Z');
  const y = d.getUTCFullYear();
  const m0 = d.getUTCMonth();
  const dow = (d.getUTCDay() + 6) % 7; // 0 = thứ 2

  const weekStart = addDays(today, -dow);
  const week: Window = {
    key: 'week', label: 'Tuần này', noun: 'tuần', from: weekStart, to: today,
    prevFrom: addDays(weekStart, -7), prevTo: addDays(today, -7), daysTotal: 7,
  };

  const pad = (n: number) => String(n).padStart(2, '0');
  const ym = (yy: number, mm0: number) => {
    const t = new Date(Date.UTC(yy, mm0, 1));
    return { y: t.getUTCFullYear(), m0: t.getUTCMonth(), s: `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}` };
  };
  const pm = ym(y, m0 - 1);
  const day = d.getUTCDate();
  const month: Window = {
    key: 'month', label: 'Tháng này', noun: 'tháng', from: `${today.slice(0, 7)}-01`, to: today,
    prevFrom: `${pm.s}-01`, prevTo: `${pm.s}-${pad(Math.min(day, lastDayOfMonth(pm.y, pm.m0)))}`,
    daysTotal: lastDayOfMonth(y, m0),
  };

  const q0 = Math.floor(m0 / 3) * 3;
  const qs = ym(y, q0);
  const pq = ym(y, q0 - 3);
  const qFrom = `${qs.s}-01`;
  const elapsed = daysBetween(qFrom, today);
  const pqFrom = `${pq.s}-01`;
  const pqEnd = ym(pq.y, pq.m0 + 2);
  const pqLast = `${pqEnd.s}-${pad(lastDayOfMonth(pqEnd.y, pqEnd.m0))}`;
  const qEnd = ym(y, q0 + 2);
  const qLast = `${qEnd.s}-${pad(lastDayOfMonth(qEnd.y, qEnd.m0))}`;
  // Ngày cuối quý thì so với trọn quý trước; còn lại so cùng số ngày
  const pqTo = today === qLast || addDays(pqFrom, elapsed - 1) > pqLast ? pqLast : addDays(pqFrom, elapsed - 1);
  const quarter: Window = {
    key: 'quarter', label: `Quý ${q0 / 3 + 1}/${y}`, noun: 'quý', from: qFrom, to: today,
    prevFrom: pqFrom, prevTo: pqTo,
    daysTotal: daysBetween(qFrom, qLast),
  };
  return [week, month, quarter];
}

/* ---------- Luật đưa ra lời khuyên ---------- */
export function adviseFor(
  w: Window, a: Analytics, projection?: { total: number; low: number; high: number } | null,
): { advice: Advice[]; score: number; growth: number | null } {
  const c = a.current;
  const p = a.previous;
  const out: Advice[] = [];
  const push = (x: Advice) => out.push(x);
  let score = 60;

  const growth = change(c.revenue, p.revenue);
  if (!c.orders) {
    push({
      level: 'bad', topic: 'Doanh thu', title: `Chưa có đơn nào trong ${w.label.toLowerCase()}`,
      detail: p.orders ? `Cùng kỳ ${w.noun} trước có ${p.orders} đơn, ${vnd(p.revenue)}.` : 'Chưa có dữ liệu để so sánh.',
      action: 'Đăng bài giới thiệu món, nhắn tin cho khách quen hoặc chạy ưu đãi nhỏ để kéo đơn đầu tiên.',
    });
    return { advice: out, score: 20, growth };
  }

  // 1. Doanh thu & nguyên nhân (số đơn hay giá trị đơn)
  const orderChg = change(c.orders, p.orders);
  const aovChg = change(c.avg_order, p.avg_order);
  if (growth === null) {
    push({ level: 'info', topic: 'Doanh thu', title: `Doanh thu ${w.label.toLowerCase()}: ${vnd(c.revenue)}`,
      detail: `Cùng kỳ ${w.noun} trước chưa có doanh thu nên chưa so sánh được.`, action: 'Tiếp tục ghi đơn đều đặn để có số liệu so sánh.' });
  } else if (growth >= 10) {
    score += Math.min(20, growth / 2);
    push({
      level: 'good', topic: 'Doanh thu', title: `Doanh thu tăng ${pct(growth)} so với cùng kỳ ${w.noun} trước`,
      detail: `${vnd(c.revenue)} so với ${vnd(p.revenue)}. ` + driver(orderChg, aovChg),
      action: 'Giữ nhịp: chuẩn bị đủ nguyên liệu cho món bán chạy và tiếp tục kênh bán đang hiệu quả.',
    });
  } else if (growth <= -10) {
    score += Math.max(-25, growth / 2);
    const fewerOrders = (orderChg ?? 0) <= (aovChg ?? 0);
    push({
      level: growth <= -25 ? 'bad' : 'warn', topic: 'Doanh thu', title: `Doanh thu giảm ${Math.abs(Math.round(growth))}% so với cùng kỳ ${w.noun} trước`,
      detail: `${vnd(c.revenue)} so với ${vnd(p.revenue)}. ` + driver(orderChg, aovChg),
      action: fewerOrders
        ? 'Số đơn giảm là chính: nhắn tin mời khách cũ quay lại, đăng bài món trend, cân nhắc ưu đãi ngày vắng.'
        : 'Giá trị mỗi đơn giảm: gợi ý combo / món kèm, đặt mức miễn phí giao hàng hoặc tặng quà khi đơn đạt ngưỡng.',
    });
  } else {
    push({ level: 'info', topic: 'Doanh thu', title: `Doanh thu ổn định (${pct(growth)})`,
      detail: `${vnd(c.revenue)} so với ${vnd(p.revenue)} cùng kỳ ${w.noun} trước. ` + driver(orderChg, aovChg),
      action: 'Thử 1 món mới hoặc 1 combo để tạo điểm tăng trưởng.' });
  }

  // 2. Dự báo cuối kỳ: dùng mô hình thống kê nếu đủ dữ liệu, không thì chia bình quân ngày
  const elapsed = daysBetween(w.from, w.to);
  if (elapsed < w.daysTotal && elapsed >= 2) {
    const proj = projection?.total ?? (c.revenue / elapsed) * w.daysTotal;
    const left = Math.max(1, w.daysTotal - elapsed);
    const vsPrevFull = projection && a.previous_full_revenue ? change(proj, (a.previous_full_revenue / daysBetween(w.prevFrom, w.prevTo)) * w.daysTotal) : null;
    push({ level: 'info', topic: 'Dự báo', title: `Dự báo cả ${w.noun}: ~${vnd(proj)}`,
      detail: projection
        ? `Theo mô hình thống kê (khoảng 80%: ${vnd(projection.low)} – ${vnd(projection.high)}).` + (vsPrevFull !== null ? ` Xu hướng ${pct(vsPrevFull)} so với nhịp kỳ trước.` : '')
        : `Đã qua ${elapsed}/${w.daysTotal} ngày, trung bình ${vnd(c.revenue / elapsed)}/ngày (chưa đủ dữ liệu cho mô hình dự báo).`,
      action: `Muốn vượt dự báo 10% cần thêm khoảng ${vnd((proj * 0.1) / left)}/ngày cho ${left} ngày còn lại.` });
  }

  // 3. Chi phí nguyên liệu
  const soldWithRecipe = a.dishes.filter((d) => d.has_recipe).reduce((s, d) => s + d.qty, 0);
  const coverage = c.items_sold ? soldWithRecipe / c.items_sold : 0;
  const useCogs = coverage >= 0.6 && c.cogs > 0;
  const foodCost = c.revenue ? ((useCogs ? c.cogs : c.import_cost) / c.revenue) * 100 : 0;
  const costLabel = useCogs ? 'giá vốn theo định lượng' : 'tiền nhập kho';
  if (useCogs || c.import_cost > 0) {
    if (foodCost > 45) {
      score -= 15;
      push({ level: 'bad', topic: 'Chi phí', title: `Chi phí nguyên liệu chiếm ${Math.round(foodCost)}% doanh thu`,
        detail: `Tính theo ${costLabel}. Quán ăn/đồ uống thường nên giữ dưới 35%.`,
        action: 'Rà lại định lượng các món bán chạy, tìm nhà cung cấp rẻ hơn, hoặc tăng giá 5–10% món có lãi thấp.' });
    } else if (foodCost > 35) {
      score -= 5;
      push({ level: 'warn', topic: 'Chi phí', title: `Chi phí nguyên liệu ${Math.round(foodCost)}% doanh thu — hơi cao`,
        detail: `Tính theo ${costLabel}. Mục tiêu tốt là 25–35%.`, action: 'Kiểm tra hao hụt và giá nhập của 3 nguyên liệu tốn tiền nhất.' });
    } else {
      score += 10;
      push({ level: 'good', topic: 'Chi phí', title: `Chi phí nguyên liệu ${Math.round(foodCost)}% doanh thu — tốt`,
        detail: `Tính theo ${costLabel}.`, action: 'Giữ ổn định định lượng và nhà cung cấp hiện tại.' });
    }
  }
  const importChg = change(c.import_cost, p.import_cost);
  if (importChg !== null && growth !== null && importChg - growth > 20 && c.import_cost > 0) {
    push({ level: 'warn', topic: 'Chi phí', title: `Tiền nhập kho tăng ${pct(importChg)}, nhanh hơn doanh thu (${pct(growth)})`,
      detail: `${vnd(c.import_cost)} so với ${vnd(p.import_cost)} cùng kỳ ${w.noun} trước.`,
      action: 'Có thể đang nhập dư hoặc giá nhập tăng — kiểm tra tồn kho trước khi nhập thêm.' });
  }
  if (c.cash_profit < 0) {
    score -= 10;
    push({ level: 'bad', topic: 'Dòng tiền', title: `Tiền nhập kho vượt doanh thu ${vnd(-c.cash_profit)}`,
      detail: 'Dòng tiền trong kỳ đang âm (có thể do nhập hàng dự trữ).',
      action: 'Tạm giãn các đợt nhập lớn, ưu tiên bán hết hàng tồn.' });
  }
  const overstock = a.usage.filter((u) => u.used > 0 && u.imported > u.used * 1.6 && u.imported * u.unit_cost > 200_000);
  if (overstock.length && w.key !== 'week') {
    push({ level: 'warn', topic: 'Kho', title: `Nhập dư so với lượng dùng: ${overstock.slice(0, 3).map((u) => u.name).join(', ')}`,
      detail: overstock.slice(0, 3).map((u) => `${u.name}: nhập ${fmtQty(u.imported)} ${u.unit}, dùng ~${fmtQty(u.used)} ${u.unit}`).join(' · '),
      action: 'Giảm lượng nhập lần tới hoặc làm món khuyến mãi dùng nguyên liệu này trước khi hỏng.' });
  }

  // 4. Món ăn
  const top = a.trending[0];
  if (top) {
    push({ level: 'good', topic: 'Món trend', title: `"${top.name}" đang lên ${top.growth === null ? '(món mới nổi)' : pct(top.growth)}`,
      detail: `Bán ${top.qty} phần (cùng kỳ trước ${top.prev_qty}).`,
      action: 'Đưa món lên đầu thực đơn / ảnh bìa, chuẩn bị dư nguyên liệu, thử combo với món bán chậm.' });
  }
  const down = a.declining[0];
  if (down) {
    push({ level: 'warn', topic: 'Món giảm', title: `"${down.name}" bán giảm ${down.growth === null ? 'mạnh' : Math.abs(Math.round(down.growth)) + '%'}`,
      detail: `Còn ${down.qty} phần so với ${down.prev_qty} cùng kỳ trước.`,
      action: 'Hỏi feedback khách về món này, xem lại chất lượng/giá, hoặc thay bằng món mới.' });
  }
  const badDish = a.dishes.filter((d) => d.avg_rating !== null && d.avg_rating < 3.5 && d.feedback_count >= 2)
    .sort((x, y) => (x.avg_rating ?? 5) - (y.avg_rating ?? 5))[0];
  if (badDish) {
    score -= 8;
    push({ level: 'bad', topic: 'Chất lượng', title: `"${badDish.name}" bị đánh giá thấp (${badDish.avg_rating}★)`,
      detail: `${badDish.feedback_count} lượt đánh giá trong kỳ.`,
      action: 'Đọc kỹ nhận xét ở mục Feedback, chỉnh công thức/định lượng và nhắn khách cảm ơn + xin lỗi.' });
  }
  const medianQty = a.dishes.length ? a.dishes[Math.floor(a.dishes.length / 2)].qty : 0;
  const gem = a.dishes.find((d) => (d.avg_rating ?? 0) >= 4.5 && d.feedback_count >= 2 && d.qty <= medianQty);
  if (gem) {
    push({ level: 'info', topic: 'Cơ hội', title: `"${gem.name}" được khen (${gem.avg_rating}★) nhưng bán chưa nhiều`,
      detail: `Mới bán ${gem.qty} phần.`, action: 'Quảng bá món này: đăng ảnh kèm nhận xét thật của khách, gợi ý khi khách đặt.' });
  }
  const lowMargin = a.dishes.slice(0, 5).find((d) => d.margin !== null && d.margin < 55);
  if (lowMargin) {
    const target = Math.ceil((lowMargin.unit_cost / 0.35) / 1000) * 1000;
    push({ level: 'warn', topic: 'Giá bán', title: `Món bán chạy "${lowMargin.name}" lãi thấp (${lowMargin.margin}%)`,
      detail: `Giá vốn ~${vnd(lowMargin.unit_cost)}/phần, giá bán ${vnd(lowMargin.price)}.`,
      action: `Cân nhắc tăng giá lên ~${vnd(target)} (giá vốn ≈ 35%) hoặc giảm nhẹ định lượng nguyên liệu đắt.` });
  }
  if (c.items_sold && coverage < 0.6) {
    const missing = a.dishes.filter((d) => !d.has_recipe).slice(0, 3).map((d) => d.name);
    push({ level: 'info', topic: 'Định lượng', title: `Mới có định lượng cho ${Math.round(coverage * 100)}% số phần đã bán`,
      detail: missing.length ? `Chưa có định lượng: ${missing.join(', ')}.` : '',
      action: 'Vào Thực đơn → "Định lượng" để nhập lượng nguyên liệu mỗi phần; lời khuyên về giá vốn sẽ chính xác hơn.' });
  }
  const top3 = a.dishes.slice(0, 3).reduce((s, d) => s + d.share, 0);
  if (a.dishes.length >= 5 && top3 > 75) {
    push({ level: 'info', topic: 'Thực đơn', title: `3 món đầu chiếm ${Math.round(top3)}% lượng bán`,
      detail: 'Doanh thu phụ thuộc nhiều vào vài món.', action: 'Luôn ưu tiên đủ nguyên liệu cho 3 món này; cân nhắc bỏ bớt món gần như không bán.' });
  }

  // 5. Thời điểm bán (cần đủ ngày)
  if (elapsed >= 14) {
    const days = a.weekday.filter((d) => d.orders > 0);
    if (days.length >= 4) {
      const best = [...days].sort((x, y) => y.revenue - x.revenue)[0];
      const worst = [...a.weekday].sort((x, y) => x.revenue - y.revenue)[0];
      push({ level: 'info', topic: 'Lịch bán', title: `${WEEKDAYS[best.day]} bán tốt nhất, ${WEEKDAYS[worst.day]} vắng nhất`,
        detail: `${WEEKDAYS[best.day]}: ${vnd(best.revenue)} · ${WEEKDAYS[worst.day]}: ${vnd(worst.revenue)}.`,
        action: `Chạy ưu đãi riêng ngày ${WEEKDAYS[worst.day]}; chuẩn bị nguyên liệu nhiều hơn trước ${WEEKDAYS[best.day]}.` });
    }
    const peak = [...a.hours].sort((x, y) => y.orders - x.orders)[0];
    if (peak?.orders) {
      push({ level: 'info', topic: 'Giờ cao điểm', title: `Cao điểm khoảng ${peak.hour}h–${peak.hour + 1}h`,
        detail: `${peak.orders} đơn trong khung giờ này.`, action: 'Sơ chế sẵn trước giờ cao điểm 30–60 phút, đăng bài trước đó khoảng 1 giờ.' });
    }
  }

  // 6. Khách hàng
  if (c.customers >= 3) {
    const ret = c.returning_customers / c.customers;
    if (ret < 0.25) {
      score -= 5;
      push({ level: 'warn', topic: 'Khách hàng', title: `Chỉ ${Math.round(ret * 100)}% khách quay lại`,
        detail: `${c.returning_customers}/${c.customers} khách trong kỳ đã từng mua trước đó.`,
        action: 'Nhắc tích điểm đổi quà, gửi tin nhắn cảm ơn sau đơn đầu, tặng mã giảm giá cho lần mua sau.' });
    } else if (ret >= 0.5) {
      score += 5;
      push({ level: 'good', topic: 'Khách hàng', title: `${Math.round(ret * 100)}% khách là khách quen`,
        detail: `${c.returning_customers}/${c.customers} khách quay lại.`, action: 'Khách trung thành tốt — có thể giới thiệu món mới cho nhóm này trước.' });
    }
  }

  // 7. Feedback
  if (c.avg_rating !== null) {
    if (c.avg_rating >= 4.5) score += 10;
    else if (c.avg_rating < 3.8) score -= 10;
    if (c.avg_rating < 4) {
      push({ level: 'warn', topic: 'Feedback', title: `Điểm đánh giá trung bình ${c.avg_rating}★`,
        detail: `${c.feedback_count} lượt đánh giá.`, action: 'Xem các nhận xét 1–3★ ở trang Báo cáo → Feedback và xử lý nguyên nhân lặp lại nhiều nhất.' });
    }
  }
  if (c.orders >= 10 && c.feedback_count < c.orders * 0.1) {
    push({ level: 'info', topic: 'Feedback', title: `Mới thu ${c.feedback_count} feedback / ${c.orders} đơn`,
      detail: 'Ít feedback thì khó biết món nào khách thật sự thích.',
      action: 'Hỏi khách 1 câu sau mỗi đơn và ghi lại bằng nút "Feedback" ở trang Đơn hàng.' });
  }

  const order = { bad: 0, warn: 1, good: 2, info: 3 };
  out.sort((x, y) => order[x.level] - order[y.level]);
  return { advice: out, score: Math.max(0, Math.min(100, Math.round(score))), growth: growth === null ? null : Math.round(growth * 10) / 10 };
}

function driver(orderChg: number | null, aovChg: number | null) {
  if (orderChg === null || aovChg === null) return '';
  return `Số đơn ${pct(orderChg)}, giá trị TB/đơn ${pct(aovChg)}.`;
}
const fmtQty = (n: number) => new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(n);

/** Số liệu thô dùng chung cho Cố vấn và Trợ lý AI: phân tích từng kỳ + dự báo thống kê. */
export async function adviceData() {
  const today = todayLocal();
  const fc = await forecast();
  const out: { w: Window; a: Analytics; projection: { total: number; low: number; high: number } | null }[] = [];
  for (const w of windows(today)) {
    const a = await analytics(w.from, w.to, { charts: false, prev: { from: w.prevFrom, to: w.prevTo } });
    let projection: { total: number; low: number; high: number } | null = null;
    if (fc.ready) {
      if (w.key === 'month' && fc.month) projection = fc.month;
      else if (w.key === 'quarter' && fc.quarter) projection = fc.quarter;
      else if (w.key === 'week') {
        // thực tế đến hôm qua + dự báo từ hôm nay tới hết chủ nhật
        const weekEnd = addDays(w.from, 6);
        const rest = fc.daily.filter((d) => d.date <= weekEnd);
        const actual = a.current.revenue - fc.today_actual.revenue;
        const sumOf = (k: 'revenue' | 'low' | 'high') => rest.reduce((s, d, i) => s + (i === 0 && k === 'revenue' ? Math.max(d.revenue, fc.today_actual.revenue) : d[k]), 0);
        projection = { total: actual + sumOf('revenue'), low: actual + sumOf('low'), high: actual + sumOf('high') };
      }
    }
    out.push({ w, a, projection });
  }
  return { today, forecast: fc, periods: out };
}

export async function adviceReport(data?: Awaited<ReturnType<typeof adviceData>>): Promise<AdviceReport> {
  const d = data ?? (await adviceData());
  const periods: AdvicePeriod[] = [];
  for (const { w, a, projection } of d.periods) {
    const r = adviseFor(w, a, projection);
    const elapsed = daysBetween(w.from, w.to);
    periods.push({
      key: w.key, label: w.label, current: a.current, previous: a.previous,
      days_elapsed: elapsed, days_total: w.daysTotal,
      projected_revenue: Math.round(projection?.total ?? (a.current.revenue / Math.max(1, elapsed)) * w.daysTotal),
      growth: r.growth, score: r.score, advice: r.advice,
    });
  }
  // Gợi ý nhập hàng từ dự báo nguyên liệu (gắn vào tuần)
  const buy = d.forecast.ingredients.filter((i) => i.suggest_buy > 0).slice(0, 4);
  if (buy.length) {
    periods[0].advice.push({
      level: 'info', topic: 'Nhập hàng', title: `Nên chuẩn bị nhập: ${buy.map((i) => i.name).join(', ')}`,
      detail: buy.map((i) => `${i.name} ~${fmtQty(i.suggest_buy)} ${i.unit}`).join(' · ') + ' (đủ 7 ngày tới, đã cộng 10% hao hụt).',
      action: 'Xem chi tiết ở tab Dự báo; số tồn là ước tính theo định lượng nên hãy kiểm kho thực tế trước khi đặt.',
    });
  }
  // Việc nên làm ngay: các cảnh báo quan trọng nhất, không trùng tiêu đề
  const seen = new Set<string>();
  const top_actions = periods.flatMap((p) => p.advice.filter((x) => x.level === 'bad' || x.level === 'warn'))
    .sort((x, y) => (x.level === 'bad' ? 0 : 1) - (y.level === 'bad' ? 0 : 1))
    .filter((x) => { const k = x.topic + x.title.replace(/[-+]?\d+%/g, ''); if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, 5);
  return { generated_at: new Date().toISOString(), periods, top_actions };
}
