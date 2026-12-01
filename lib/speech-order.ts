// Chuyển câu nói (đã nhận thành chữ) thành dạng tin nhắn đặt hàng để parseOrderMessage đọc được.
// Câu nói là 1 dòng dài, không dấu câu, hay bị vấp ("ờ… hai hai hộp"), tự sửa ("hai hộp à không ba hộp"),
// và khi ồn (đi mưa, gió) thường nghe sai dấu thanh / sai 1 chữ ("gà cá mít", "đĩa chỉ").
// Các bước: dọn câu → sửa tên món nghe sai → số chữ thành số → tách dòng theo từ khoá → lọc lời thừa.

const fold = (s: string) => s.toLocaleLowerCase('vi').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
const bare = (s: string) => fold(s).replace(/[^a-z0-9]/g, '');

/* ---------- Số đọc bằng chữ ---------- */
// So khớp có dấu: "năm" là 5 nhưng "Nam" (tên) thì không
const DIGIT: Record<string, number> = {
  không: 0, một: 1, mốt: 1, hai: 2, ba: 3, bốn: 4, tư: 4, năm: 5, lăm: 5, nhăm: 5, sáu: 6, bảy: 7, bẩy: 7, tám: 8, chín: 9,
};
// Trong phần SĐT chỉ có số nên nhận cả khi nghe sai dấu ("khống", "nắm", "sau")
const DIGIT_LOOSE: Record<string, number> = {
  khong: 0, hong: 0, mot: 1, hai: 2, ba: 3, bon: 4, tu: 4, nam: 5, lam: 5, sau: 6, bay: 7, tam: 8, chin: 9, linh: 0,
};
const JOIN = new Set(['mươi', 'mười', 'trăm', 'chục', 'linh', 'lẻ']);
const UNITS = new Set(['hop', 'ho', 'phan', 'suat', 'cai', 'con', 'tui', 'goi', 'hu', 'lon', 'to', 'chen', 'khay', 'bich', 'set', 'combo',
  'nghin', 'ngan', 'trieu', 'k', 'dong', 'vua', 'nho', 'be', 'bu', 'size']);
const isNumWord = (w: string) => w in DIGIT || JOIN.has(w);
const isNum = (w: string) => /^\d/.test(w) || isNumWord(w.toLocaleLowerCase('vi'));

/** "hai mươi lăm" → 25, "một trăm hai" → 120, "mười" → 10. */
function value(words: string[]): number {
  let hundreds = 0, tens = 0, pending = 0, afterHundred = false, odd = false;
  for (const w of words) {
    if (w === 'trăm') { hundreds = (pending || 1) * 100; pending = 0; afterHundred = true; }
    else if (w === 'mươi' || w === 'chục') { tens = (pending || 1) * 10; pending = 0; }
    else if (w === 'mười') { tens = 10; pending = 0; }
    else if (w === 'linh' || w === 'lẻ') odd = true;
    else pending = DIGIT[w];
  }
  // "một trăm hai" = 120 (nói tắt), "một trăm linh hai" = 102
  if (afterHundred && !tens && pending && !odd && words[words.length - 2] === 'trăm') pending *= 10;
  return hundreds + tens + pending;
}

function numbers(words: string[], starts: Set<string>): string[] {
  const out: string[] = [];
  const low = (k: number) => words[k]?.toLocaleLowerCase('vi') ?? '';
  // Viết hoa giữa câu là tên riêng ("Nguyễn Văn Linh", "Ba Đình"), không phải số
  const num = (k: number) => isNumWord(low(k)) && !(k > 0 && /^\p{Lu}/u.test(words[k]));
  for (let i = 0; i < words.length;) {
    if (!num(i)) { out.push(words[i++]); continue; }
    let j = i;
    while (j < words.length && num(j)) j++;
    const run = words.slice(i, j).map((_, k) => low(i + k));
    const next = bare(low(j));
    const counted = UNITS.has(next) || starts.has(next);
    if (!run.some((w) => w in DIGIT || w === 'mười')) out.push(...words.slice(i, j)); // "linh", "lẻ" đứng riêng
    else if (run.some((w) => JOIN.has(w))) out.push(String(value(run)));
    else if (run.length >= 3) out.push(run.map((w) => DIGIT[w]).join('')); // đọc từng số: SĐT, số nhà
    // "hai hộp", "một gà cá"; nói lặp "hai hai hộp" = 2 hộp
    else if (counted && run[0] !== 'không' && (run.length === 1 || run[0] === run[1])) out.push(String(DIGIT[run[0]]));
    else out.push(...words.slice(i, j)); // "Hai Bà Trưng", "không cay"
    i = j;
  }
  return out;
}

