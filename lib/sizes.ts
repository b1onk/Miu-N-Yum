// Size món: '' = không chia size. Giá "vừa" là giá gốc của món; nhỏ / to để trống thì cũng lấy giá gốc.
export type Size = '' | 'nho' | 'vua' | 'to';
export const SIZES: Exclude<Size, ''>[] = ['nho', 'vua', 'to'];
export const SIZE_LABEL: Record<Size, string> = { '': 'Không size', nho: 'Nhỏ', vua: 'Vừa', to: 'To' };

export interface SizedPrice { price: number; price_small?: number | null; price_large?: number | null }

export const isSize = (v: unknown): v is Size => v === '' || SIZES.includes(v as never);
/** Món có giá riêng cho size nhỏ hoặc to. */
export const hasSizes = (m: SizedPrice) => m.price_small != null || m.price_large != null;
export const sizePrice = (m: SizedPrice, size: Size): number =>
  Number((size === 'nho' ? m.price_small : size === 'to' ? m.price_large : null) ?? m.price);
/** Size chọn sẵn khi bấm món trong thực đơn. */
export const defaultSize = (m: SizedPrice): Size => (hasSizes(m) ? 'vua' : '');
export const withSize = (name: string, size?: string | null) =>
  (size && isSize(size) ? `${name} (${SIZE_LABEL[size].toLocaleLowerCase('vi')})` : name);
