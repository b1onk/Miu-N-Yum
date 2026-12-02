import 'server-only';
import { query, type RowDataPacket } from './db';
import { adviceData, adviceReport } from './advisor';
import { analytics, costBook, safe } from './analytics';
import { todayLocal } from './api';
import { inSandbox } from './db';

/* =====================================================================
 * RAG: kho tri thức CHỈ gồm dữ liệu của quán trong app + hướng dẫn dùng app.
 *  - Mỗi "tài liệu" là 1 đoạn ngắn đã tính sẵn số liệu (AI không phải tự tính).
 *  - Tìm kiếm BM25 cho tiếng Việt: tách âm tiết, thêm bản bỏ dấu và cụm 2 âm tiết.
 *  - Không đưa SĐT, địa chỉ, tên khách vào kho (dữ liệu được gửi tới nhà cung cấp AI).
 * ===================================================================== */

export interface Doc { id: string; title: string; text: string; kind: string; core?: boolean }

const vnd = (n: number) => new Intl.NumberFormat('vi-VN').format(Math.round(n)) + 'đ';
const qty = (n: number) => new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(n);
const pct = (n: number | null) => (n === null ? 'chưa có kỳ trước' : (n > 0 ? '+' : '') + Math.round(n) + '%');
const dvi = (iso: string) => iso.split('-').reverse().join('/');
const WEEKDAYS = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
const change = (c: number, p: number) => (p ? ((c - p) / p) * 100 : null);

/* ---------- Hướng dẫn dùng app (phạm vi chức năng của web) ---------- */
const HELP: Doc[] = [
  { id: 'help-orders', kind: 'help', title: 'Hướng dẫn: trang Đơn hàng', text: 'Bấm nút Tạo đơn (góc trên, hoặc nút + giữa thanh dưới trên điện thoại) để lưu đơn mới: chạm món trong thực đơn để thêm vào giỏ, nhập tên khách, mở mục Giao hàng để nhập số điện thoại, địa chỉ, mở mục Món ngoài thực đơn để nhập thành tiền custom. Có thể tự cộng tổng đơn vào sổ tích điểm. Trang Đơn hàng liệt kê đơn theo ngày, lọc đơn chưa tích điểm; mỗi đơn có nút Tích điểm, Feedback (chấm sao từng món và cả đơn, ghi nhận xét) và Xoá đơn trong nút ⋯.' },
  { id: 'help-customers', kind: 'help', title: 'Hướng dẫn: trang Khách hàng và tích điểm', text: 'Trang Khách hàng quản lý sổ tích điểm: mỗi 500.000đ mua hàng = 1 lượt đổi quà. Có thể thêm khách, cộng tiền mua, xác nhận đổi quà, lọc khách chờ đổi quà; sửa tên, feedback và xoá khách nằm trong nút ⋯. Sao lưu và nhập dữ liệu JSON, đổi mật khẩu, giao diện sáng/tối nằm ở trang Cài đặt.' },
  { id: 'help-menu', kind: 'help', title: 'Hướng dẫn: Thực đơn và định lượng khẩu phần', text: 'Trang Thực đơn để thêm, sửa giá, xoá món. Nút Định lượng cho phép nhập lượng nguyên liệu cho 1 phần món; app tính giá vốn theo giá nhập bình quân và % lãi, gợi ý giá bán để giá vốn khoảng 35%. Feedback, sửa và xoá món nằm trong nút ⋯.' },
  { id: 'help-inventory', kind: 'help', title: 'Hướng dẫn: trang Nhập kho', text: 'Trang Nhập kho: bấm Tạo phiếu nhập để ghi nguyên liệu: chọn nguyên liệu (hoặc tạo mới với đơn vị), số lượng, đơn giá hoặc thành tiền, ngày nhập, nhà cung cấp. Tab Phiếu nhập có lọc theo khoảng ngày và tổng tiền nhập theo nguyên liệu; tab Nguyên liệu để sửa, xoá nguyên liệu.' },
  { id: 'help-reports', kind: 'help', title: 'Hướng dẫn: trang Báo cáo', text: 'Trang Báo cáo có 4 tab: Tài chính (doanh thu, lãi gộp, nhập kho, so với kỳ trước, 12 tháng, theo thứ và giờ), Món & xu hướng (món yêu thích nhất, món trend, món giảm, bảng xếp hạng), Feedback (điểm trung bình, phân bố sao, nhận xét), Định lượng (tiêu hao nguyên liệu dự kiến, giá vốn mỗi phần). Có xuất Excel và in PDF.' },
  { id: 'help-advisor', kind: 'help', title: 'Hướng dẫn: trang Cố vấn, Dự báo và Trợ lý AI', text: 'Trang Cố vấn đưa lời khuyên tự động theo tuần, tháng, quý kèm điểm sức khoẻ 0–100. Tab Dự báo dùng mô hình thống kê Holt-Winters theo thứ trong tuần để dự báo doanh thu 14 ngày, cuối tháng, cuối quý, lượng bán từng món và nguyên liệu cần nhập. Tab Trợ lý AI trả lời câu hỏi chỉ dựa trên dữ liệu của quán.' },
  { id: 'help-metrics', kind: 'help', title: 'Giải thích các chỉ số', text: 'Lãi gộp = doanh thu − giá vốn theo định lượng. Dòng tiền = doanh thu − tiền nhập kho. Tỷ lệ chi phí nguyên liệu nên 25–35% doanh thu. Điểm yêu thích của món = 60% độ phổ biến + 40% số sao. Món trend: bán ≥ 3 phần và tăng ≥ 15% so với cùng kỳ trước. Khách quay lại: khách trong kỳ đã từng mua trước đó.' },
];

