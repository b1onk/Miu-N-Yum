// Đơn đang soạn: giữ trong bộ nhớ để chuyển sang trang khác rồi quay lại không mất (tải lại trang thì mất).
import type { Size } from '@/lib/sizes';

// itemId + orig: món có sẵn trong đơn đang sửa, giữ nguyên giá đã bán nếu không đổi size
export interface DraftLine { menuId: number; itemId?: number; orig?: { price: number; size: Size }; name: string; price: number; qty: number; size: Size }
export interface Draft { name: string; phone: string; address: string; lines: DraftLine[]; custom: string; ship: string; discount: string; note: string; earn: boolean }

export const emptyDraft = (): Draft => ({ name: '', phone: '', address: '', lines: [], custom: '', ship: '', discount: '', note: '', earn: true });

let current = emptyDraft();
export const readDraft = () => current;
export const writeDraft = (d: Draft) => { current = d; };
export const clearDraft = () => { current = emptyDraft(); };
