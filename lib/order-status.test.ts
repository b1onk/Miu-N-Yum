import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findOrderCode, nextStep, orderTotal } from './order-status';
import { crc16, vietQr } from './vietqr';

test('mã đơn trong nội dung chuyển khoản', () => {
  for (const [s, id] of [['MIU12', 12], ['CT DEN:123 miu 345 FT99', 345], ['NGUYEN A CK MIU1736.CT tu 0001', 1736], ['MIUNYUM', null], ['tien hang', null], ['MIU1234567890', null]] as const) {
    assert.equal(findOrderCode(s), id, s);
  }
});
test('tổng đơn', () => {
  assert.equal(orderTotal(80000, 0, 15000, 5000), 90000);
  assert.equal(orderTotal(80000, 100000, 15000, 0), 115000);
  assert.equal(orderTotal(10000, 0, 0, 20000), 0);
});
test('khách lấy tại quán bỏ bước giao', () => {
  assert.equal(nextStep({ status: 'cooking', address: '' })?.status, 'done');
  assert.equal(nextStep({ status: 'cooking', address: 'x' })?.status, 'shipping');
  assert.equal(nextStep({ status: 'done', address: 'x' }), null);
});
test('VietQR', () => {
  assert.equal(crc16('123456789'), '29B1');
  const q = vietQr({ bin: '970436', account: '0000000000', holder: '' }, 97000, 'MIU12');
  assert.match(q, /^000201010212 ?38540010A00000072701240006970436011000000000000208QRIBFTTA5303704540597000 ?5802VN62090805MIU126304[0-9A-F]{4}$/);
});