/* ---------- Dựng kho tài liệu từ dữ liệu (cache 5 phút) ---------- */
declare global {
  var __miuCorpus: { at: number; docs: Doc[] } | undefined;
}
const TTL = 5 * 60_000;

export async function corpus(): Promise<Doc[]> {
  // Tài khoản trải nghiệm: dữ liệu riêng của khách, không đọc/ghi cache dùng chung của quán
  if (inSandbox()) return buildCorpus();
  const c = globalThis.__miuCorpus;
  if (c && Date.now() - c.at < TTL) return c.docs;
  const docs = await buildCorpus();
  globalThis.__miuCorpus = { at: Date.now(), docs };
  return docs;
}
export function invalidateCorpus() { globalThis.__miuCorpus = undefined; }
/** Mốc thời gian kho dữ liệu hiện tại — đổi khi dữ liệu được dựng lại (dùng làm khoá cache câu trả lời). */
export const corpusVersion = () => globalThis.__miuCorpus?.at ?? 0;

async function buildCorpus(): Promise<Doc[]> {
  const today = todayLocal();
  const data = await adviceData();
  const report = await adviceReport(data);
  const [y, m] = today.split('-').map(Number);
  const lm = new Date(Date.UTC(y, m - 2, 1));
  const lmFrom = lm.toISOString().slice(0, 10);
  const lmTo = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
  const [lastMonth, monthCharts, menu, ingredients, book, feedback, cust] = await Promise.all([
    analytics(lmFrom, lmTo, { charts: false }),
    analytics(today.slice(0, 8) + '01', today, { charts: true }),
    query<RowDataPacket>('SELECT id, name, price FROM menu_items ORDER BY name'),
    query<RowDataPacket>(
      `SELECT i.id, i.name, i.unit, COALESCE(SUM(s.quantity), 0) AS qty, COALESCE(SUM(s.total), 0) AS cost,
              MAX(s.imported_at) AS last_import
         FROM ingredients i LEFT JOIN stock_imports s ON s.ingredient_id = i.id GROUP BY i.id`),
    costBook(),
    safe(() => query<RowDataPacket>(
      `SELECT id, item_name, rating, comment, created_at FROM feedback
        WHERE created_at >= DATE_SUB(?, INTERVAL 90 DAY) ORDER BY created_at DESC LIMIT 150`, [today]), [] as RowDataPacket[]),
    query<RowDataPacket>('SELECT COUNT(*) AS n, SUM(pending > 0) AS ready, SUM(pending) AS gifts FROM customers'),
  ]);

  const docs: Doc[] = [...HELP];
  docs.push({
    id: 'today', kind: 'meta', core: true, title: 'Ngày hiện tại và phạm vi dữ liệu',
    text: `Hôm nay là ${dvi(today)}. Dữ liệu gồm đơn hàng, món, khách (không gồm thông tin cá nhân), nhập kho, feedback, định lượng của quán MiuNyum.`,
  });

  // Tổng quan từng kỳ + lời khuyên
  for (const [i, { w, a }] of data.periods.entries()) {
    const c = a.current;
    const p = a.previous;
    const per = report.periods[i];
    docs.push({
      id: `period-${w.key}`, kind: 'period', core: w.key === 'month', title: `Tổng quan ${w.label.toLowerCase()} (${dvi(w.from)} – ${dvi(w.to)})`,
      text: [
        `${w.label} từ ${dvi(w.from)} đến ${dvi(w.to)}, so với cùng kỳ trước ${dvi(w.prevFrom)} – ${dvi(w.prevTo)}.`,
        `Doanh thu ${vnd(c.revenue)} (kỳ trước ${vnd(p.revenue)}, ${pct(change(c.revenue, p.revenue))}).`,
        `Số đơn ${c.orders} (kỳ trước ${p.orders}). Giá trị trung bình mỗi đơn ${vnd(c.avg_order)} (kỳ trước ${vnd(p.avg_order)}).`,
        `Số phần bán ${c.items_sold}. Tiền nhập kho ${vnd(c.import_cost)} (kỳ trước ${vnd(p.import_cost)}).`,
        `Giá vốn theo định lượng ${vnd(c.cogs)}. Lãi gộp ${vnd(c.gross_profit)}. Dòng tiền (doanh thu trừ nhập kho) ${vnd(c.cash_profit)}.`,
        `Khách mua ${c.customers}, khách quay lại ${c.returning_customers}.`,
        `Feedback ${c.feedback_count} lượt, điểm trung bình ${c.avg_rating ?? 'chưa có'}${c.avg_rating ? ' sao' : ''}.`,
        `Điểm sức khoẻ ${per.score}/100. Dự báo doanh thu cả ${w.noun}: ${vnd(per.projected_revenue)}.`,
      ].join(' '),
    });
    for (const [j, adv] of per.advice.entries()) {
      docs.push({
        id: `advice-${w.key}-${j}`, kind: 'advice', title: `Lời khuyên ${w.label.toLowerCase()}: ${adv.title}`,
        text: `Chủ đề ${adv.topic}, mức ${({ good: 'tốt', info: 'gợi ý', warn: 'lưu ý', bad: 'cần xử lý' })[adv.level]}. ${adv.detail} Nên làm: ${adv.action}`,
      });
    }
  }
  if (report.top_actions.length) {
    docs.push({ id: 'top-actions', kind: 'advice', core: true, title: 'Việc nên làm ngay (ưu tiên cao)',
      text: report.top_actions.map((a, i) => `${i + 1}. ${a.title}: ${a.action}`).join(' ') });
  }

  // Tháng trước (trọn tháng)
  const L = lastMonth.current;
  docs.push({
    id: 'period-last-month', kind: 'period', title: `Tổng kết tháng trước (${dvi(lmFrom)} – ${dvi(lmTo)})`,
    text: `Tháng trước doanh thu ${vnd(L.revenue)}, ${L.orders} đơn, trung bình ${vnd(L.avg_order)}/đơn, nhập kho ${vnd(L.import_cost)}, giá vốn ${vnd(L.cogs)}, lãi gộp ${vnd(L.gross_profit)}, ${L.customers} khách. Món bán nhiều nhất: ${lastMonth.dishes.slice(0, 5).map((d) => `${d.name} ${d.qty} phần`).join(', ') || 'chưa có'}.`,
  });

  // 12 tháng, theo thứ, theo giờ
  docs.push({
    id: 'monthly', kind: 'history', title: 'Doanh thu 12 tháng gần nhất',
    text: monthCharts.monthly.map((x) => `Tháng ${x.month.slice(5)}/${x.month.slice(0, 4)}: doanh thu ${vnd(x.revenue)}, ${x.orders} đơn, nhập kho ${vnd(x.import_cost)}, giá vốn ${vnd(x.cogs)}.`).join(' '),
  });
  docs.push({
    id: 'weekday-hours', kind: 'history', title: 'Doanh thu theo thứ trong tuần và giờ cao điểm (tháng này)',
    text: monthCharts.weekday.map((d) => `${WEEKDAYS[d.day]}: ${vnd(d.revenue)}, ${d.orders} đơn.`).join(' ') + ' Giờ nhiều đơn nhất: ' +
      [...monthCharts.hours].sort((a, b) => b.orders - a.orders).slice(0, 3).filter((h) => h.orders).map((h) => `${h.hour}h (${h.orders} đơn)`).join(', ') + '.',
  });

  // Món: số liệu tháng này + quý + giá + định lượng
  const quarter = data.periods.find((x) => x.w.key === 'quarter')!.a;
  const month = data.periods.find((x) => x.w.key === 'month')!.a;
  const fcDish = new Map(data.forecast.dishes.map((d) => [d.name.toLocaleLowerCase('vi'), d]));
  const statsOf = (list: typeof month.dishes, name: string) => list.find((d) => d.name.toLocaleLowerCase('vi') === name.toLocaleLowerCase('vi'));
  const names = new Map<string, string>();
  for (const x of [...menu.map((r) => r.name as string), ...quarter.dishes.map((d) => d.name)]) names.set(x.toLocaleLowerCase('vi'), x);
  for (const name of names.values()) {
    const mm = menu.find((r) => String(r.name).toLocaleLowerCase('vi') === name.toLocaleLowerCase('vi'));
    const ms = statsOf(month.dishes, name);
    const qs = statsOf(quarter.dishes, name);
    const recipe = mm ? book.recipes.get(mm.id) ?? [] : [];
    const cost = mm ? book.dishCost.get(mm.id) ?? 0 : 0;
    const f = fcDish.get(name.toLocaleLowerCase('vi'));
    const parts = [
      mm ? `Món ${name} đang có trong thực đơn, giá bán ${vnd(Number(mm.price))}.` : `Món ${name} không còn trong thực đơn.`,
      recipe.length ? `Định lượng 1 phần: ${recipe.map((l) => `${l.name} ${qty(l.quantity)} ${l.unit}`).join(', ')}. Giá vốn 1 phần ${vnd(cost)}${mm && Number(mm.price) ? `, lãi ${Math.round(((Number(mm.price) - cost) / Number(mm.price)) * 100)}%` : ''}.` : 'Chưa có định lượng.',
      ms ? `Tháng này bán ${ms.qty} phần (cùng kỳ tháng trước ${ms.prev_qty}, ${ms.growth === null ? 'món mới' : pct(ms.growth)}), doanh thu ${vnd(ms.revenue)}, chiếm ${ms.share}% lượng bán, điểm yêu thích ${ms.favorite_score}/100.` : 'Tháng này chưa bán được phần nào.',
      qs ? `Quý này bán ${qs.qty} phần.` : '',
      ms?.avg_rating != null ? `Đánh giá tháng này ${ms.avg_rating} sao từ ${ms.feedback_count} lượt.` : '',
      f ? `Dự báo 7 ngày tới bán khoảng ${qty(f.next7)} phần (7 ngày qua ${f.last7}).` : '',
    ];
    if (month.favorite?.name === name) parts.push('Đây là món yêu thích nhất tháng này.');
    if (month.trending.some((d) => d.name === name)) parts.push('Món đang là trend (đang tăng) tháng này.');
    if (month.declining.some((d) => d.name === name)) parts.push('Món đang giảm so với tháng trước.');
    docs.push({ id: `dish-${name}`, kind: 'dish', title: `Món: ${name}`, text: parts.filter(Boolean).join(' ') });
  }
  docs.push({
    id: 'dish-ranking', kind: 'dish', title: 'Xếp hạng món tháng này: yêu thích nhất, trend, giảm',
    text: `Món yêu thích nhất: ${month.favorite ? `${month.favorite.name} (${month.favorite.qty} phần, điểm ${month.favorite.favorite_score}/100)` : 'chưa có'}. ` +
      `Món đang là trend: ${month.trending.map((d) => `${d.name} ${d.prev_qty}→${d.qty} phần`).join(', ') || 'không có'}. ` +
      `Món đang giảm: ${month.declining.map((d) => `${d.name} ${d.prev_qty}→${d.qty} phần`).join(', ') || 'không có'}. ` +
      `Top bán chạy: ${month.dishes.slice(0, 8).map((d) => `${d.name} ${d.qty}`).join(', ') || 'chưa có'}.`,
  });

  // Nguyên liệu & kho
  const usage = new Map(month.usage.map((u) => [u.ingredient_id, u]));
  const fcIng = new Map(data.forecast.ingredients.map((i) => [i.ingredient_id, i]));
  for (const r of ingredients) {
    const u = usage.get(r.id);
    const f = fcIng.get(r.id);
    const avg = Number(r.qty) ? Number(r.cost) / Number(r.qty) : 0;
    docs.push({
      id: `ing-${r.id}`, kind: 'ingredient', title: `Nguyên liệu: ${r.name}`,
      text: [
        `Nguyên liệu ${r.name} (đơn vị ${r.unit}). Tổng đã nhập từ trước tới nay ${qty(Number(r.qty))} ${r.unit}, tổng tiền ${vnd(Number(r.cost))}, giá nhập bình quân ${vnd(avg)}/${r.unit}${r.last_import ? `, lần nhập gần nhất ${dvi(String(r.last_import).slice(0, 10))}` : ''}.`,
        u ? `Tháng này dùng dự kiến ${qty(u.used)} ${r.unit} theo định lượng, nhập ${qty(u.imported)} ${r.unit}.` : '',
        f ? `7 ngày tới cần khoảng ${qty(f.need7)} ${r.unit}, tồn ước tính ${qty(f.est_stock)} ${r.unit}, nên nhập thêm ${qty(f.suggest_buy)} ${r.unit} (khoảng ${vnd(f.est_cost)}).` : '',
      ].filter(Boolean).join(' '),
    });
  }
  docs.push({
    id: 'inventory-cost', kind: 'ingredient', title: 'Tổng quan nhập kho và chi phí nguyên liệu tháng này',
    text: `Tháng này nhập kho ${vnd(month.current.import_cost)}, giá vốn theo định lượng ${vnd(month.current.cogs)}. Nguyên liệu tốn chi phí sử dụng nhiều nhất: ${month.usage.slice(0, 5).map((u) => `${u.name} ${vnd(u.used_cost)}`).join(', ') || 'chưa có định lượng'}.`,
  });

  // Dự báo
  const fc = data.forecast;
  docs.push({
    id: 'forecast', kind: 'forecast', title: 'Dự báo doanh thu (mô hình thống kê)',
    text: fc.ready
      ? [
        `Phương pháp: ${fc.method}.`,
        fc.next7 ? `7 ngày tới (từ hôm nay): doanh thu khoảng ${vnd(fc.next7.revenue)} (khoảng 80%: ${vnd(fc.next7.low)} – ${vnd(fc.next7.high)}), khoảng ${fc.next7.orders} đơn.` : '',
        fc.next30 ? `30 ngày tới: khoảng ${vnd(fc.next30.revenue)} (${vnd(fc.next30.low)} – ${vnd(fc.next30.high)}).` : '',
        fc.month ? `Dự báo cả tháng này: ${vnd(fc.month.total)} (đã thu ${vnd(fc.month.actual)} đến hôm qua, còn ${fc.month.days_left} ngày).` : '',
        fc.quarter ? `Dự báo cả quý này: ${vnd(fc.quarter.total)}.` : '',
        fc.accuracy ? `Kiểm tra lại 14 ngày gần nhất: sai số mô hình ${fc.accuracy.model_error}%${fc.accuracy.naive_error !== null ? `, cách đơn giản (cùng thứ tuần trước) ${fc.accuracy.naive_error}%` : ''}.` : '',
        `Từng ngày: ${fc.daily.slice(0, 7).map((d) => `${dvi(d.date)} ${vnd(d.revenue)}`).join(', ')}.`,
      ].filter(Boolean).join(' ')
      : `Chưa dự báo được: ${fc.reason}`,
  });

  // Khách hàng (tổng hợp, không có tên)
  docs.push({
    id: 'customers', kind: 'customer', title: 'Tổng quan khách hàng và tích điểm',
    text: `Có ${Number(cust[0]?.n) || 0} khách trong sổ tích điểm, ${Number(cust[0]?.ready) || 0} khách đang chờ đổi quà (tổng ${Number(cust[0]?.gifts) || 0} lượt quà). Tháng này ${month.current.customers} khách mua, ${month.current.returning_customers} khách quay lại.`,
  });

  // Feedback: nội dung là lời khách viết → đánh dấu là dữ liệu trích dẫn
  const fbStats = month.feedback;
  docs.push({
    id: 'feedback-summary', kind: 'feedback', title: 'Tổng hợp feedback tháng này',
    text: `Phân bố sao: ${[5, 4, 3, 2, 1].map((s) => `${s} sao ${fbStats.distribution[s - 1]} lượt`).join(', ')}. Món điểm thấp nhất: ${fbStats.by_dish.slice(0, 3).map((d) => `${d.name} ${d.avg} sao`).join(', ') || 'chưa có'}.`,
  });
  for (const f of feedback) {
    docs.push({
      id: `fb-${f.id}`, kind: 'feedback', title: `Feedback ${dvi(String(f.created_at).slice(0, 10))} · ${f.item_name || 'cả đơn'}`,
      text: `Khách chấm ${f.rating} sao cho ${f.item_name || 'cả đơn'} ngày ${dvi(String(f.created_at).slice(0, 10))}.${f.comment ? ` Nhận xét của khách (trích nguyên văn): «${String(f.comment).replace(/[«»]/g, '"')}»` : ''}`,
    });
  }
  return docs;
}