/* ---------- Mẫu từ khoá không phân biệt dấu thanh ---------- */
// Viết mẫu bằng chữ không dấu; mỗi nguyên âm khớp mọi dấu, khoảng trắng khớp nhiều khoảng trắng
const VOWEL: Record<string, string> = {
  a: 'aàáảãạăằắẳẵặâầấẩẫậ', e: 'eèéẻẽẹêềếểễệ', i: 'iìíỉĩị', o: 'oòóỏõọôồốổỗộơờớởỡợ', u: 'uùúủũụưừứửữự', y: 'yỳýỷỹỵ', d: 'dđ',
};
function vi(src: string): string {
  let out = '';
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') { const end = src[i + 1] === 'p' ? src.indexOf('}', i) : i + 1; out += src.slice(i, end + 1); i = end; }
    else if (VOWEL[c]) out += `[${VOWEL[c]}]`;
    else out += c === ' ' ? '\\s+' : c;
  }
  return out;
}
const B = '(?<![\\p{L}\\p{N}])';
const E = '(?![\\p{L}\\p{N}])';
const re = (s: string, flags = 'giu') => new RegExp(`${B}(?:${vi(s)})${/^\(\?<?[=!]/.test(s) ? '' : E}`, flags);

/* ---------- Dọn câu: vấp, từ đệm, tự sửa ---------- */
// Âm ngập ngừng (khớp đúng dấu để không xoá nhầm chữ thật)
const HESITATE = new RegExp(`${B}(?:ờ+|ơ+|ừ+m*|ư+m+|ừm+|um+|hm+|ầ+m*|ấy ấy|à+|ạ|hả|nhỉ|nha|nhé|nhá|nghen|nhen|khoan đã|khoan|chờ(?: em| chị| anh| mình)? (?:chút|xíu|tí)|để(?: em| chị| anh| mình| tôi)? xem)${E}`, 'giu');
// Cụm nhiều chữ nên so không dấu cũng an toàn
const FILLER_PHRASE = re('noi chung|kieu nhu la|kieu nhu|cai gi nhi|gi nhi|lam on|cam on(?: shop| nhieu| ban)?|shop oi|ad oi|ban oi|quan oi|alo|xin chao|chao shop');
// Tự sửa lời: phần trước cụm này bị thay bằng phần sau
const FIX = re('a khong|a nham|nham roi|nham|y lon|lon roi|a quen|khong phai|y la|y em la|y chi la|sua lai|doi lai|doi thanh');
const KEYWORDS = new Set(['ten', 'so', 'sdt', 'dia', 'size', 'ship', 'phi', 'giam', 'tong', 'ghi']);
const SIZES = new Set(['nho', 'be', 'vua', 'to', 'lon', 'bu']);

