import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bestPromo, promoAmount, promoState, type Promo, type PromoCart } from './promotions';

const P = (o: Partial<Promo>): Promo => ({
  id: 1, name: 'KM', kind: 'percent', value: 10, max_off: null, min_order: 0, menu_ids: [],
  starts_at: null, ends_at: null, days: 0, time_from: null, time_to: null, auto_apply: true, active: true, ...o,
});
const cart: PromoCart = { lines: [{ menuId: 1, price: 50000, qty: 2 }, { menuId: 2, price: 30000, qty: 1 }], itemsTotal: 130000, custom: 0, ship: 15000 };

test('thời gian bắt đầu / kết thúc', () => {
  const p = P({ starts_at: '2026-12-01 08:00:00', ends_at: '2026-12-31 22:00:00' });
  assert.equal(promoState(p, '2026-12-01 07:59:59'), 'scheduled');
  assert.equal(promoState(p, '2026-12-01 08:00:00'), 'running');
  assert.equal(promoState(p, '2026-12-31 22:00:00'), 'ended');
  assert.equal(promoState({ ...p, active: false }, '2026-12-10 10:00:00'), 'off');
});

test('khung giờ trong ngày và thứ', () => {
  // 2026-12-01 là Thứ 3
  const happy = P({ time_from: '14:00', time_to: '16:00', days: 1 << 2 });
  assert.equal(promoState(happy, '2026-12-01 14:30:00'), 'running');
  assert.equal(promoState(happy, '2026-12-01 16:00:00'), 'idle');
  assert.equal(promoState(happy, '2026-12-02 14:30:00'), 'idle');
  // Qua đêm: 22h Thứ 3 → 2h sáng Thứ 4 vẫn tính theo Thứ 3
  const night = P({ time_from: '22:00', time_to: '02:00', days: 1 << 2 });
  assert.equal(promoState(night, '2026-12-01 23:00:00'), 'running');
  assert.equal(promoState(night, '2026-12-02 01:30:00'), 'running');
  assert.equal(promoState(night, '2026-12-02 23:00:00'), 'idle');
});

test('tiền giảm', () => {
  assert.equal(promoAmount(P({ value: 10 }), cart).amount, 13000);
  assert.equal(promoAmount(P({ value: 50, max_off: 20000 }), cart).amount, 20000);
  assert.equal(promoAmount(P({ value: 10, menu_ids: [1] }), cart).amount, 10000);
  assert.equal(promoAmount(P({ kind: 'amount', value: 500000 }), cart).amount, 130000);
  assert.equal(promoAmount(P({ kind: 'free_ship' }), cart).amount, 15000);
  assert.equal(promoAmount(P({ kind: 'free_ship' }), { ...cart, ship: 0 }).amount, 0);
  assert.equal(promoAmount(P({ min_order: 200000 }), cart).amount, 0);
  assert.equal(promoAmount(P({ menu_ids: [9] }), cart).amount, 0);
});

test('chọn khuyến mãi tự áp có lợi nhất', () => {
  const now = '2026-12-01 10:00:00';
  const list = [P({ id: 1, value: 10 }), P({ id: 2, kind: 'amount', value: 20000 }), P({ id: 3, kind: 'amount', value: 90000, auto_apply: false }),
    P({ id: 4, kind: 'amount', value: 50000, ends_at: '2026-11-30 00:00:00' })];
  assert.equal(bestPromo(list, cart, now)?.promo.id, 2);
  assert.equal(bestPromo([], cart, now), null);
});
