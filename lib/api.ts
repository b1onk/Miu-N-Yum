import 'server-only';
import { cookies, headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE, bearerToken, clearedSessionCookie, verifySession, type SessionPayload } from './session';
import { liveSession } from './sessions-db';
import { writeAudit } from './audit';
import { runInGuestDb } from './db';
import { GUEST_BLOCKED, guestDbName } from './guest/names';
import { consumeAmount } from './ratelimit';
import { ipBucket } from './ip';

export { ipBucket };
import type { Role } from './types';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export type CurrentUser = SessionPayload & { role: Role };

/** Database tạm của phiên trải nghiệm đã bị xoá (hết hạn, hoặc đã đăng xuất ở tab khác). */
export const GUEST_ENDED = 'Phiên trải nghiệm đã kết thúc, dữ liệu thử đã được xoá. Bấm "Trải nghiệm" để bắt đầu lại.';

function guestEnded(): Response {
  const res = NextResponse.json({ error: GUEST_ENDED }, { status: 401 });
  res.cookies.set(clearedSessionCookie());
  return res;
}

/** fresh = true: luôn hỏi DB (thao tác ghi, dữ liệu nhạy cảm) để phiên đã thu hồi mất hiệu lực ngay trên mọi instance. */
export async function getSession(fresh = true): Promise<CurrentUser | null> {
  // Web dùng cookie httpOnly, app mobile gửi token qua header Authorization
  const token = bearerToken((await headers()).get('authorization')) ?? (await cookies()).get(SESSION_COOKIE)?.value;
  const session = await verifySession(token);
  if (!session) return null;
  // Khách trải nghiệm không có dòng trong bảng sessions; quyền như chủ quán nhưng chỉ trên dữ liệu của chính họ
  if (session.guest) return { ...session, role: 'owner' };
  const live = await liveSession(session.uid, session.tv, session.sid, fresh);
  return live ? { ...session, role: live.role } : null;
}

interface AuthOpts {
  /** Chỉ chủ quán (role = owner) được dùng. */
  owner?: boolean;
  /** false: không ghi nhật ký (vd. hỏi AI). */
  audit?: boolean;
}
/** audit(detail): thêm chi tiết vào nhật ký (vd. nội dung đơn vừa xoá). Gọi trong GET thì GET đó cũng được ghi. */
type Handler<C> = (req: Request, ctx: C & { user: CurrentUser; audit: (detail: unknown) => void }) => Promise<Response>;

/** Bọc route handler: bắt buộc đăng nhập, kiểm tra quyền, ghi nhật ký, trả lỗi dạng JSON. */
export function withAuth<C extends object>(fn: Handler<C>, opts: AuthOpts = {}) {
  return async (req: Request, ctx: C): Promise<Response> => {
    try {
      const write = req.method !== 'GET' && req.method !== 'HEAD';
      const user = await getSession(write || !!opts.owner);
      if (!user) {
        // Xoá cookie hỏng/đã thu hồi, nếu không proxy vẫn thấy chữ ký hợp lệ và chuyển /login ↔ / mãi
        const res = NextResponse.json({ error: 'Bạn cần đăng nhập.' }, { status: 401 });
        res.cookies.set(clearedSessionCookie());
        return res;
      }
      const path = new URL(req.url).pathname;
      const run = async () => {
        const log = (action: string, detail?: unknown) =>
          writeAudit({ userId: user.uid, username: user.username, action, detail, ip: clientIp(req) });
        if (opts.owner && user.role !== 'owner') {
          await log(`TỪ CHỐI ${req.method} ${path}`);
          throw new ApiError(403, 'Chỉ tài khoản chủ quán được dùng chức năng này.');
        }
        let detail: unknown;
        let noted = false;
        const res = await fn(req, { ...ctx, user, audit: (d) => { detail = d; noted = true; } });
        if ((write || noted) && opts.audit !== false && res.status < 400) await log(`${req.method} ${path}`, detail);
        return res;
      };
      if (!user.guest) return await run();

      // Khách trải nghiệm: mọi query của request (kể cả nhật ký) chạy trên database tạm của riêng phiên này
      const database = guestDbName(user.sid);
      if (!database) return guestEnded();
      const blocked = GUEST_BLOCKED[path.replace(/\/+$/, '')];
      if (blocked) throw new ApiError(403, blocked);
      if (Math.random() < 0.02) {
        void import('./guest/provision').then((m) => m.sweepGuestDbs()).catch((e) => console.error('Không dọn được database trải nghiệm:', e));
      }
      try {
        return await runInGuestDb(database, run);
      } catch (err) {
        if ((err as { code?: string })?.code === 'ER_BAD_DB_ERROR') return guestEnded();
        throw err;
      }
    } catch (err) {
      return errorResponse(err);
    }
  };
}

