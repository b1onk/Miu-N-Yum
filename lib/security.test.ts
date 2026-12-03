import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ipBucket } from './ip';
import { passwordProblem } from './password';

test('IPv6 gom theo dải /64, IPv4 giữ nguyên', () => {
  assert.equal(ipBucket('203.0.113.7'), '203.0.113.7');
  assert.equal(ipBucket('::ffff:203.0.113.7'), '203.0.113.7');
  // Hai địa chỉ khác nhau trong cùng 1 dải /64 → cùng 1 key
  assert.equal(ipBucket('2001:db8:1:2::1'), '2001:db8:1:2::/64');
  assert.equal(ipBucket('2001:0db8:0001:0002:aaaa:bbbb:cccc:dddd'), '2001:db8:1:2::/64');
  assert.equal(ipBucket('[2001:db8:1:2::ffff]'), '2001:db8:1:2::/64');
  assert.notEqual(ipBucket('2001:db8:1:3::1'), ipBucket('2001:db8:1:2::1'));
  assert.equal(ipBucket('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(ipBucket('local'), 'local');
});

test('chính sách mật khẩu chặn loại dễ đoán', () => {
  for (const weak of ['12345678', '1234567890', 'aaaaaaaaaaaa', 'qwertyuiop', 'abcdefghijk', 'Matkhau@2024', 'password123!',
    'anhyeuem1999', '0905123456', 'tester12345', 'pt_owner2024']) {
    assert.ok(passwordProblem(weak, 'pt_owner'), `phải chặn "${weak}"`);
  }
  for (const ok of ['meo-uong-tra-sua', 'Ca phe sua da 7h', 'xK9#vT2!qLm4', '204816093357821']) {
    assert.equal(passwordProblem(ok, 'pt_owner'), null, `phải cho phép "${ok}"`);
  }
  // 72 byte: 30 chữ có dấu (mỗi chữ 3 byte) = 90 byte → từ chối
  assert.match(passwordProblem('ệ'.repeat(30)) ?? '', /72 byte|lặp lại/);
  assert.match(passwordProblem('ệaệbệcệdệeệfệgệhệiệkệlệmệnệoệpệqệrệsệtệu') ?? '', /72 byte/);
});
