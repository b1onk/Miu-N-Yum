// Định dạng tiền / ngày kiểu Việt Nam, không phụ thuộc Intl để chạy giống nhau trên mọi máy.

function group(intStr: string): string {
  return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function money(n: number | null | undefined): string {
  const v = Math.round(Number(n) || 0);
  return (v < 0 ? '-' : '') + group(String(Math.abs(v))) + ' ₫';
}

export function numberVi(n: number): string {
  const v = Math.round((Number(n) || 0) * 1000) / 1000;
  const [i, d] = String(Math.abs(v)).split('.');
  return (v < 0 ? '-' : '') + group(i) + (d ? ',' + d : '');
}

export const dateVi = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');

export function dateTimeVi(s: string): string {
  const [d, t = ''] = s.replace('T', ' ').split(' ');
  return `${t.slice(0, 5)} · ${dateVi(d)}`;
}

export function isoOf(d: Date): string {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}
export const todayIso = () => isoOf(new Date());
export const monthStartIso = () => todayIso().slice(0, 8) + '01';

export function isIsoDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
}

/** Đổi chuỗi người dùng gõ thành số nguyên không âm (bỏ dấu chấm/khoảng trắng). */
export function parseIntVi(s: string): number {
  const n = Math.floor(Number(s.replace(/[.\s₫đ]/g, '')));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Số thập phân, chấp nhận cả dấu phẩy. */
export function parseDecimalVi(s: string): number {
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : 0;
}