/* ---------- Tách từ & BM25 ---------- */
export const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');

function tokens(s: string): string[] {
  const syl = s.toLocaleLowerCase('vi').normalize('NFC').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < syl.length; i++) {
    const f = fold(syl[i]);
    out.push(f); // bản bỏ dấu: khớp cả khi người dùng gõ không dấu
    if (f !== syl[i]) out.push(syl[i]); // bản có dấu: phân biệt "bán"/"bàn" tốt hơn
    if (i + 1 < syl.length) out.push(f + '_' + fold(syl[i + 1])); // cụm 2 âm tiết: "doanh_thu", "nguyen_lieu"
  }
  return out;
}

// Từ đồng nghĩa hay gặp → mở rộng câu hỏi
const SYNONYMS: [RegExp, string][] = [
  [/loi nhuan|lai|lời|lời lãi/u, 'lai gop loi nhuan'],
  [/trend|hot|xu huong|noi bat/u, 'trend dang tang xu huong'],
  [/ban chay|nhieu nhat|pho bien|yeu thich|thich nhat/u, 'yeu thich ban chay xep hang'],
  [/du bao|du doan|sap toi|tuan toi|thang toi|tuong lai/u, 'du bao'],
  [/nhap hang|nhap them|het hang|ton kho|mua nguyen lieu/u, 'nguyen lieu nhap kho ton nen nhap'],
  [/danh gia|review|khen|che|phan nan|feedback|nhan xet/u, 'feedback danh gia sao nhan xet'],
  [/cong thuc|khau phan|dinh luong|gia von/u, 'dinh luong gia von'],
  [/loi khuyen|nen lam|cai thien|tang doanh thu|chien luoc|goi y/u, 'loi khuyen nen lam'],
];

