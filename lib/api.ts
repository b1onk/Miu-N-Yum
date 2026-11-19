import 'server-only';
import { cookies, headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE, bearerToken, verifySession, type SessionPayload } from './session';
import { query, type RowDataPacket } from './db';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function getSession(): Promise<SessionPayload | null> {
  // Web dùng cookie httpOnly, app mobile gửi token qua header Authorization
  const token = bearerToken((await headers()).get('authorization')) ?? (await cookies()).get(SESSION_COOKIE)?.value;
  const session = await verifySession(token);
  if (!session) return null;
  // Đảm bảo tài khoản vẫn còn tồn tại (đã bị xoá thì phiên hết hiệu lực).
  // Nhớ kết quả 60 giây để không phải query thêm 1 lần cho mỗi request.
  const checked = userSeen.get(session.uid);
  if (checked && Date.now() - checked < USER_CHECK_TTL) return session;
  const rows = await query<RowDataPacket>('SELECT id FROM users WHERE id = ?', [session.uid]);
  if (!rows.length) {
    userSeen.delete(session.uid);
    return null;
  }
  userSeen.set(session.uid, Date.now());
  return session;
}

const USER_CHECK_TTL = 60_000;
const userSeen = new Map<number, number>();

type Handler<C> = (req: Request, ctx: C & { user: SessionPayload }) => Promise<Response>;

/** Bọc route handler: bắt buộc đăng nhập + trả lỗi dạng JSON. */
export function withAuth<C extends object>(fn: Handler<C>) {
  return async (req: Request, ctx: C): Promise<Response> => {
    try {
      const user = await getSession();
      if (!user) return NextResponse.json({ error: 'Bạn cần đăng nhập.' }, { status: 401 });
      return await fn(req, { ...ctx, user });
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

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {}
  throw new ApiError(400, 'Dữ liệu gửi lên không hợp lệ.');
}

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

/** Ngày hôm nay theo múi giờ DB_TIMEZONE (mặc định +07:00). */
export function todayLocal(): string {
  const tz = process.env.DB_TIMEZONE || '+07:00';
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(tz);
  const offsetMin = m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 420;
  return new Date(Date.now() + offsetMin * 60_000).toISOString().slice(0, 10);
}
