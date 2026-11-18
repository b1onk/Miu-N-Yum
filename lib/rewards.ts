import { THRESHOLD } from './types';

/** Quy đổi tiền tích luỹ thành lượt quà, giữ lại tiền dư. */
export function applyRewards(balance: number, pending: number) {
  const extra = Math.floor(balance / THRESHOLD);
  return { balance: balance - extra * THRESHOLD, pending: pending + extra };
}

/** Trừ lại số tiền đã cộng (khi xoá đơn đã tích điểm). */
export function revertRewards(balance: number, pending: number, amount: number) {
  const total = Math.max(0, pending * THRESHOLD + balance - amount);
  return { balance: total % THRESHOLD, pending: Math.floor(total / THRESHOLD) };
}