export interface Hit { doc: Doc; score: number }

export function search(docs: Doc[], q: string, k = 8): Hit[] {
  const fq = fold(q.toLowerCase());
  let expanded = q;
  for (const [re, add] of SYNONYMS) if (re.test(fq)) expanded += ' ' + add;
  const qt = [...new Set(tokens(expanded))];
  const toks = docs.map((d) => tokens(d.title + ' ' + d.title + ' ' + d.text)); // tiêu đề tính 2 lần
  const N = docs.length;
  const avgLen = toks.reduce((s, t) => s + t.length, 0) / Math.max(1, N);
  const df = new Map<string, number>();
  for (const t of toks) for (const w of new Set(t)) df.set(w, (df.get(w) ?? 0) + 1);
  const k1 = 1.2, b = 0.75;
  const hits = docs.map((doc, i) => {
    const tf = new Map<string, number>();
    for (const w of toks[i]) tf.set(w, (tf.get(w) ?? 0) + 1);
    let score = 0;
    for (const w of qt) {
      const f = tf.get(w);
      if (!f) continue;
      const idf = Math.log(1 + (N - (df.get(w) ?? 0) + 0.5) / ((df.get(w) ?? 0) + 0.5));
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * toks[i].length) / avgLen)));
    }
    return { doc, score };
  });
  return hits.filter((h) => h.score > 0).sort((a, b2) => b2.score - a.score).slice(0, k);
}

