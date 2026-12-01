import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shipFee, shipTiersText } from './ship-fee';

test('phí ship theo từng mốc km', () => {
  assert.equal(shipFee(0), 0);
  assert.equal(shipFee(2999), 0);
  assert.equal(shipFee(3000), 10_000);
  assert.equal(shipFee(4999), 10_000);
  assert.equal(shipFee(5000), 15_000);
  assert.equal(shipFee(6999), 15_000);
  assert.equal(shipFee(7000), 25_000);
  assert.equal(shipFee(10_000), 25_000);
  assert.equal(shipFee(25_000), 25_000);
});

test('mô tả bảng giá', () => {
  assert.equal(shipTiersText(), 'Dưới 3 km: miễn phí · 3–5 km: 10.000đ · 5–7 km: 15.000đ · Từ 7 km: 25.000đ');
});
