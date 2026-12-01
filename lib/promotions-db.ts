import 'server-only';
import { ApiError, int, str } from './api';
import type { RowDataPacket } from './db';
import { ALL_DAYS, isPromoKind, type Promo } from './promotions';

const DT_RE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function rowToPromo(r: RowDataPacket): Promo {
  let ids: number[] = [];
  try {
    const v = JSON.parse(String(r.menu_ids || '[]'));
    if (Array.isArray(v)) ids = v.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  } catch {}
  return {
    id: Number(r.id), name: String(r.name), kind: isPromoKind(r.kind) ? r.kind : 'percent', value: Number(r.value),
    max_off: r.max_off == null ? null : Number(r.max_off), min_order: Number(r.min_order), menu_ids: ids,
    starts_at: r.starts_at || null, ends_at: r.ends_at || null, days: Number(r.days) & ALL_DAYS,
    time_from: r.time_from || null, time_to: r.time_to || null, auto_apply: !!Number(r.auto_apply), active: !!Number(r.active),
  };
}

function dateTime(v: unknown, field: string): string | null {
  if (v == null || v === '') return null;
  const s = String(v).trim();
  if (!DT_RE.test(s) || Number.isNaN(Date.parse(s.slice(0, 10)))) throw new ApiError(400, `${field} không hợp lệ.`);
  return (s.replace('T', ' ') + ':00').slice(0, 19);
}
function time(v: unknown, field: string): string | null {
  if (v == null || v === '') return null;
  const s = String(v).trim().slice(0, 5);
  if (!TIME_RE.test(s)) throw new ApiError(400, `${field} không hợp lệ.`);
  return s;
}

/** Đọc khuyến mãi gửi lên → giá trị cột theo thứ tự PROMO_COLS. */
export function readPromo(body: Record<string, unknown>): unknown[] {
  const name = str(body.name, 'Tên khuyến mãi', { required: true });
  const kind = body.kind;
  if (!isPromoKind(kind)) throw new ApiError(400, 'Loại khuyến mãi không hợp lệ.');
  const value = kind === 'free_ship' ? 0 : int(body.value, kind === 'percent' ? 'Phần trăm giảm' : 'Số tiền giảm', { min: 1, max: kind === 'percent' ? 100 : 1e10 });
  const maxOff = kind === 'percent' && body.max_off != null && body.max_off !== '' ? int(body.max_off, 'Giảm tối đa', { min: 1, max: 1e10 }) : null;
  const minOrder = int(body.min_order, 'Đơn tối thiểu', { max: 1e10 });
  const raw = Array.isArray(body.menu_ids) ? body.menu_ids : [];
  if (raw.length > 200) throw new ApiError(400, 'Chọn quá nhiều món.');
  const menuIds = kind === 'free_ship' ? [] : [...new Set(raw.map((x) => int(x, 'Món', { min: 1, max: 4_294_967_295 })))];
  const startsAt = dateTime(body.starts_at, 'Giờ bắt đầu');
  const endsAt = dateTime(body.ends_at, 'Giờ kết thúc');
  if (startsAt && endsAt && endsAt <= startsAt) throw new ApiError(400, 'Giờ kết thúc phải sau giờ bắt đầu.');
  const days = int(body.days, 'Ngày trong tuần', { max: ALL_DAYS });
  const timeFrom = time(body.time_from, 'Khung giờ từ');
  const timeTo = time(body.time_to, 'Khung giờ đến');
  return [name, kind, value, maxOff, minOrder, JSON.stringify(menuIds), startsAt, endsAt, days === ALL_DAYS ? 0 : days,
    timeFrom, timeTo, body.auto_apply === false ? 0 : 1, body.active === false ? 0 : 1];
}
export const PROMO_COLS = ['name', 'kind', 'value', 'max_off', 'min_order', 'menu_ids', 'starts_at', 'ends_at', 'days',
  'time_from', 'time_to', 'auto_apply', 'active'];