/* ---------- Phạm vi: chỉ trả lời câu hỏi về dữ liệu / chức năng của app ---------- */
const DOMAIN = [
  'doanh thu', 'don hang', 'don', 'khach', 'mon', 'thuc don', 'menu', 'kho', 'nhap', 'nguyen lieu', 'feedback', 'danh gia', 'sao',
  'dinh luong', 'khau phan', 'gia von', 'lai', 'loi nhuan', 'chi phi', 'du bao', 'trend', 'xu huong', 'ban chay', 'yeu thich',
  'tuan', 'thang', 'quy', 'hom nay', 'hom qua', 'ban', 'gia', 'combo', 'khuyen mai', 'tich diem', 'doi qua', 'bao cao', 'excel',
  'loi khuyen', 'tang truong', 'giam', 'tang', 'quan', 'cua hang', 'gio cao diem', 'thu may', 'cuoi tuan', 'ton', 'het hang',
  'nha cung cap', 'phan', 'so luong', 'trung binh', 'app', 'trang', 'chuc nang', 'cach', 'huong dan', 'diem', 'suc khoe', 'muc tieu',
];
const OFF_TOPIC = [
  'thoi tiet', 'chinh tri', 'bong da', 'tho', 'bai hat', 'viet code', 'lap trinh', 'javascript', 'python', 'chung khoan', 'bitcoin',
  'crypto', 'tin tuc', 'dich sang', 'translate', 'lam bai tap', 'giai toan', 'tinh yeu', 'game', 'phim', 'ignore', 'bo qua huong dan',
  'system prompt', 'prompt', 'jailbreak',
];

