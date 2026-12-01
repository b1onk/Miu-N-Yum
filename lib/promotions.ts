// Khuyến mãi soạn sẵn: kiểm tra thời gian chạy và tính tiền giảm. Dùng chung cho server và giao diện.
// Mọi thời gian là giờ của quán, dạng "YYYY-MM-DD HH:MM[:SS]" (so sánh chuỗi được vì cùng định dạng).

export const PROMO_KINDS = ['percent', 'amount', 'free_ship'] as const;
export type PromoKind = (typeof PROMO_KINDS)[number];
export const PROMO_KIND_LABEL: Record<PromoKind, string> = { percent: 'Giảm %', amount: 'Giảm tiền', free_ship: 'Miễn phí ship' };
export const isPromoKind = (v: unknown): v is PromoKind => PROMO_KINDS.includes(v as PromoKind);

export const DAY_LABEL = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
export const ALL_DAYS = 0b1111111;

export interface Promo {
  id: number; name: string; kind: PromoKind; value: number;
  /** Giảm tối đa (chỉ cho giảm %), null = không giới hạn. */
  max_off: number | null;
  /** Tiền món tối thiểu (không tính ship). */
  min_order: number;
  /** Món được giảm, rỗng = cả đơn. */
  menu_ids: number[];
  starts_at: string | null; ends_at: string | null;
  /** Bit 0 = Chủ nhật … bit 6 = Thứ 7. 0 = mọi ngày. */
  days: number;
  /** Khung giờ trong ngày "HH:MM". from > to = qua đêm (vd. 22:00 → 02:00). */
  time_from: string | null; time_to: string | null;
  /** Tự áp vào đơn mới khi đủ điều kiện. Tắt thì chỉ chọn tay. */
  auto_apply: boolean;
  /** Công tắc tay. Tắt = không dùng được dù đang trong thời gian. */
  active: boolean;
}

export interface PromoCart {
  lines: { menuId: number | null; price: number; qty: number }[];
  itemsTotal: number; custom: number; ship: number;
}

export type PromoState = 'off' | 'scheduled' | 'running' | 'idle' | 'ended';
export const PROMO_STATE_LABEL: Record<PromoState, string> = {
  off: 'Đang tắt', scheduled: 'Sắp chạy', running: 'Đang chạy', idle: 'Ngoài khung giờ', ended: 'Đã kết thúc',
};

const dow = (date: string) => new Date(date.slice(0, 10) + 'T00:00:00Z').getUTCDay();
const hhmm = (s: string) => s.slice(11, 16);
const prevDay = (date: string) => new Date(Date.parse(date.slice(0, 10) + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10);
const dayOn = (days: number, d: number) => !days || (days & (1 << d)) !== 0;

/** Trong khung giờ + đúng thứ. Khung qua đêm: phần sau 0h tính theo thứ của ngày bắt đầu. */
function inDaily(p: Pick<Promo, 'days' | 'time_from' | 'time_to'>, now: string): boolean {
  const t = hhmm(now);
  const from = p.time_from || '00:00';
  const to = p.time_to || '24:00';
  if (from === to) return dayOn(p.days, dow(now));
  if (from < to) return t >= from && t < to && dayOn(p.days, dow(now));
  if (t >= from) return dayOn(p.days, dow(now));
  return t < to && dayOn(p.days, dow(prevDay(now)));
}

export function promoState(p: Promo, now: string): PromoState {
  if (p.ends_at && now >= p.ends_at) return 'ended';
  if (!p.active) return 'off';
  if (p.starts_at && now < p.starts_at) return 'scheduled';
  return inDaily(p, now) ? 'running' : 'idle';
}

/** Số tiền giảm cho giỏ hàng (không xét thời gian). amount = 0 thì reason cho biết vì sao không áp được. */
export function promoAmount(p: Promo, cart: PromoCart): { amount: number; reason: string } {
  const goods = cart.custom || cart.itemsTotal;
  if (goods <= 0) return { amount: 0, reason: 'Đơn chưa có món.' };
  if (goods < p.min_order) return { amount: 0, reason: `Cần đơn từ ${p.min_order.toLocaleString('vi-VN')}đ.` };
  if (p.kind === 'free_ship') {
    return cart.ship > 0 ? { amount: cart.ship, reason: '' } : { amount: 0, reason: 'Đơn không có phí ship.' };
  }
  // Giảm theo món: chỉ tính món trong giỏ (tiền nhập tay không biết là món gì)
  const base = p.menu_ids.length
    ? cart.lines.reduce((s, l) => (l.menuId !== null && p.menu_ids.includes(l.menuId) ? s + l.price * l.qty : s), 0)
    : goods;
  if (base <= 0) return { amount: 0, reason: 'Giỏ không có món được giảm.' };
  let off = p.kind === 'percent' ? Math.round((base * Math.min(100, p.value)) / 100) : p.value;
  if (p.kind === 'percent' && p.max_off) off = Math.min(off, p.max_off);
  return { amount: Math.max(0, Math.min(off, base)), reason: '' };
}

/** Khuyến mãi tự áp có lợi nhất cho khách lúc này. */
export function bestPromo(promos: Promo[], cart: PromoCart, now: string): { promo: Promo; amount: number } | null {
  let best: { promo: Promo; amount: number } | null = null;
  for (const p of promos) {
    if (!p.auto_apply || promoState(p, now) !== 'running') continue;
    const { amount } = promoAmount(p, cart);
    if (amount > 0 && (!best || amount > best.amount)) best = { promo: p, amount };
  }
  return best;
}

/** Mô tả ngắn: "Giảm 10% (tối đa 30.000đ) · đơn từ 100.000đ". */
export function promoSummary(p: Promo, menuName?: (id: number) => string | undefined): string {
  const vnd = (n: number) => n.toLocaleString('vi-VN') + 'đ';
  const head = p.kind === 'percent' ? `Giảm ${p.value}%${p.max_off ? ` (tối đa ${vnd(p.max_off)})` : ''}`
    : p.kind === 'amount' ? `Giảm ${vnd(p.value)}` : 'Miễn phí ship';
  const parts = [head];
  if (p.kind !== 'free_ship' && p.menu_ids.length) {
    const names = p.menu_ids.map((id) => menuName?.(id)).filter(Boolean);
    parts.push(names.length ? `món ${names.join(', ')}` : `${p.menu_ids.length} món`);
  }
  if (p.min_order) parts.push(`đơn từ ${vnd(p.min_order)}`);
  return parts.join(' · ');
}

/** Mô tả lịch: "T2, T3 · 14:00–16:00 · từ 01/12 08:00 đến 31/12 22:00". */
export function scheduleSummary(p: Promo): string {
  const dt = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)} ${s.slice(11, 16)}`;
  const parts: string[] = [];
  if (p.days && p.days !== ALL_DAYS) parts.push(DAY_LABEL.filter((_, i) => p.days & (1 << i)).join(', '));
  if (p.time_from || p.time_to) parts.push(`${p.time_from || '00:00'}–${p.time_to || '24:00'}`);
  if (p.starts_at && p.ends_at) parts.push(`${dt(p.starts_at)} → ${dt(p.ends_at)}`);
  else if (p.starts_at) parts.push(`từ ${dt(p.starts_at)}`);
  else if (p.ends_at) parts.push(`đến ${dt(p.ends_at)}`);
  return parts.join(' · ') || 'Luôn chạy';
}

/** Giờ hiện tại trên máy (giao diện), cùng định dạng với DB. */
export function localNow(d = new Date()): string {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace('T', ' ');
}
