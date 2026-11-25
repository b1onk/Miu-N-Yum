// Đọc tin nhắn đặt hàng dán từ Zalo / Messenger thành đơn. Thuần quy tắc, không dùng AI, không gửi dữ liệu đi đâu.
import { hasSizes, sizePrice, type Size, type SizedPrice } from './sizes';

export interface ParseMenuItem extends SizedPrice { id: number; name: string }
export interface ParsedLine { menuId: number; name: string; price: number; qty: number; size: Size }
export interface ParsedOrder {
  name: string; phone: string; address: string;
  lines: ParsedLine[];
  /** Món khách gõ nhưng không có trong thực đơn. */
  unknown: string[];
  /** Tổng tiền ghi trong tin (0 = không ghi). */
  total: number;
  /** Phí ship, giảm giá ghi trong tin. */
  ship: number; discount: number;
  /** Dòng không hiểu (ghi chú của khách). */
  notes: string[];
  warnings: string[];
}

const fold = (s: string) => s.toLocaleLowerCase('vi').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
const clean = (s: string) => s.replace(/^[\s\-–—•*+,;:.|/]+|[\s\-–—•*+,;:|/]+$/g, '').replace(/\s+/g, ' ');
const tokens = (s: string) => fold(s).split(/[^a-z0-9]+/).filter(Boolean);

/* ---------- Size ---------- */
// Giữ dấu khi so: "to" là size nhưng "tô" là đơn vị
const SIZE_WORDS: Record<string, Size> = {
  nhỏ: 'nho', nho: 'nho', bé: 'nho', s: 'nho', vừa: 'vua', vua: 'vua', trung: 'vua', m: 'vua', to: 'to', lớn: 'to', bự: 'to', l: 'to',
};
const SIZE = '(nhỏ|nho|bé|vừa|vua|trung|to|lớn|bự|s|m|l)';
const END = '(?![\\p{L}\\p{N}])';
const START = '(?<![\\p{L}\\p{N}])';
const sizeOf = (w: string) => SIZE_WORDS[w.toLocaleLowerCase('vi')] ?? '';

/** Dòng chỉ ghi size: "vừa", "size to", "1 vừa 2 to". */
function sizeOnly(text: string): { qty: number | null; size: Size }[] | null {
  const re = new RegExp(`${START}(?:(\\d{1,2})\\s*(?:hộp|hộ|phần|suất|cái)?\\s*)?(?:(?:size|sz|cỡ)\\s*:?\\s*)?${SIZE}${END}`, 'giu');
  const found = [...text.matchAll(re)].map((m) => ({ qty: m[1] ? Number(m[1]) : null, size: sizeOf(m[2]) }));
  const rest = text.replace(re, '').replace(/(^|\s)(và|size|sz|cỡ)(?=\s|$)/giu, '').replace(/[\s,;:.+&()/-]/g, '');
  return found.length && !rest ? found : null;
}

/* ---------- SĐT, tiền ---------- */
const PHONE = /(?<!\d)(?:\(?\+?84\)?[\s.-]?0?|0)(?:[35789](?:[\s.-]?\d){8}|2(?:[\s.-]?\d){9})(?!\d)/;
const toPhone = (s: string) => s.replace(/\D/g, '').replace(/^840?/, '0');

const MONEY = /(\d{1,3}(?:[.,]\d{3})+|\d+)\s*(k|ka|nghin|ngan|trieu|tr|vnd|d|dong)?(\d)?(?![a-z0-9])/g;
/** Số tiền cuối cùng trong chuỗi đã bỏ dấu. "45k", "45.000đ", "45 nghìn", "1tr2", "45" (= 45.000). */
function money(folded: string): number {
  let v = 0;
  for (const m of folded.matchAll(MONEY)) {
    const raw = Number(m[1].replace(/[.,]/g, ''));
    const unit = m[2] ?? '';
    if (/^(tr|trieu)$/.test(unit)) v = raw * 1e6 + Number(m[3] ?? 0) * 1e5;
    else if (/^(k|ka|nghin|ngan)$/.test(unit)) v = raw * 1000;
    else v = raw < 1000 ? raw * 1000 : raw;
  }
  return v <= 1e9 ? v : 0;
}