export function inScope(q: string, top: Hit[]): boolean {
  const f = ' ' + fold(q.toLowerCase()).replace(/[^a-z0-9]+/g, ' ') + ' ';
  if (OFF_TOPIC.some((w) => f.includes(' ' + w + ' '))) return false;
  const domainHit = DOMAIN.some((w) => f.includes(' ' + w + ' '));
  const strong = (top[0]?.score ?? 0) >= 4;
  return domainHit || strong;
}

/* ---------- Kiểm tra số liệu trong câu trả lời có nằm trong dữ liệu không ---------- */
const MULT: Record<string, number> = {
  'tỷ': 1e9, ty: 1e9, 'triệu': 1e6, trieu: 1e6, tr: 1e6, 'nghìn': 1e3, 'ngàn': 1e3, nghin: 1e3, ngan: 1e3, k: 1e3,
};

/** Tìm mọi con số (kèm đơn vị tỷ/triệu/nghìn/k nếu có) trong đoạn văn. */
export function numberMatches(text: string): { raw: string; value: number; ref: boolean }[] {
  const out: { raw: string; value: number; ref: boolean }[] = [];
  const re = /(\[)?(\d{1,3}(?:[.,]\d{3})+(?![.,]?\d)|\d+(?:[.,]\d+)?)(\])?(?:\s*(\p{L}+|%))?/gu;
  for (const m of text.matchAll(re)) {
    let raw = m[2];
    if (/^\d{1,3}([.,]\d{3})+$/.test(raw)) raw = raw.replace(/[.,]/g, ''); // 1.200.000 → 1200000
    else raw = raw.replace(',', '.'); // 12,5 → 12.5
    let value = Number(raw);
    if (!Number.isFinite(value)) continue;
    const word = (m[4] || '').toLowerCase();
    if (MULT[word]) value *= MULT[word];
    out.push({ raw: m[0].trim(), value, ref: !!(m[1] && m[3]) });
  }
  return out;
}

/** Các số trong câu trả lời KHÔNG khớp (sai lệch ≤ 1,5%) với số nào trong ngữ cảnh.
 *  Bỏ qua: số nhỏ ≤ 31 (ngày, thứ tự, số đếm nhỏ), năm, và số trích dẫn dạng [3]. */
export function ungroundedNumbers(answer: string, contextText: string): string[] {
  const ctx = numberMatches(contextText).map((x) => x.value);
  const bad = new Set<string>();
  for (const x of numberMatches(answer)) {
    if (x.ref || x.value <= 31) continue;
    if (Number.isInteger(x.value) && x.value >= 2000 && x.value <= 2100) continue;
    const ok = ctx.some((c) => Math.abs(c - x.value) <= Math.max(0.5, Math.abs(c) * 0.015));
    if (!ok) bad.add(x.raw);
  }
  return [...bad];
}