/** Bỏ âm ngập ngừng, chữ lặp, phần nói nhầm. Trả về mảng từ. */
function tidy(text: string): string[] {
  let s = text.normalize('NFC').replace(/[​-‏﻿]/g, '').replace(/[“”"…]/g, ' ').replace(/([,.;!?])/g, ' ');
  // "hai hộp gà cá à không ba hộp" → "ba hộp gà cá": nhớ vị trí sửa bằng dấu riêng rồi xử lý theo từ
  s = s.replace(FIX, ' \u0001 ').replace(HESITATE, ' ').replace(FILLER_PHRASE, ' ');
  let words = s.split(/\s+/).filter((w) => w && !/-$/.test(w)); // "g- gà"

  // Áp dụng tự sửa
  for (let k = words.indexOf('\u0001'); k >= 0; k = words.indexOf('\u0001')) {
    const after = words.slice(k + 1).find((w) => w !== '\u0001') ?? '';
    const a = bare(after);
    let from = k - 1;
    const same = (w: string) => (isNum(after) ? isNum(w) : KEYWORDS.has(a) || SIZES.has(a) ? bare(w) === a || (SIZES.has(a) && SIZES.has(bare(w))) : false);
    const hit = words.slice(0, k).map(same).lastIndexOf(true);
    if (hit >= 0 && k - hit <= 8) {
      from = hit;
      if (isNum(after)) while (from > 0 && isNum(words[from - 1])) from--; // cả cụm số
    }
    words = [...words.slice(0, Math.max(0, from)), ...words.slice(k + 1)];
  }

  // Nói lặp: "gà gà cá", "gà cá gà cá mix" (không gộp số: SĐT có "không không")
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    let skip = 0;
    for (let n = 3; n >= 1 && !skip; n--) {
      const a = words.slice(i, i + n), b = words.slice(i + n, i + 2 * n);
      if (b.length === n && a.every((w, x) => !isNum(w) && bare(w) === bare(b[x]))) skip = n;
    }
    if (skip) { i += skip - 1; continue; }
    // Chữ cái lẻ bị vấp trước chữ cùng âm đầu: "g gà" (giữ s/m/l là size, k là nghìn)
    if (/^\p{L}$/u.test(words[i]) && !/^[smlkx]$/i.test(words[i]) && words[i + 1] && bare(words[i + 1])[0] === bare(words[i])) continue;
    out.push(words[i]);
  }
  return out;
}

/* ---------- Sửa tên món nghe sai ---------- */
/** Sai / thừa / thiếu tối đa 1 ký tự (chữ ≥ 3 ký tự). */
function near(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 3 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}

interface Snap { end: number; exact: number; cost: number }
function snapAt(fw: string[], i: number, toks: string[]): Snap | null {
  let j = i, exact = 0, cost = 0, skipped = false;
  for (const t of toks) {
    if (/\d/.test(fw[j] ?? '') && fw[j] !== t) return null; // số lượng không phải một phần tên món
    const two = fw[j] && fw[j + 1] && !/\d/.test(fw[j + 1]) ? fw[j] + fw[j + 1] : '';
    if (fw[j] === t) { exact++; j++; }
    else if (two === t) { exact++; j += 2; } // "pa tê" → "pate"
    else if (fw[j] && near(fw[j], t)) { cost++; j++; }
    else if (two && near(two, t)) { cost++; j += 2; }
    else if (!skipped && toks.length >= 3 && exact) { skipped = true; cost++; } // ồn quá mất 1 chữ
    else return null;
  }
  const ok = exact * 2 >= toks.length || (toks.length === 1 && toks[0].length >= 5);
  return ok && cost <= Math.max(1, toks.length >> 1) ? { end: j, exact, cost } : null;
}

/** Thay cụm nghe gần giống tên món bằng đúng tên món: "gà cá mít" → "Gà cá mix". */
function snapMenu(words: string[], menuNames: string[]): { words: string[]; fixed: string[] } {
  const menu = menuNames.map((name) => ({ name, toks: fold(name).split(/[^a-z0-9]+/).filter(Boolean) })).filter((m) => m.toks.length);
  const fw = words.map(bare);
  const out: string[] = [];
  const fixed: string[] = [];
  for (let i = 0; i < words.length;) {
    let best: { name: string; s: Snap; len: number } | null = null;
    for (const m of menu) {
      const s = snapAt(fw, i, m.toks);
      if (s && (!best || m.toks.length - s.cost > best.len - best.s.cost)) best = { name: m.name, s, len: m.toks.length };
    }
    if (!best) { out.push(words[i++]); continue; }
    const heard = words.slice(i, best.s.end).join(' ');
    if (best.s.cost) fixed.push(`“${heard}” → “${best.name}”`);
    out.push(...best.name.split(/\s+/));
    i = best.s.end;
  }
  return { words: out, fixed };
}

/* ---------- Tách dòng ---------- */
const KEYS: [RegExp, string][] = [
  [re('(?:cho )?(?:so dien thoai|so di dong|so dt|sdt|dien thoai|so phone|phone)(?: la)?(?: cua (?:em|chi|anh|minh|toi))?(?: la)?'), '\nSĐT: '],
  [re('(?:dia chi|giao (?:den|toi|ve|qua)|ship (?:den|toi|ve|qua))(?: la)?(?: nha o| o)?'), '\nĐịa chỉ: '],
  [re('(?:ten khach(?: hang)?|khach ten|ten nguoi nhan|nguoi nhan|ten)(?: la)?(?: cua (?:em|chi|anh|minh))?(?: la)?'), '\nTên: '],
  [re('ghi chu|luu y|dan them|dan la'), '\nGhi chú: '],
  [re('(?<!(?:phi|tien) )(?=(?:phi ship|tien ship|phi giao hang|ship)\\s+(?:la\\s+)?\\d)'), '\n'],
  [re('(?=(?:free ship|freeship|mien phi ship))'), '\n'],
  [re('(?=(?:tong(?: cong| tien| don)?)\\s+(?:la\\s+)?\\d)'), '\n'],
  [re('(?=(?:giam gia|giam|khuyen mai)\\s+\\d)'), '\n'],
  [re('(?:dat|lay|order|mua)(?: (?:them|cho|giup|gium|dum))*'), '\n'],
];
const FILLER = /^(?:(?:dạ|vâng|shop|ơi|quán|cho|mình|em|chị|anh|tôi|tui|với|ạ|thêm|giúp|giùm|ok|oke|ừ|à|thì|là|và|rồi|nữa|luôn|đó|này|nhé|nha|của)(?:\s+|$))+$/iu;
// Câu hỏi / chào hỏi không thuộc đơn
// (chỉ bỏ dòng không có số, để không mất món / SĐT nói chung câu)
const CHATTER = re('con hang|het hang|bao nhieu|bao lau|co ai|xin loi|hoi xiu|(?:cho|muon) (?:(?:em|chi|anh|minh|toi) )?hoi', 'iu');
const LABELED = /^(?:SĐT|Địa chỉ|Tên|Ghi chú):/u;
const MONEYLINE = /^(?:phí|tiền|ship|free|miễn|tổng|giảm|khuyến)/iu;
// Trước số lượng: "… vừa 2 hộp pate" → xuống dòng trước "2 hộp"
const UNIT = '(?:hộp|hộ|phần|suất|cái|con|túi|gói|hũ|lon|tô|chén|khay|bịch|set|combo|ly|chai)(?!\\p{L})';
// Không tách khi số lượng nói sau tên món ("gà cá mix 2 hộp") hay là số theo size ("1 vừa 2 to")
const QTY = new RegExp(`\\s+(?=\\d{1,2}\\s+(?!(?:nhỏ|bé|vừa|to|lớn|bự)(?!\\p{L}))(?:${UNIT}\\s+)?(?!${UNIT}\\s*$)\\p{L})`, 'giu');
// Kiểu nói số lượng sau tên món ("gà cá hai hộp pate một hộp"): tách sau mỗi "N hộp"
const QTY_LAST = new RegExp(`\\d{1,2}\\s+${UNIT}\\s*$`, 'u');
const QTY_AFTER = new RegExp(`(?<=\\d{1,2}\\s+${UNIT})\\s+`, 'gu');
const ITEM_END =/\s+(?:và|với|rồi|nữa|luôn)$/iu;

/** Phần SĐT: gom số (nhận cả số nghe sai dấu), phần chữ phía sau trả về để đọc tiếp. */
function phoneLine(rest: string, warnings: string[]): [string, string] {
  const words = rest.split(/\s+/).filter(Boolean);
  let digits = '';
  let k = 0;
  for (; k < words.length; k++) {
    const w = words[k];
    const b = bare(w);
    if (/^[\d.+()-]+$/.test(w)) digits += w.replace(/\D/g, '');
    else if (b in DIGIT_LOOSE) digits += DIGIT_LOOSE[b];
    else if (/^(?:la|so|cua|em|chi|anh|minh|o|nhe|nha)$/.test(b) && !digits) continue;
    else break;
  }
  if (!digits) return ['', rest];
  if (/^84/.test(digits) && digits.length === 11) digits = '0' + digits.slice(2);
  if (/^[35789]\d{8}$/.test(digits)) digits = '0' + digits; // quên đọc số 0 đầu
  if (!/^0\d{9}$/.test(digits)) warnings.push(`SĐT nghe được “${digits}” có ${digits.length} số, hãy kiểm tra lại.`);
  return [digits, words.slice(k).join(' ')];
}

/* ---------- Nói tự nhiên (không nói từ khoá): phân loại từng cụm ---------- */
// Khách hay nói liền: "chị Lan ở 25 Hải Phòng lấy 2 hộp gà cá mix vừa, số 0905…".
// Cách làm: đánh dấu chữ nào thuộc món (số lượng, đơn vị, tên món, size), chữ nào là SĐT,
// phần còn lại tách thành cụm rồi đoán là tên / địa chỉ / ghi chú theo dấu hiệu trong cụm.
const TITLE = /^(?:anh|chị|em|cô|chú|bác|ông|bà|bạn|cháu|bé|dì|cậu|mợ|thím|thầy|chế|a|c)$/iu;
const UNIT_W = /^(?:hộp|hộ|phần|suất|cái|con|túi|gói|hũ|lon|tô|chén|khay|bịch|set|combo|ly|chai|xuất)$/iu;
const SIZE_W = /^(?:nhỏ|bé|vừa|to|lớn|bự|s|m|l)$/iu;
const MONEY_W = /^(?:nghìn|ngàn|k|đồng|triệu|tr|đ)$/iu;
const LINK_W = /^(?:và|với|thêm|mỗi|nữa|luôn|rồi|cộng)$/iu;
// Sau các chữ này, số vẫn thuộc cùng cụm (số nhà, giờ giao)
const KEEP_NUM = /^(?:số|nhà|kiệt|hẻm|ngõ|ngách|lô|tổ|block|tầng|phòng|căn|đường|phường|quận|ấp|thôn|xóm|khu|ở|tại|tới|đến|về|vào|lúc|khoảng|tầm|trước|sau|chung|cư)$/iu;
const ADDR_RE = /(?<!\p{L})(?:đường|phường|quận|huyện|xã|thôn|ấp|xóm|khu|kiệt|hẻm|ngõ|ngách|chung cư|toà|tòa|tầng|block|lô|thành phố|tp|thị trấn|thị xã|tỉnh|kđt|kdc|chợ|ngã (?:ba|tư|năm|sáu)|đối diện|gần|cạnh|công ty|văn phòng|cổng|số nhà|trường|bệnh viện|khách sạn|hải châu|thanh khê|sơn trà|liên chiểu|cẩm lệ|ngũ hành sơn|hoà vang|hòa vang|đà nẵng|hà nội|sài gòn|hcm|hồ chí minh|thủ đức|bình thạnh|gò vấp|tân bình)(?!\p{L})/iu;
const ADDR_START = new RegExp('^' + ADDR_RE.source, 'iu');
const ADDR_CUE = /^(?:(?:giao|ship|gửi|mang|đem|chở)(?:\s+hàng)?\s+(?:tới|đến|về|qua|ra|lên|vô|vào|ở|tại)|nhà\s+ở|nhà(?=\s+\d)|ở|tại|tới|đến)(?:\s+|$)/iu;
const NAME_CUE = /^(?:(?:giao|gửi|ship|đưa|chuyển)\s+cho|cho|của|khách|là)\s+/iu;
const NOTE_RE = /^(?:ít|nhiều|không\s+(?:bỏ|lấy|cho|cay|hành|rau|đá|đường|ớt|tiêu|nước|muối|mì)|đừng|bỏ\s+riêng|để\s+riêng|riêng|cay|giao\s+(?:lúc|trước|sau|vào|buổi|chiều|sáng|tối|trưa|nhanh|gấp|liền|sớm)|lúc|chiều|sáng|tối|trưa|(?:ngày|sáng|chiều|tối)\s+mai|mai\s+giao|hôm\s+nay|gấp|nhanh|sớm|thêm\s+(?!\d)\S)/iu;
const isDigit = (w: string) => /^\d/.test(w);
const isCap = (w: string) => /^\p{Lu}/u.test(w);

type Ctx = { name: boolean; address: boolean; first: boolean };

/** Đánh dấu chữ thuộc phần món. Tên món đã được đưa về đúng tên trong thực đơn ở bước sửa tên món. */
function itemMask(w: string[], menuToks: string[][]): boolean[] {
  const n = w.length, item = Array<boolean>(n).fill(false), menuAt = new Set<number>();
  const b = w.map(bare);
  for (let i = 0; i < n;) {
    const m = menuToks.find((t) => t.every((x, k) => b[i + k] === x));
    if (!m) { i++; continue; }
    menuAt.add(i);
    for (let k = 0; k < m.length; k++) item[i + k] = true;
    i += m.length;
  }
  const stop = (k: number) => k >= n || item[k] || isDigit(w[k]) || TITLE.test(w[k]) || KEEP_NUM.test(w[k]) || ADDR_RE.test(w[k]) || NOTE_RE.test(w.slice(k).join(' '));
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      const next = w[i + 1] ?? '';
      if (/^\d{1,2}$/.test(w[i])) {
        if (UNIT_W.test(next)) {
          item[i] = item[i + 1] = true;
          // Món ngoài thực đơn có đơn vị: "2 hộp bánh flan" → lấy thêm vài chữ sau đó
          if (!item[i - 1] && !menuAt.has(i + 2)) for (let j = i + 2; j < i + 6 && !stop(j); j++) item[j] = true;
        } else if (menuAt.has(i + 1)) item[i] = true;
        else if (SIZE_W.test(next) && (item[i - 1] || item[i - 2])) item[i] = item[i + 1] = true; // "1 vừa 2 to"
        else if (MONEY_W.test(next) && item[i - 1]) item[i] = item[i + 1] = true; // giá đọc kèm món
      } else if (SIZE_W.test(w[i]) && item[i - 1]) item[i] = true;
      else if (/^(?:size|cỡ|sai|sz)$/iu.test(w[i]) && SIZE_W.test(next)) item[i] = item[i + 1] = true;
      else if (/^x$/i.test(w[i]) && isDigit(next) && item[i - 1]) item[i] = item[i + 1] = true;
      else if (LINK_W.test(w[i]) && item[i - 1] && (item[i + 1] || isDigit(next))) item[i] = true;
    }
  }
  return item;
}

