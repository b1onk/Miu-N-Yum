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
  for (let i = 0; i < words.length;) {
    if (!isNumWord(low(i))) { out.push(words[i++]); continue; }
    let j = i;
    while (j < words.length && isNumWord(low(j))) j++;
    const run = words.slice(i, j).map((_, k) => low(i + k));
    const next = bare(low(j));
    const counted = UNITS.has(next) || starts.has(next);
    if (run.some((w) => JOIN.has(w))) out.push(String(value(run)));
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
    const two = fw[j] && fw[j + 1] ? fw[j] + fw[j + 1] : '';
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
  // "3 hộp gà cá 1 vừa 2 to": phần chia size tách thành dòng riêng
  const pushItems = (line: string) => lines.push(...line.replace(/(?<=\p{L})\s+(?=\d{1,2}\s+(?:nhỏ|bé|vừa|to|lớn|bự)(?!\p{L}))/u, '\n').split('\n').flatMap((x) => x.split(!/^\d/.test(x) && QTY_LAST.test(x) ? QTY_AFTER : QTY)).map((x) => x.trim().replace(ITEM_END, '')).filter((x) => x && !FILLER.test(x)));
  let gotPhone = false;
  for (let line of s.split('\n')) {
    line = line.replace(/^[\s,.;:]+|[\s,.;:]+$/g, '');
    if (!line || /^(?:SĐT|Địa chỉ|Tên|Ghi chú):?$/u.test(line) || FILLER.test(line) || (CHATTER.test(line) && !/\d/.test(line))) continue;
    if (line.startsWith('SĐT:')) {
      const [no, rest] = phoneLine(line.slice(4), warnings);
      if (no && !gotPhone) { lines.push('SĐT: ' + no); gotPhone = true; }
      if (rest) pushItems(rest);
      continue;
    }
    if (line.startsWith('Tên:')) {
      // Tên không có số: phần từ số đầu tiên trở đi là món ("tên Lan 2 hộp gà cá")
      const m = line.match(/\s\d/);
      const name = (m ? line.slice(0, m.index) : line).replace(ITEM_END, '');
      if (name.length > 5) lines.push(name);
      if (!m) continue;
      line = line.slice(m.index! + 1);
    }
    if (LABELED.test(line) || MONEYLINE.test(line)) { lines.push(line.replace(ITEM_END, '')); continue; }
    pushItems(line);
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
