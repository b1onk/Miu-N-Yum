// Chạy: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseOrderMessage } from './parse-order';

const MENU = [
  { id: 1, name: 'Gà cá mix đặc biệt', price: 45000, price_small: 35000, price_large: 60000 },
  { id: 2, name: 'Gà cá mix', price: 40000 },
  { id: 3, name: 'Pate cá hồi', price: 25000, price_small: null, price_large: 40000 },
];
const p = (s: string) => parseOrderMessage(s, MENU);
const lines = (s: string) => p(s).lines.map((l) => [l.menuId, l.qty, l.size, l.price]);

test('tin mẫu', () => {
  assert.deepEqual(p('Nguyễn văn A\n1 hộ Gà cá mix đặc biệt\n vừa\nTổng 45k\n0905000111\n432 Trần Cao Văn'), {
    name: 'Nguyễn văn A', phone: '0905000111', address: '432 Trần Cao Văn', total: 45000, ship: 0, discount: 0, unknown: [], notes: [], warnings: [],
    lines: [{ menuId: 1, name: 'Gà cá mix đặc biệt', price: 45000, qty: 1, size: 'vua' }],
  });
});
test('có nhãn, không dấu, khác thứ tự', () => {
  const r = p('SDT: +84 905 000 111\nDia chi: 12/3 Le Loi, Thanh Khe, Da Nang\nTen: Chi Lan\n2 hop ga ca mix dac biet size L\ntong cong: 120.000đ');
  assert.deepEqual([r.phone, r.address, r.name, r.total], ['0905000111', '12/3 Le Loi, Thanh Khe, Da Nang', 'Chi Lan', 120000]);
  assert.deepEqual(r.lines.map((l) => [l.menuId, l.qty, l.size]), [[1, 2, 'to']]);
});
test('một dòng', () => {
  const r = p('Anh Bình, 1 gà cá mix đặc biệt to, 2 pate cá hồi, 0905.123.456, 25 Hải Phòng');
  assert.deepEqual([r.name, r.phone, r.address], ['Anh Bình', '0905123456', '25 Hải Phòng']);
  assert.deepEqual(r.lines.map((l) => [l.menuId, l.qty, l.size]), [[1, 1, 'to'], [3, 2, '']]);
});
test('tên, sđt, địa chỉ chung dòng', () => {
  const r = p('Lan 0905123456 - 5 Trần Phú, Hải Châu\nPate cá hồi x3 (to)');
  assert.deepEqual([r.name, r.phone, r.address], ['Lan', '0905123456', '5 Trần Phú, Hải Châu']);
});
test('size', () => {
  assert.deepEqual(lines('3 hộp gà cá mix đặc biệt\n1 vừa 2 to'), [[1, 1, 'vua', 45000], [1, 2, 'to', 60000]]);
  assert.deepEqual(lines('gà cá mix đặc biệt nhỏ x2'), [[1, 2, 'nho', 35000]]);
  assert.deepEqual(lines('Pate cá hồi x3 (to)'), [[3, 3, 'to', 40000]]);
  assert.deepEqual(lines('2 hộp to gà cá mix đặc biệt'), [[1, 2, 'to', 60000]]);
  assert.deepEqual(lines('1 tô gà cá mix'), [[2, 1, '', 40000]]);
  assert.deepEqual(lines('1 hộp pate cá hồi\nnhỏ\n2 hộp gà cá mix đặc biệt\nsize S'), [[3, 1, 'nho', 25000], [1, 2, 'nho', 35000]]);
});
test('gõ sai, gõ tắt', () => {
  assert.equal(p('1 gà cá mix đặt biệt').lines[0].menuId, 1);
  assert.equal(p('1 hộp cá hồi').lines[0].menuId, 3);
});
test('tên người không thành món', () => {
  const r = p('Trần Mix Cá\n1 gà cá mix\n0905123456\n10 Lê Lợi');
  assert.equal(r.name, 'Trần Mix Cá');
  assert.equal(r.lines.length, 1);
});
test('món lạ không thành địa chỉ', () => {
  const r = p('Nam\n2 súp bò\n1 hộp thịt heo\n0905123456\n432 Trần Cao Văn\nP. Xuân Hà, quận Thanh Khê\nTổng 99k');
  assert.deepEqual(r.unknown.sort(), ['1 hộp thịt heo', '2 súp bò']);
  assert.equal(r.address, '432 Trần Cao Văn, P. Xuân Hà, quận Thanh Khê');
  assert.equal(r.total, 99000);
});
test('tiền', () => {
  for (const [s, v] of [['Tổng 45k', 45000], ['tổng: 45.000đ', 45000], ['Tổng tiền 45 nghìn', 45000], ['Tổng cộng 2 hộp 90k', 90000], ['Tổng 1tr2', 1200000], ['thành tiền = 45', 45000]] as const) {
    assert.equal(p(s).total, v, s);
  }
});
test('câu chào và ghi chú', () => {
  const r = p('Shop ơi cho mình đặt 1 gà cá mix vừa\nTên: Hà\nsđt 0987654321\nđc: 10 Lê Duẩn\nGhi chú: giao sau 5h\nCảm ơn shop');
  assert.deepEqual([r.name, r.phone, r.address, r.notes], ['Hà', '0987654321', '10 Lê Duẩn', ['giao sau 5h']]);
  assert.deepEqual(r.lines.map((l) => [l.menuId, l.size]), [[2, 'vua']]);
});
test('phí ship, giảm giá', () => {
  const r = p('Nam\n1 gà cá mix\nShip 15k\nGiảm giá 5.000đ\nTổng 50k\n0905123456\n10 Lê Lợi');
  assert.deepEqual([r.ship, r.discount, r.total, r.address], [15000, 5000, 50000, '10 Lê Lợi']);
  assert.equal(p('freeship').ship, 0);
});
test('tin rỗng', () => assert.equal(p('').lines.length, 0));
