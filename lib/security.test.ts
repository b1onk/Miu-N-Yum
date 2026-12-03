import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ipBucket } from './ip';
import { passwordProblem } from './password';
import { crossSiteWrite } from './csrf';
import { GOOGLE_HOST } from './route-opt';

test('chặn request ghi đến từ trang khác (CSRF)', () => {
  const hosts = ['miunyum.netlify.app'];
  const h = (o: Record<string, string>) => new Headers(o);
  // Cùng trang → cho qua
  assert.equal(crossSiteWrite('POST', h({ origin: 'https://miunyum.netlify.app', 'sec-fetch-site': 'same-origin' }), hosts), null);
  // Đọc dữ liệu, Bearer token, hoặc không phải trình duyệt (không Origin/Sec-Fetch-Site) → cho qua
  assert.equal(crossSiteWrite('GET', h({ origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }), hosts), null);
  assert.equal(crossSiteWrite('POST', h({ authorization: 'Bearer x', origin: 'https://evil.example' }), hosts), null);
  assert.equal(crossSiteWrite('POST', h({}), hosts), null);
  // Trang khác → chặn
  assert.ok(crossSiteWrite('POST', h({ origin: 'https://evil.example' }), hosts));
  assert.ok(crossSiteWrite('DELETE', h({ origin: 'https://other.netlify.app', 'sec-fetch-site': 'same-site' }), hosts));
  assert.ok(crossSiteWrite('PUT', h({ 'sec-fetch-site': 'cross-site' }), hosts));
  assert.ok(crossSiteWrite('POST', h({ origin: 'null' }), hosts));
  assert.ok(crossSiteWrite('PATCH', h({ origin: 'https://miunyum.netlify.app.evil.example' }), hosts));
});

test('chỉ đi theo chuyển hướng tới tên miền Google thật', () => {
  for (const ok of ['www.google.com', 'maps.google.com', 'google.com.vn', 'www.google.de', 'google.co.uk', 'maps.app.goo.gl', 'g.co']) {
    assert.ok(GOOGLE_HOST.test(ok), ok);
  }
  for (const bad of ['google.evil.com', 'maps.google.com.evil.io', 'evilgoogle.com', 'goo.gl.evil.com', 'google.co.evil.com']) {
    assert.ok(!GOOGLE_HOST.test(bad), bad);
  }
});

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