/* ---------- Khớp món ---------- */
function near(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 3 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++; // sai / thừa / thiếu tối đa 1 ký tự
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}

interface Match { item: ParseMenuItem; score: number; unsure: boolean }

function bestMatch(text: string, menu: ParseMenuItem[]): Match | null {
  const want = tokens(text);
  if (!want.length) return null;
  const scored = menu.map((item) => {
    const have = tokens(item.name);
    const left = [...have];
    let hit = 0;
    let typos = 0;
    for (const t of want) {
      let i = left.indexOf(t);
      if (i < 0) { i = left.findIndex((x) => near(t, x)); if (i >= 0) typos++; }
      if (i >= 0) { left.splice(i, 1); hit++; }
    }
    // Chữ gần đúng chỉ tính một phần để món trùng hoàn toàn luôn đứng đầu
    return { item, score: (2 * (hit - typos * 0.3)) / (want.length + have.length), inside: hit === want.length };
  }).sort((a, b) => b.score - a.score);
  const [a, b] = scored;
  if (!a || a.score <= 0) return null;
  if (a.score >= 0.6) {
    // Bỏ dấu thì trùng nhau ("Pate gà" / "Pate gả"): ưu tiên tên đúng dấu
    const typed = clean(text).toLocaleLowerCase('vi');
    const exact = scored.find((x) => x.score === a.score && clean(x.item.name).toLocaleLowerCase('vi') === typed);
    if (exact) return { item: exact.item, score: exact.score, unsure: false };
    return { item: a.item, score: a.score, unsure: a.score < 1 || (!!b && a.score - b.score < 0.05) };
  }
  // Khách gõ tắt: mọi chữ đều nằm trong tên của đúng 1 món
  const inside = scored.filter((x) => x.inside);
  return inside.length === 1 && want.length > 1 ? { item: inside[0].item, score: inside[0].score, unsure: true } : null;
}

/* ---------- Dòng món ---------- */
const UNIT = '(?:hộp|hộ|hôp|hop|phần|phan|suất|suat|cái|cai|con|túi|tui|gói|goi|hũ|hu|lon|tô|chén|khay|bịch|bich|set|combo|pack)';
const LEAD = /^(?:(?:dạ|shop|ơi|quán|ad|cho|mình|em|chị|anh|đặt|lấy|order|mua|thêm|xin)(?:\s+|$)[,.]?\s*)+/iu;

interface ItemText { qty: number | null; unit: boolean; size: Size; rest: string }

function readItem(text: string, menu: ParseMenuItem[]): ItemText {
  let rest = clean(text.replace(LEAD, ''));
  let qty: number | null = null;
  let size: Size = '';
  let unit = false;
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => void) => {
    const m = rest.match(re);
    if (m) { fn(m); rest = clean(rest.replace(re, ' ')); }
  };
  const named = () => { const f = fold(rest); return menu.some((m) => fold(clean(m.name)) === f); };
  // Tên món có sẵn chữ "to", "vừa"… thì không tách size
  const takeSize = () => {
    if (size || named()) return;
    take(new RegExp(`${START}(?:size|sz|cỡ)\\s*:?\\s*${SIZE}${END}`, 'iu'), (m) => { size = sizeOf(m[1]); });
    if (!size) take(new RegExp(`\\(\\s*${SIZE}\\s*\\)`, 'iu'), (m) => { size = sizeOf(m[1]); });
    if (!size) take(new RegExp(`${START}${SIZE}$`, 'iu'), (m) => { size = sizeOf(m[1]); });
  };
  if (named()) return { qty, unit, size, rest };
  take(/(?:=|:)?\s*\d[\d.,]*\s*(?:k|ka|đ|vnđ|nghìn|ngàn)(?![\p{L}\p{N}])\s*$/iu, () => {}); // giá ghi cuối dòng
  take(new RegExp(`^(?:sl\\s*:?\\s*)?(\\d{1,3})(?![\\d/])\\s*(?:x(?=[\\s\\d]|$)|[*×.)])?\\s*(${UNIT}${END})?`, 'iu'), (m) => { qty = Number(m[1]); unit = !!m[2]; });
  takeSize(); // trước khi tìm "x2" ở cuối: "gà cá x2 (to)"
  if (qty === null) take(new RegExp(`${START}(?:[x×*]\\s*(\\d{1,3})|(?:sl|số lượng)\\s*:?\\s*(\\d{1,3}))\\s*${UNIT}?\\s*$`, 'iu'), (m) => { qty = Number(m[1] ?? m[2]); unit = true; });
  if (qty === null) take(new RegExp(`\\s(\\d{1,2})\\s*${UNIT}\\s*$`, 'iu'), (m) => { qty = Number(m[1]); unit = true; });
  if (qty === null) take(new RegExp(`^${UNIT}${END}(?=\\s)`, 'iu'), () => { unit = true; });
  takeSize(); // "gà cá to x2"
  if (!size && unit && !named()) take(new RegExp(`^${SIZE}${END}`, 'iu'), (m) => { size = sizeOf(m[1]); }); // "2 hộp to gà cá"
  return { qty, unit, size, rest };
}