/** Đánh dấu chữ thuộc SĐT: chuỗi số liền nhau đủ 9–11 chữ số (kể cả số đọc bằng chữ nghe sai dấu). */
function phoneMask(w: string[], item: boolean[]): boolean[] {
  const phone = Array<boolean>(w.length).fill(false);
  const digitOf = (x: string) => (/^[\d.+()-]+$/.test(x) ? x.replace(/\D/g, '') : !/^\p{Lu}/u.test(x) && bare(x) in DIGIT_LOOSE ? String(DIGIT_LOOSE[bare(x)]) : null);
  for (let i = 0; i < w.length; i++) {
    if (item[i] || digitOf(w[i]) === null) continue;
    let j = i, digits = '', real = false;
    while (j < w.length && !item[j] && digitOf(w[j]) !== null && digits.length < 12) { digits += digitOf(w[j]); real ||= isDigit(w[j]); j++; }
    if (real && digits.length >= 9 && digits.length <= 11) {
      for (let k = i; k < j; k++) phone[k] = true;
      if (/^(?:số|sđt|đt)$/iu.test(w[i - 1] ?? '')) phone[i - 1] = true; // "số 0905…"
      i = j - 1;
    }
  }
  return phone;
}

/** Cắt phần chữ tự do thành cụm: trước "ở / tại / giao tới", trước danh xưng ("chị Lan"), trước số nhà, trước ghi chú. */
function splitFree(w: string[]): string[][] {
  const startsName = (k: number): boolean =>
    (TITLE.test(w[k]) && !!w[k + 1] && !isDigit(w[k + 1]) && !FILLER.test(w[k + 1]) && !UNIT_W.test(w[k + 1]))
    || (/^(?:cho|của|khách)$/iu.test(w[k]) && !!w[k + 1] && (startsName(k + 1) || isCap(w[k + 1])))
    || (/^(?:giao|gửi|ship|đưa|chuyển)$/iu.test(w[k]) && /^cho$/iu.test(w[k + 1] ?? '') && startsName(k + 1));
  const chunks: string[][] = [];
  let cur: string[] = [];
  for (let k = 0; k < w.length; k++) {
    const prev = w[k - 1] ?? '';
    const rest = w.slice(k).join(' ');
    const cut = k > 0 && (
      (ADDR_CUE.test(rest) && !/^(?:giao|ship|gửi|mang|đem|chở|hàng|nhà|số)$/iu.test(prev))
      || (startsName(k) && !/^(?:cho|của|khách|giao|gửi|ship|đưa|chuyển)$/iu.test(prev) && !TITLE.test(prev) && !(isCap(prev) && isCap(w[k])))
      || (isDigit(w[k]) && !KEEP_NUM.test(prev) && !isDigit(prev) && !/^(?:giờ|h|g|phút|tiếng|rưỡi)$/iu.test(w[k + 1] ?? ''))
      || (NOTE_RE.test(rest) && !NOTE_RE.test(cur.join(' ')) && !/^(?:không|giao)$/iu.test(prev))
      // "anh Tuấn kiệt 12…", "Hoa đường Hai Bà Trưng": chữ chỉ địa điểm mở đầu phần địa chỉ
      || (ADDR_START.test(rest) && !ADDR_RE.test(cur.join(' ')) && !cur.some(isDigit) && !ADDR_CUE.test(cur.join(' '))
        && !/^(?:số|nhà|giao|ship|gửi|ở|tại|tới|đến|về)$/iu.test(prev)));
    if (cut && cur.length) { chunks.push(cur); cur = []; }
    cur.push(w[k]);
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

/** Đoán 1 cụm là gì. force: cụm nằm sau từ khoá "địa chỉ" / "tên". */
function classify(ch: string[], ctx: Ctx, force?: 'name' | 'address', first = true): { kind: 'name' | 'address' | 'note' | 'plain' | 'skip'; text: string } {
  let t = ch.join(' ').replace(ITEM_END, '').trim();
  if (!t || FILLER.test(t) || (CHATTER.test(t) && !/\d/.test(t))) return { kind: 'skip', text: '' };
  const cue = t.match(NAME_CUE);
  const afterCue = cue ? t.slice(cue[0].length) : '';
  const nameLike = (s: string) => { const x = s.split(' '); return x.length <= 4 && !/\d/.test(s) && (TITLE.test(x[0]) ? x.length >= 2 : true); };
  if (cue && afterCue && (TITLE.test(afterCue.split(' ')[0]) || isCap(afterCue)) && nameLike(afterCue)) return { kind: 'name', text: afterCue };
  if (force === 'name' && nameLike(t)) return { kind: 'name', text: t };
  if (ADDR_CUE.test(t)) return { kind: 'address', text: t.replace(ADDR_CUE, '').replace(/^nhà\s+/iu, '') || t };
  if (TITLE.test(ch[0]) && ch.length >= 2 && nameLike(t)) return { kind: 'name', text: t };
  if (NOTE_RE.test(t) && (force !== 'address' || !first)) return { kind: 'note', text: t };
  const strip = t.replace(/^(?:giao|ship|gửi)\s+/iu, '');
  if (force === 'address' || ADDR_RE.test(t)) return { kind: 'address', text: strip };
  const no = /^(\d+)([a-z]?)(?:\/\d+[a-z]?)*$/iu.exec(ch[0]);
  // Số nhà: số lớn, có "/", có chữ cái kèm (12a), hoặc tên đường viết hoa phía sau
  if (no && ch.length >= 2 && (Number(no[1]) > 20 || ch[0].includes('/') || no[2] || ch.slice(1).some(isCap))) return { kind: 'address', text: t };
  if (no) return { kind: 'plain', text: t }; // "2 bánh flan": để bộ đọc tin tự đoán
  if (!ctx.name && ctx.first && nameLike(t)) return { kind: 'name', text: t };
  if (ctx.name && !ctx.address && ch.some(isCap)) return { kind: 'address', text: strip }; // "Hải Phòng" sau tên
  if (!ctx.name && nameLike(t) && ch.every(isCap)) return { kind: 'name', text: t };
  if (!ctx.address && ch.filter(isCap).length >= 2) return { kind: 'address', text: strip };
  return { kind: 'note', text: t };
}

export interface SpeechRead { message: string; warnings: string[] }

/** Câu nói → tin nhắn nhiều dòng + cảnh báo. menuNames giúp nhận đúng tên món và "hai gà cá" là 2 phần. */
export function readSpeech(text: string, menuNames: string[] = []): SpeechRead {
  const warnings: string[] = [];
  const starts = new Set(menuNames.map((n) => fold(n).split(/[^a-z0-9]+/).filter(Boolean)[0]).filter(Boolean));
  const snapped = snapMenu(tidy(text), menuNames);
  if (snapped.fixed.length) warnings.push(`Đã sửa tên món nghe chưa rõ: ${snapped.fixed.join(', ')}.`);
  let s = numbers(snapped.words, starts).join(' ');
  for (const [k, v] of KEYS) s = s.replace(k, v);
  s = s.replace(/[ \t]+/g, ' ');

  const lines: string[] = [];
  const menuToks = menuNames.map((n) => fold(n).split(/[^a-z0-9]+/).filter(Boolean)).filter((t) => t.length).sort((a, b) => b.length - a.length);
  // "3 hộp gà cá 1 vừa 2 to": phần chia size tách thành dòng riêng
  const pushItems = (line: string) => lines.push(...line.replace(/(?<=\p{L})\s+(?=\d{1,2}\s+(?:nhỏ|bé|vừa|to|lớn|bự)(?!\p{L}))/u, '\n').split('\n').flatMap((x) => x.split(!/^\d/.test(x) && QTY_LAST.test(x) ? QTY_AFTER : QTY)).map((x) => x.trim().replace(ITEM_END, '')).filter((x) => x && !FILLER.test(x)));
  const ctx: Ctx = { name: false, address: false, first: true };
  let addrAt = -1;
  let gotPhone = false;
  const addPhone = (text: string) => {
    const [no, rest] = phoneLine(text, warnings);
    if (no && !gotPhone) { lines.push('SĐT: ' + no); gotPhone = true; ctx.first = false; }
    return rest;
  };
  const put = (kind: string, text: string) => {
    if (kind === 'skip' || !text) return;
    if (kind === 'name') { if (!ctx.name) lines.push('Tên: ' + text); ctx.name = true; }
    else if (kind === 'address') {
      // Địa chỉ nói rời nhiều đoạn ("25 Hải Phòng … phường Thạch Thang") gộp làm một
      if (addrAt >= 0) lines[addrAt] += ', ' + text; else { addrAt = lines.length; lines.push('Địa chỉ: ' + text); }
      ctx.address = true;
    } else if (kind === 'note') lines.push('Ghi chú: ' + text);
    else lines.push(text);
    ctx.first = false;
  };

  /** Đọc 1 đoạn câu: tách phần món, SĐT, rồi đoán từng cụm còn lại. */
  const read = (text: string, force?: 'name' | 'address') => {
    const w = text.split(/\s+/).filter(Boolean);
    const item = itemMask(w, menuToks);
    const phone = phoneMask(w, item);
    for (let i = 0; i < w.length;) {
      const kind = item[i] ? 'item' : phone[i] ? 'phone' : 'free';
      let j = i;
      while (j < w.length && (item[j] ? 'item' : phone[j] ? 'phone' : 'free') === kind) j++;
      const part = w.slice(i, j);
      if (kind === 'item') { pushItems(part.join(' ')); ctx.first = false; }
      else if (kind === 'phone') { const rest = addPhone(part.join(' ')); if (rest) read(rest); }
      else {
        splitFree(part).forEach((ch, x) => {
          const c = classify(ch, ctx, force, x === 0);
          // Sau từ khoá "tên": chỉ cụm đầu là tên, phần sau đoán như thường
          if (force === 'name' && c.kind === 'name') force = undefined;
          put(c.kind, c.text);
        });
      }
      i = j;
    }
  };

  for (let line of s.split('\n')) {
    line = line.replace(/^[\s,.;:]+|[\s,.;:]+$/g, '');
    if (!line || /^(?:SĐT|Địa chỉ|Tên|Ghi chú):?$/u.test(line) || FILLER.test(line) || (CHATTER.test(line) && !/\d/.test(line))) continue;
    if (line.startsWith('SĐT:')) { const rest = addPhone(line.slice(4)); if (rest) read(rest); continue; }
    if (line.startsWith('Tên:')) { read(line.slice(4).trim(), 'name'); continue; }
    if (line.startsWith('Địa chỉ:')) { read(line.slice(8).trim(), 'address'); continue; }
    if (LABELED.test(line) || MONEYLINE.test(line)) { lines.push(line.replace(ITEM_END, '')); ctx.first = false; continue; }
    read(line);
  }
  return { message: lines.join('\n'), warnings };
}

export const speechToMessage = (text: string, menuNames: string[] = []) => readSpeech(text, menuNames).message;

/** Chấm điểm 1 cách nghe (để chọn giữa các phương án trình duyệt đưa ra): càng nhiều chữ khớp tên món / từ khoá / số càng tốt. */
export function speechScore(text: string, menuNames: string[]): number {
  const vocab = new Set(['so', 'dien', 'thoai', 'dia', 'chi', 'ten', 'ship', 'size', 'hop', 'phan', 'vua', 'nho', 'to', 'lon', 'tong', 'giam', 'nghin', 'ngan',
    ...Object.keys(DIGIT).map(bare), ...menuNames.flatMap((n) => fold(n).split(/[^a-z0-9]+/))]);
  return text.split(/\s+/).reduce((n, w) => n + (/\d/.test(w) || vocab.has(bare(w)) ? 1 : 0), 0);
}

/* ---------- Nói riêng từng ô ---------- */
export type SpeechField = 'name' | 'phone' | 'address' | 'note';
const FIELD_SAY: Record<SpeechField, { key: string; prefix: string }> = {
  name: { key: 'Tên:', prefix: 'tên' }, phone: { key: 'SĐT:', prefix: 'số điện thoại' },
  address: { key: 'Địa chỉ:', prefix: 'địa chỉ' }, note: { key: 'Ghi chú:', prefix: 'ghi chú' },
};

/** Ghép câu nói chính + các phần nói riêng; phần nói riêng thay phần tương ứng trong câu chính. */
export function mergeSpeech(main: string, parts: Partial<Record<SpeechField, string>>, menuNames: string[] = []): SpeechRead {
  const r = readSpeech(main, menuNames);
  const warnings = [...r.warnings];
  let lines = r.message.split('\n').filter(Boolean);
  const over: string[] = [];
  for (const f of Object.keys(FIELD_SAY) as SpeechField[]) {
    const said = parts[f]?.trim();
    if (!said) continue;
    const x = readSpeech(`${FIELD_SAY[f].prefix} ${said}`, menuNames);
    const got = x.message.split('\n').find((l) => l.startsWith(FIELD_SAY[f].key));
    if (!got) continue;
    lines = lines.filter((l) => !l.startsWith(FIELD_SAY[f].key));
    over.push(got);
    warnings.push(...x.warnings);
  }
  return { message: [...over, ...lines].join('\n'), warnings };
}
