// Trạng thái, mã và cách tính tiền đơn. Dùng chung cho server và giao diện.
export const STATUSES = ['new', 'cooking', 'shipping', 'done', 'cancelled'] as const;
export type OrderStatus = (typeof STATUSES)[number];
export const ACTIVE: OrderStatus[] = ['new', 'cooking', 'shipping'];
export const STATUS_LABEL: Record<OrderStatus, string> = {
  new: 'Mới', cooking: 'Đang làm', shipping: 'Đang giao', done: 'Hoàn thành', cancelled: 'Đã huỷ',
};
export const isStatus = (v: unknown): v is OrderStatus => STATUSES.includes(v as OrderStatus);

/** Bước kế tiếp. Đơn không có địa chỉ (khách lấy tại quán) thì bỏ qua bước giao. */
export function nextStep(o: { status: OrderStatus; address: string }): { status: OrderStatus; label: string } | null {
  if (o.status === 'new') return { status: 'cooking', label: 'Bắt đầu làm' };
  if (o.status === 'cooking') return o.address ? { status: 'shipping', label: 'Giao hàng' } : { status: 'done', label: 'Hoàn thành' };
  if (o.status === 'shipping') return { status: 'done', label: 'Hoàn thành' };
  return null;
}
export function prevStep(o: { status: OrderStatus; address: string }): OrderStatus | null {
  if (o.status === 'cooking') return 'new';
  if (o.status === 'shipping') return 'cooking';
  if (o.status === 'done') return o.address ? 'shipping' : 'cooking';
  if (o.status === 'cancelled') return 'new';
  return null;
}

/** Mã đơn, cũng là nội dung chuyển khoản. */
export const orderCode = (id: number) => `MIU${id}`;
/** Tìm mã đơn trong nội dung chuyển khoản (ngân hàng hay chèn thêm chữ trước / sau). */
export function findOrderCode(content: string): number | null {
  const m = /MIU[\s.-]?(\d{1,9})(?!\d)/i.exec(content);
  const id = m ? Number(m[1]) : 0;
  return id > 0 ? id : null;
}

/** Tổng = (tiền custom nếu có, không thì tiền món) + ship − giảm giá. */
export const orderTotal = (itemsTotal: number, custom: number, ship: number, discount: number) =>
  Math.max(0, (custom || itemsTotal) + ship - discount);
/** Tách khuyến mãi khỏi đơn đã lưu: ship = phí ship gốc (trước khi miễn), manual = phần giảm tay. */
export function orderParts(o: { ship_fee: number; discount: number; promo_kind?: string; promo_amount?: number }) {
  const promo = Number(o.promo_amount) || 0;
  const freeShip = o.promo_kind === 'free_ship' ? promo : 0;
  return { ship: o.ship_fee + freeShip, manual: Math.max(0, o.discount - (o.promo_kind && !freeShip ? promo : 0)) };
}
/** Tiền được tích điểm: không tính phí ship. */
export const pointsBase = (total: number, ship: number) => Math.max(0, total - ship);