/* ---------- Địa chỉ ---------- */
const ADDR = /(?<!\p{L})(?:đường|phường|p\.|quận|q\.|huyện|xã|thôn|ấp|tổ|khu|kđt|kdc|chung cư|toà|tòa|tầng|hẻm|kiệt|ngõ|ngách|số nhà|thành phố|thị trấn|tp|tphcm|hcm|đà nẵng|hà nội)(?!\p{L})/iu;
const ADDR_PLAIN = /\b(?:duong|phuong|quan|huyen|hem|kiet|ngo|chung cu|so nha|thanh pho|da nang|ha noi)\b/;
const isAscii = (s: string) => /^[\x00-\x7f]*$/.test(s);
const strongAddr = (s: string) => ADDR.test(s) || /^[a-zà-ỹ]{0,2}\d+[a-z]?\/\d/iu.test(s) || /^\d+[a-z](?=\s+\p{L})/iu.test(s)
  || (/\d/.test(s) && isAscii(s) && ADDR_PLAIN.test(fold(s)));
/** Số đứng đầu lớn quá thì là số nhà, không phải số lượng. */
const houseNo = (s: string) => Number.parseInt(s, 10) > 20;

const LABELS: [RegExp, 'name' | 'phone' | 'address' | 'item' | 'note'][] = [
  [/^(?:họ\s*(?:và\s*)?tên|tên(?:\s*(?:khách|kh|người nhận))?|người nhận|khách(?:\s*hàng)?|ten(?:\s*khach)?)\s*[:：]\s*/iu, 'name'],
  [/^(?:sđt|sdt|đt|dt|số điện thoại|so dien thoai|điện thoại|phone|tel|số đt)\s*[:：.]?\s*(?=[\d+(])/iu, 'phone'],
  [/^(?:địa chỉ|dia chi|đ\/c|đc|dc|d\/c|giao (?:đến|tới|về|qua)|ship (?:đến|tới|về|qua)|address)(?:\s*[:：]\s*|\s+)/iu, 'address'],
  [/^(?:món|mon|đơn|đơn hàng|sản phẩm|order|đặt)\s*[:：]\s*/iu, 'item'],
  [/^(?:ghi chú|ghi chu|note|lưu ý)\s*[:：]?\s*/iu, 'note'],
];
const TOTAL = /^(?:tong(?:\s*(?:cong|tien|bill|don|thanh toan|la|het))*|thanh tien|total|cod|thu ho|bill)(?=[\s:=\d]|$)/;
const CHAT = /^(?:ok|oke|okie|da|vang|cam on|thank|thanks|hi|hello|alo|shop oi|ad oi|chao)\b[^\d]{0,25}$/;

export function parseOrderMessage(message: string, menu: ParseMenuItem[]): ParsedOrder {
  const out: ParsedOrder = { name: '', phone: '', address: '', lines: [], unknown: [], total: 0, ship: 0, discount: 0, notes: [], warnings: [] };
  const addr: string[] = [];
  let sure = false; // đã có địa chỉ chắc chắn (có nhãn, tên phường / quận, số nhà kiểu 12/3…)
  // Số đứng đầu nhưng chưa chắc là địa chỉ hay món lạ ("2 pate tươi" / "2 Trần Phú")
  const maybe: string[] = [];
  let waiting: Size = ''; // size ghi trước món
  let afterUnknown = false; // dòng size sau món lạ thì thuộc về món lạ

  const addUnknown = (text: string) => { out.unknown.push(text); afterUnknown = true; };
  const reprice = (l: ParsedLine, size: Size) => ({ ...l, size, price: sizePrice(menu.find((x) => x.id === l.menuId)!, size) });

  const tryItem = (text: string, min: number): boolean => {
    const it = readItem(text, menu);
    if (it.qty === 0) return false;
    const m = bestMatch(it.rest, menu);
    if (!m || (m.score < min && !(it.qty && it.unit))) return false;
    if (m.unsure) out.warnings.push(`“${text}” được hiểu là món “${m.item.name}”, hãy kiểm tra lại.`);
    const size = it.size || waiting;
    waiting = '';
    afterUnknown = false;
    out.lines.push({ menuId: m.item.id, name: m.item.name, price: sizePrice(m.item, size), qty: it.qty ?? 1, size });
    return true;
  };

  const read = (raw: string): void => {
    let text = clean(raw);
    let label = '';
    for (const [re, key] of LABELS) {
      if (!re.test(text)) continue;
      text = clean(text.replace(re, ''));
      label = key;
      break;
    }
    if (!text) return;

    const phone = label === 'note' ? null : text.match(PHONE);
    if (phone) {
      const no = toPhone(phone[0]);
      if (!out.phone) out.phone = no;
      else if (no !== out.phone) out.notes.push('SĐT khác: ' + no);
      const bare = (s: string) => clean(s.replace(/[()]/g, ' ').replace(/(?:^|\s)(?:sđt|sdt|đt|số điện thoại|số đt|phone)\s*[:：.]?\s*$/iu, ''));
      const tag = label === 'name' ? 'Tên: ' : label === 'address' ? 'Địa chỉ: ' : '';
      const before = bare(text.slice(0, phone.index));
      const after = bare(text.slice(phone.index! + phone[0].length));
      if (before) read(tag + before);
      if (after) read((before || label === 'name' ? '' : tag) + after);
      return;
    }
    if (label === 'name') { out.name ||= text; return; }
    if (label === 'address') {
      if (!sure) maybe.push(...addr.splice(0));
      addr.push(text);
      sure = true;
      return;
    }
    if (label === 'note') { out.notes.push(text); return; }

    const f = fold(text);
    const t = f.match(TOTAL);
    const amount = t ? money(f.slice(t[0].length)) : 0;
    if (amount) { out.total = amount; return; }
    const fee = /^(?:phi\s*)?(?:ship|giao hang|van chuyen)\b/.test(f) ? money(f) : 0;
    if (fee) { out.ship = fee; return; }
    const off = /^(?:giam(?: gia)?|khuyen mai|voucher|discount)\b(?!.*%)/.test(f) ? money(f) : 0;
    if (off) { out.discount = off; return; }
    if (/^(?:phi )?(?:ship|giao hang|free ?ship|mien phi ship)\b/.test(f) || /^(?:da )?(?:ck|chuyen khoan)\b/.test(f)) { out.notes.push(text); return; }

    const sizes = sizeOnly(text);
    if (sizes) {
      const last = out.lines[out.lines.length - 1];
      if (afterUnknown) out.unknown[out.unknown.length - 1] += ' ' + text;
      else if (!last) waiting = sizes[0].size;
      else {
        out.lines.pop();
        for (const s of sizes) out.lines.push({ ...reprice(last, s.size), qty: s.qty || (sizes.length > 1 ? 1 : last.qty) });
        const sum = sizes.reduce((n, s) => n + (s.qty || 1), 0);
        if (sizes.length > 1 && last.qty > 1 && sum !== last.qty) out.warnings.push(`“${last.name}”: số lượng (${last.qty}) khác số theo size (${sum}).`);
      }
      return;
    }

    // Nhiều ý trên một dòng: "1 gà vừa, 2 cá to" / "Nguyễn A, 1 gà cá, 432 Trần Cao Văn"
    const parts = text.split(/\s*[,;+&|]\s*|\s+và\s+/iu).map(clean).filter(Boolean);
    if (parts.length > 1) {
      const n = parts.filter((p) => {
        const it = readItem(p, menu);
        return (bestMatch(it.rest, menu)?.score ?? 0) >= (it.qty ? 0.6 : 0.75);
      }).length;
      const whole = bestMatch(readItem(text, menu).rest, menu);
      if (n && (n > 1 || !whole || whole.score < 0.95)) { for (const p of parts) read(p); return; }
    }

    const strong = strongAddr(text);
    const it = readItem(text, menu);
    if (tryItem(text, strong ? 0.95 : it.qty ? 0.6 : 0.75)) return;
    if (label === 'item') { addUnknown(text); return; }
    if (CHAT.test(f)) return;
    if (it.qty && it.unit && !strong) { addUnknown(text); return; }

    const plain = !/\d/.test(text);
    if (strong) { addr.push(...(sure ? [] : maybe.filter(houseNo)), text); sure = true; return; }
    if (/^\d+\S*\s+\p{L}/u.test(text)) { maybe.push(text); return; }
    if (plain && !out.name && text.length <= 60) { out.name = text; return; }
    if (plain && sure) { addr.push(text); return; }
    if (plain && maybe.length) { maybe[maybe.length - 1] += ', ' + text; return; }
    out.notes.push(text);
  };

  const text = message.normalize('NFC').replace(/[​-‏﻿]/g, '').slice(0, 5000);
  for (const line of text.split(/\r?\n/).slice(0, 100)) read(line);

  // Chưa có địa chỉ: lấy dòng có số nhà lớn, không có thì dòng cuối. Còn lại là món lạ.
  if (!addr.length && maybe.length) {
    const i = maybe.findIndex(houseNo);
    addr.push(...maybe.splice(i < 0 ? maybe.length - 1 : i, 1));
  }
  for (const m of maybe) if (!addr.includes(m)) addUnknown(m);
  out.name = out.name.slice(0, 100);
  out.address = addr.join(', ').slice(0, 300);

  // Gộp dòng trùng món + size
  const merged: ParsedLine[] = [];
  for (const l of out.lines) {
    const ex = merged.find((x) => x.menuId === l.menuId && x.size === l.size);
    if (ex) ex.qty += l.qty; else merged.push(l);
  }
  out.lines = merged;

  for (const l of out.lines) {
    const m = menu.find((x) => x.id === l.menuId)!;
    if (!l.size && hasSizes(m)) out.warnings.push(`Món “${l.name}” chưa rõ size, đang tính giá gốc.`);
    if ((l.size === 'nho' && m.price_small == null) || (l.size === 'to' && m.price_large == null)) {
      out.warnings.push(`Món “${l.name}” chưa có giá size ${l.size === 'to' ? 'to' : 'nhỏ'}, đang tính giá gốc.`);
    }
  }
  if (!out.lines.length && !out.unknown.length) out.warnings.push('Không tìm thấy món nào trong tin.');
  for (const u of out.unknown) out.warnings.push(`“${u}” không có trong thực đơn.`);
  if (!out.name) out.warnings.push('Không thấy tên khách.');
  if (!out.phone) out.warnings.push('Không thấy số điện thoại.');
  if (!out.address) out.warnings.push('Không thấy địa chỉ.');
  return out;
}
