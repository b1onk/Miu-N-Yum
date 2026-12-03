// Chính sách mật khẩu, dùng chung cho API đổi mật khẩu và scripts/create-user.ts (không import 'server-only').
// Mật khẩu là lớp bảo vệ cuối cùng khi kẻ tấn công có nhiều IP để thử: chặn loại dễ đoán nhất ngay từ đầu.

export const PASSWORD_MIN = 10;
/** bcrypt chỉ dùng 72 BYTE đầu; chữ có dấu chiếm 2–3 byte nên phải đếm byte, không đếm ký tự. */
export const PASSWORD_MAX_BYTES = 72;

// Gốc của các mật khẩu hay gặp (đã bỏ số / ký tự đặc biệt ở đầu và cuối): "Matkhau@2024" → "matkhau"
const COMMON = new Set([
  'password', 'passw0rd', 'pass', 'matkhau', 'mat khau', 'iloveyou', 'anhyeuem', 'emyeuanh', 'yeuem', 'yeuanh', 'admin',
  'administrator', 'root', 'qwerty', 'qwertyuiop', 'asdfgh', 'zxcvbnm', 'abc', 'abcd', 'abcdef', 'welcome', 'letmein',
  'football', 'dragon', 'monkey', 'sunshine', 'princess', 'superman', 'batman', 'trustno', 'master', 'login', 'user',
  'tester', 'test', 'miunyum', 'miu', 'nyum', 'caphe', 'cafe', 'coffee', 'trasua', 'quan', 'chuquan', 'nhanvien',
  'vietnam', 'hanoi', 'saigon', 'danang', 'hue', 'khongbiet', 'motconvit', 'conmeo', 'meomeo', 'cuncon',
]);
const RUNS = ['01234567890123456789', '98765432109876543210', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiopasdfghjklzxcvbnm', '1qaz2wsx3edc4rfv'];

/** Lý do mật khẩu không đạt, hoặc null nếu được. */
export function passwordProblem(pw: string, username = ''): string | null {
  if (pw.length < PASSWORD_MIN) return `Mật khẩu tối thiểu ${PASSWORD_MIN} ký tự.`;
  if (Buffer.byteLength(pw, 'utf8') > PASSWORD_MAX_BYTES) return 'Mật khẩu quá dài (tối đa 72 byte — chữ có dấu tính 2–3 byte).';
  const low = pw.toLowerCase();
  if (/^(.)\1+$/.test(low)) return 'Mật khẩu không được là 1 ký tự lặp lại.';
  if (RUNS.some((r) => r.includes(low))) return 'Mật khẩu không được là dãy liên tiếp (123…, abc…, qwerty…).';
  if (/^\d+$/.test(pw) && pw.length < 12) return 'Mật khẩu toàn số phải từ 12 ký tự (số điện thoại, ngày sinh rất dễ đoán).';
  const user = username.trim().toLowerCase();
  if (user.length >= 3 && low.includes(user)) return 'Mật khẩu không được chứa tên đăng nhập.';
  const base = low.replace(/^[\d\W_]+|[\d\W_]+$/g, '');
  if (COMMON.has(base) || COMMON.has(base.replace(/\d+/g, ''))) return 'Mật khẩu quá phổ biến, dễ bị đoán. Hãy chọn cụm từ khác.';
  return null;
}