// Lỗi kết nối CSDL thường gặp → thông báo dễ hiểu thay vì "Lỗi máy chủ"
const DB_ERRORS: Record<string, string> = {
  ECONNREFUSED: 'Không kết nối được MySQL. Hãy kiểm tra MySQL đã chạy và DB_HOST/DB_PORT đúng.',
  ETIMEDOUT: 'Kết nối MySQL bị quá thời gian. Kiểm tra DB_HOST/DB_PORT và tường lửa.',
  ENOTFOUND: 'Không tìm thấy máy chủ MySQL (DB_HOST sai).',
  ER_ACCESS_DENIED_ERROR: 'MySQL từ chối đăng nhập. Kiểm tra DB_USER/DB_PASSWORD.',
  ER_BAD_DB_ERROR: 'Chưa có database. Hãy chạy: npm run db:init',
  ER_NO_SUCH_TABLE: 'Chưa có bảng dữ liệu. Hãy chạy: npm run db:init',
  ER_BAD_FIELD_ERROR: 'Cấu trúc bảng đã cũ. Hãy chạy: npm run db:init',
  HANDSHAKE_SSL_ERROR: 'Lỗi SSL khi kết nối MySQL. Kiểm tra DB_SSL.',
};

export function errorResponse(err: unknown): Response {
  if (err instanceof ApiError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error(err);
  const dbMessage = DB_ERRORS[(err as { code?: string })?.code ?? ''];
  if (dbMessage) return NextResponse.json({ error: dbMessage }, { status: 503 });
  const msg = err instanceof Error ? err.message : '';
  if (/insecure transport|requires SSL|secure transport/i.test(msg)) {
    return NextResponse.json({ error: 'MySQL yêu cầu SSL. Hãy đặt biến DB_SSL=1.' }, { status: 503 });
  }
  if (msg.includes('AUTH_SECRET')) {
    return NextResponse.json({ error: 'Thiếu AUTH_SECRET (ít nhất 16 ký tự) trong biến môi trường.' }, { status: 500 });
  }
  return NextResponse.json({ error: 'Lỗi máy chủ. Vui lòng thử lại.' }, { status: 500 });
}

/** Đọc body dạng text, từ chối nếu vượt quá maxBytes (kể cả khi không có Content-Length). */
export async function readText(req: Request, maxBytes: number): Promise<string> {
  return (await readBytes(req, maxBytes)).toString('utf8');
}

/** Đọc body thô, từ chối (413) nếu vượt quá maxBytes — đọc theo luồng nên không tin vào Content-Length. */
export async function readBytes(req: Request, maxBytes: number): Promise<Buffer> {
  const tooBig = () => new ApiError(413, 'Dữ liệu gửi lên quá lớn.');
  const declared = Number(req.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw tooBig();
  if (!req.body) return Buffer.alloc(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      throw tooBig();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** Body JSON dạng object. Mặc định tối đa 64 KB — đủ cho mọi form của app. */
export async function readJson(req: Request, { maxBytes = 64 * 1024 } = {}): Promise<Record<string, unknown>> {
  // Chỉ nhận application/json: form HTML và fetch "đơn giản" (text/plain) từ trang khác không gửi được kiểu này
  const type = (req.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') throw new ApiError(415, 'Dữ liệu gửi lên phải là JSON.');
  const text = await readText(req, maxBytes);
  try {
    const body = JSON.parse(text);
    if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {}
  throw new ApiError(400, 'Dữ liệu gửi lên không hợp lệ.');
}

/** IP người gọi. Trên Netlify dùng header do Netlify tự đặt.
 *  X-Forwarded-For do client tự gửi được → chỉ tin khi app chạy sau proxy của mình (TRUST_PROXY=1), và lấy giá trị
 *  proxy đó thêm vào (cuối danh sách) chứ không lấy giá trị đầu (client đặt tuỳ ý). Không có thì coi là 'local'. */
export function clientIp(req: Request): string {
  const nf = req.headers.get('x-nf-client-connection-ip')?.trim();
  if (nf) return nf.slice(0, 64);
  if (process.env.TRUST_PROXY === '1') {
    const xff = req.headers.get('x-forwarded-for')?.split(',').map((s) => s.trim()).filter(Boolean);
    if (xff?.length) return xff[xff.length - 1].slice(0, 64);
  }
  return 'local';
}

/** clientIp() đã gom dải, dùng cho key rate limit / hạn mức. Nhật ký vẫn ghi clientIp() đầy đủ. */
export const rateIp = (req: Request) => ipBucket(clientIp(req));

export function str(v: unknown, field: string, { max = 100, required = false } = {}): string {
  const s = typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
  if (required && !s) throw new ApiError(400, `${field} không được để trống.`);
  if (s.length > max) throw new ApiError(400, `${field} tối đa ${max} ký tự.`);
  return s;
}

/** Số nguyên không âm (tiền VNĐ, số lượng). */
export function int(v: unknown, field: string, { min = 0, max = 1e13 } = {}): number {
  const n = Math.floor(Number(v ?? 0));
  if (!Number.isFinite(n) || n < min || n > max) throw new ApiError(400, `${field} không hợp lệ.`);
  return n;
}

export function decimal(v: unknown, field: string): number {
  const n = Math.round(Number(v) * 1000) / 1000;
  if (!Number.isFinite(n) || n <= 0 || n > 1e9) throw new ApiError(400, `${field} phải lớn hơn 0.`);
  return n;
}

export const MAX_ID = 4_294_967_295; // INT UNSIGNED

export async function idParam(params: Promise<{ id: string }>): Promise<number> {
  const { id } = await params;
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) throw new ApiError(400, 'ID không hợp lệ.');
  return n;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Đọc khoảng ngày ?from=YYYY-MM-DD&to=YYYY-MM-DD, mặc định: đầu tháng → hôm nay. */
export function dateRange(url: URL): { from: string; to: string } {
  const today = todayLocal();
  let from = url.searchParams.get('from') || today.slice(0, 8) + '01';
  let to = url.searchParams.get('to') || today;
  if (!DATE_RE.test(from) || !DATE_RE.test(to)) throw new ApiError(400, 'Ngày không hợp lệ.');
  if (from > to) [from, to] = [to, from];
  return { from, to };
}

export function isDate(s: string): boolean {
  return DATE_RE.test(s) && !Number.isNaN(Date.parse(s));
}

/** Bây giờ theo múi giờ DB_TIMEZONE (mặc định +07:00), dạng "YYYY-MM-DD HH:MM:SS". */
export function nowLocal(): string {
  const tz = process.env.DB_TIMEZONE || '+07:00';
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(tz);
  const offsetMin = m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 420;
  return new Date(Date.now() + offsetMin * 60_000).toISOString().slice(0, 19).replace('T', ' ');
}

/** Ngày hôm nay theo múi giờ DB_TIMEZONE. */
export const todayLocal = () => nowLocal().slice(0, 10);

const envMoney = (k: string, d: number) => {
  const n = Math.floor(Number(process.env[k]));
  return Number.isFinite(n) && n > 0 ? n : d;
};
const vnd = (n: number) => `${n.toLocaleString('vi-VN')}đ`;

/** Giới hạn của nhân viên (chủ quán không bị giới hạn), đổi được bằng biến môi trường. Chặn nhân viên tự ý
 *  cộng tiền / tạo điểm thưởng cho người quen: trước đây hạn mức chỉ tính MỖI LẦN nên bấm nhiều lần là vượt. */
export const STAFF_LIMITS = {
  /** Cộng tay vào tài khoản khách: mỗi lần và tổng trong 24 giờ (mỗi nhân viên). */
  creditPerCall: () => envMoney('STAFF_CREDIT_MAX', 5_000_000),
  creditPerDay: () => envMoney('STAFF_CREDIT_DAY_MAX', 5_000_000),
  /** Tổng tiền 1 đơn và tiền "custom" 1 đơn do nhân viên tạo/sửa (đơn được tích điểm theo tổng tiền). */
  orderTotal: () => envMoney('STAFF_ORDER_MAX', 5_000_000),
  custom: () => envMoney('STAFF_CUSTOM_MAX', 2_000_000),
  /** Bỏ đánh dấu "đã trả tiền": nhân viên chỉ được trong số phút này sau khi đánh dấu (sửa bấm nhầm). */
  undoPaidMinutes: () => envMoney('STAFF_UNDO_PAID_MINUTES', 10),
};

/** Nhân viên cộng tay tiền cho khách: giới hạn mỗi lần + cộng dồn 24 giờ (đếm nguyên tử trong DB thật). */
export async function assertCreditLimit(user: CurrentUser, amount: number): Promise<void> {
  if (user.role === 'owner') return;
  const perCall = STAFF_LIMITS.creditPerCall();
  if (amount > perCall) throw new ApiError(403, `Nhân viên chỉ được cộng tối đa ${vnd(perCall)} mỗi lần. Hãy nhờ chủ quán.`);
  const perDay = STAFF_LIMITS.creditPerDay();
  if (!(await consumeAmount({ key: `credit:day:${user.uid}`, limit: perDay, windowMs: 24 * 3600_000 }, amount))) {
    throw new ApiError(403, `Nhân viên chỉ được cộng tổng cộng ${vnd(perDay)} trong 24 giờ. Hãy nhờ chủ quán.`);
  }
}

/** Đơn do nhân viên tạo/sửa: giới hạn tiền custom và tổng tiền (đơn lớn hơn nhờ chủ quán). */
export function assertStaffOrder(role: Role, o: { custom: number; total: number }): void {
  if (role === 'owner') return;
  const custom = STAFF_LIMITS.custom(), total = STAFF_LIMITS.orderTotal();
  if (o.custom > custom) throw new ApiError(403, `Nhân viên chỉ nhập tiền custom tối đa ${vnd(custom)} mỗi đơn. Hãy nhờ chủ quán.`);
  if (o.total > total) throw new ApiError(403, `Đơn trên ${vnd(total)} cần chủ quán tạo hoặc sửa.`);
}

/** Giá không bắt buộc: bỏ trống = null. */
export const optInt = (v: unknown, label: string): number | null =>
  (v === undefined || v === null || v === '' ? null : int(v, label, { min: 1 }));
