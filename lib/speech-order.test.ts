// Chạy: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseOrderMessage } from './parse-order';
import { readSpeech, speechToMessage } from './speech-order';

const MENU = [
  { id: 1, name: 'Gà cá mix đặc biệt', price: 45000, price_small: 35000, price_large: 60000 },
  { id: 2, name: 'Gà cá mix', price: 40000 },
  { id: 3, name: 'Pate cá hồi', price: 25000, price_small: null, price_large: 40000 },
];
const names = MENU.map((m) => m.name);
const say = (s: string) => parseOrderMessage(speechToMessage(s, names), MENU);

test('nói đủ thông tin, số đã là chữ số', () => {
  const r = say('chị Lan đặt 2 hộp gà cá mix đặc biệt size vừa 1 hộp pate cá hồi to số điện thoại 0905 123 456 địa chỉ 25 Hải Phòng');
  assert.deepEqual([r.name, r.phone, r.address], ['chị Lan', '0905123456', '25 Hải Phòng']);
  assert.deepEqual(r.lines.map((l) => [l.menuId, l.qty, l.size]), [[1, 2, 'vua'], [3, 1, 'to']]);
});

test('số đọc bằng chữ', () => {
  const r = say('tên là anh Bình hai hộp gà cá mix đặc biệt nhỏ và một pate cá hồi số điện thoại không chín không năm một hai ba bốn năm sáu địa chỉ hai trăm mười hai Trần Phú phí ship mười lăm nghìn');
  assert.deepEqual([r.name, r.phone, r.address, r.ship], ['anh Bình', '0905123456', '212 Trần Phú', 15000]);
  assert.deepEqual(r.lines.map((l) => [l.menuId, l.qty, l.size]), [[1, 2, 'nho'], [3, 1, '']]);
});

test('giữ nguyên chữ không phải số', () => {
  assert.equal(speechToMessage('địa chỉ 5 Hai Bà Trưng ghi chú không cay'), 'Địa chỉ: 5 Hai Bà Trưng\nGhi chú: không cay');
});

test('tổng, giảm giá, tên kèm món', () => {
  const r = say('tên Hoa 3 hộp gà cá mix giảm mười nghìn tổng cộng một trăm mười nghìn nha');
  assert.deepEqual([r.name, r.discount, r.total], ['Hoa', 10000, 110000]);
  assert.deepEqual(r.lines.map((l) => [l.menuId, l.qty]), [[2, 3]]);
});

const r2 = (s: string) => readSpeech(s, names);

test('nói vấp, ngập ngừng, lặp chữ', () => {
  const r = say('ờ chị chị Lan ừm đặt hai hai hộp gà gà cá mix đặc biệt ờ size vừa nha số điện thoại ờ không chín không năm một hai ba bốn năm sáu');
  assert.deepEqual([r.name, r.phone], ['chị Lan', '0905123456']);
  assert.deepEqual(r.lines.map((l) => [l.menuId, l.qty, l.size]), [[1, 2, 'vua']]);
});

test('tự sửa lời', () => {
  const r = say('tên Lan hai hộp gà cá mix à không ba hộp gà cá mix size nhỏ à nhầm size to địa chỉ 25 Hải Phòng à không 27 Hải Phòng');
  assert.deepEqual(r.lines.map((l) => [l.menuId, l.qty]), [[2, 3]]);
  assert.equal(r.address, '27 Hải Phòng');
  assert.equal(speechToMessage('size nhỏ à nhầm size to'), 'size to');
});

test('ồn: sai dấu, sai chữ, tách âm', () => {
  const x = r2('tên Hoa một hộp gà cá mít đặc biệt 2 pa tê cá hồi đĩa chỉ 5 Trần Phú số điện thoải khống chín không năm 123 456');
  const r = parseOrderMessage(x.message, MENU);
  assert.deepEqual(r.lines.map((l) => [l.menuId, l.qty]), [[1, 1], [3, 2]]);
  assert.deepEqual([r.name, r.address, r.phone], ['Hoa', '5 Trần Phú', '0905123456']);
  assert.ok(x.warnings.some((w) => w.includes('Gà cá mix đặc biệt')));
});

test('SĐT thiếu số 0 / thiếu số', () => {
  assert.equal(speechToMessage('số điện thoại 905 123 456'), 'SĐT: 0905123456');
  assert.ok(r2('số điện thoại 0905 123 45').warnings[0].includes('9 số'));
});

test('lọc lời thừa, câu hỏi', () => {
  assert.equal(speechToMessage('alo shop ơi cho em hỏi còn hàng không ạ, cho em đặt 2 hộp gà cá mix nhé, cảm ơn shop', names), '2 hộp Gà cá mix');
  assert.equal(speechToMessage('địa chỉ số nhà 12 Lê Lợi'), 'Địa chỉ: số nhà 12 Lê Lợi');
});

test('chia size trong câu, số lượng nói sau món', () => {
  assert.deepEqual(say('tên Lan ba hộp gà cá mix đặc biệt một vừa hai to').lines.map((l) => [l.menuId, l.qty, l.size]), [[1, 1, 'vua'], [1, 2, 'to']]);
  assert.equal(say('tên Lan ba hộp gà cá mix đặc biệt một vừa hai to').name, 'Lan');
  assert.deepEqual(say('gà cá mix hai hộp pate cá hồi một hộp').lines.map((l) => [l.menuId, l.qty]), [[2, 2], [3, 1]]);
});
