// Chạy: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseOrderMessage } from './parse-order';
import { mergeSpeech, readSpeech, speechToMessage } from './speech-order';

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

/* ---------- Nói tự nhiên, không dùng từ khoá ---------- */
const info = (s: string) => {
  const r = say(s);
  return { name: r.name, phone: r.phone, address: r.address, items: r.lines.map((l) => `${l.qty} ${l.name}${l.size ? ' ' + l.size : ''}`), unknown: r.unknown, notes: r.notes };
};

test('tự nhiên: tên, ở, món, số', () => {
  assert.deepEqual(info('chị Lan ở 25 Hải Phòng lấy 2 hộp gà cá mix vừa số 0905 123 456'),
    { name: 'chị Lan', phone: '0905123456', address: '25 Hải Phòng', items: ['2 Gà cá mix vua'], unknown: [], notes: [] });
});

test('tự nhiên: món trước, giao tới, cho ai', () => {
  assert.deepEqual(info('2 hộp gà cá mix đặc biệt giao tới 12/3 Lê Lợi cho anh Bình 0905123456'),
    { name: 'anh Bình', phone: '0905123456', address: '12/3 Lê Lợi', items: ['2 Gà cá mix đặc biệt'], unknown: [], notes: [] });
});

test('tự nhiên: tên đường có chữ giống số', () => {
  assert.deepEqual(info('Bình 0905123456 nhà 40 Nguyễn Văn Linh 3 phần pate cá hồi to'),
    { name: 'Bình', phone: '0905123456', address: '40 Nguyễn Văn Linh', items: ['3 Pate cá hồi to'], unknown: [], notes: [] });
  assert.equal(info('Hoa đường Hai Bà Trưng gà cá mix đặc biệt hai hộp size to').address, 'đường Hai Bà Trưng');
});

test('tự nhiên: quận, ghi chú, tên ở cuối', () => {
  assert.deepEqual(info('cho em 2 gà cá mix với 1 pate cá hồi giao Hải Châu Đà Nẵng tên Minh'),
    { name: 'Minh', phone: '', address: 'Hải Châu Đà Nẵng', items: ['2 Gà cá mix', '1 Pate cá hồi'], unknown: [], notes: [] });
  assert.deepEqual(info('2 hộp gà cá mix ít cay giao lúc 5 giờ chiều cho Lan'),
    { name: 'Lan', phone: '', address: '', items: ['2 Gà cá mix'], unknown: [], notes: ['ít cay giao lúc 5 giờ chiều'] });
});

test('tự nhiên: kiệt, phường, món ngoài thực đơn, SĐT đọc bằng chữ', () => {
  assert.deepEqual(info('anh Tuấn kiệt 12 Hải Phòng phường Thạch Thang hai hộp bánh flan một hộp pate cá hồi không chín không năm một hai ba bốn năm sáu'),
    { name: 'anh Tuấn', phone: '0905123456', address: 'kiệt 12 Hải Phòng phường Thạch Thang', items: ['1 Pate cá hồi'], unknown: ['2 hộp bánh flan'], notes: [] });
});

test('tự nhiên: nói như nhắn tin', () => {
  assert.deepEqual(info('em đặt giúp chị 1 gà cá mix nhé, chị tên Mai, nhà ở 7 Lý Thái Tổ, sđt 0935 222 333, chiều mai giao nha'),
    { name: 'Mai', phone: '0935222333', address: '7 Lý Thái Tổ', items: ['1 Gà cá mix'], unknown: [], notes: ['chiều mai giao'] });
});

test('nói riêng từng ô thay phần nghe sai', () => {
  const m = mergeSpeech('chị Lan ở 25 Hải Phòng lấy 2 hộp gà cá mix số 0905 123 456', { address: 'hai mươi bảy Trần Phú', phone: 'không chín ba năm hai hai hai ba ba ba' }, names);
  const r = parseOrderMessage(m.message, MENU);
  assert.deepEqual([r.name, r.address, r.phone], ['chị Lan', '27 Trần Phú', '0935222333']);
  assert.deepEqual(r.lines.map((l) => [l.menuId, l.qty]), [[2, 2]]);
});
