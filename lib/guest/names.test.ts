import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guestDbExpiry, guestDbName, guestLike, guestPrefix, newGuestSid } from './names';

const env = { DB_NAME: 'miunyum' };

test('sid ↔ tên database tạm, đọc lại được hạn', () => {
  const exp = Date.UTC(2026, 11, 12, 10, 0, 0);
  const sid = newGuestSid(exp, 'a'.repeat(20));
  const name = guestDbName(sid, env)!;
  assert.match(name, /^miunyum_g_[0-9a-z]+_a{20}$/);
  assert.ok(name.length <= 64);
  assert.equal(guestDbExpiry(name, env), exp);
});

test('không bao giờ nhận database thật hay tên lạ là database tạm', () => {
  for (const n of ['miunyum', 'miunyum_dev', 'miunyum_g_', 'miunyum_g_abc', 'other_g_tnq1k0_' + 'a'.repeat(20), 'miunyum_g_tnq1k0_' + 'A'.repeat(20)]) {
    assert.equal(guestDbExpiry(n, env), null, n);
  }
  assert.equal(guestDbExpiry('miunyum_g_tnq1k0_' + 'a'.repeat(20), { DB_NAME: 'miunyum_g_tnq1k0_' + 'a'.repeat(20) }), null);
});

test('sid sai dạng (không phải do máy chủ tạo) không ra tên database', () => {
  for (const sid of ['g-' + 'a'.repeat(32), 'abc', 'g-tnq1k0-`; DROP DATABASE miunyum; --', 'g-tnq1k0-' + 'a'.repeat(21)]) {
    assert.equal(guestDbName(sid, env), null, sid);
  }
});

test('tiền tố chỉ gồm ký tự an toàn, LIKE escape gạch dưới', () => {
  assert.equal(guestPrefix({ DB_NAME: 'miu-nyum`x' }), 'miunyumx_g_');
  assert.equal(guestPrefix({ GUEST_DB_PREFIX: 'demo_g_' }), 'demo_g_');
  assert.equal(guestLike(env), 'miunyum\\_g\\_%');
});
