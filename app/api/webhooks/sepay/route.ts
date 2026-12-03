import { createHmac, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import type { ResultSetHeader } from 'mysql2';
import { transaction } from '@/lib/db';
import { matchTransfer } from '@/lib/orders';
import { ApiError, clientIp, errorResponse, readText } from '@/lib/api';

// SePay gọi vào đây mỗi khi tài khoản ngân hàng có biến động. Không dùng phiên đăng nhập.
// Tài liệu: https://docs.sepay.vn/tich-hop-webhooks.html
//
// Xác thực (chọn 1, khai báo giống hệt trên my.sepay.vn):
//  - SEPAY_WEBHOOK_SECRET → HMAC-SHA256 (khuyên dùng): khoá không bao giờ đi kèm request,
//    và có timestamp nên request cũ bị bắt được không gửi lại được.
//  - SEPAY_WEBHOOK_KEY → header "Authorization: Apikey <key>".
// Lớp bảo vệ thêm (tuỳ chọn):
//  - SEPAY_ALLOWED_IPS: chỉ nhận từ IP của SePay (chỉ đáng tin trên Netlify, nơi IP lấy từ header do Netlify đặt).
//  - SEPAY_ACCOUNT_NUMBERS: chỉ ghi nhận tiền vào các số tài khoản này.

const MAX_SKEW_SEC = 300;

const list = (v: string | undefined) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function authorized(req: Request, raw: string): boolean {
  const secret = process.env.SEPAY_WEBHOOK_SECRET;
  if (secret && secret.length >= 16) {
    const sig = /^sha256=([0-9a-f]{64})$/i.exec(req.headers.get('x-sepay-signature')?.trim() ?? '')?.[1];
    const ts = Number(req.headers.get('x-sepay-timestamp'));
    if (!sig || !Number.isInteger(ts) || Math.abs(Date.now() / 1000 - ts) > MAX_SKEW_SEC) return false;
    const expected = createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex');
    return safeEqual(sig.toLowerCase(), expected);
  }
  const key = process.env.SEPAY_WEBHOOK_KEY;
  if (!key || key.length < 16) return false; // chưa cấu hình → từ chối tất cả
  const m = /^Apikey\s+(.+)$/i.exec(req.headers.get('authorization')?.trim() ?? '');
  return !!m && safeEqual(m[1].trim(), key);
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const unauthorized = () => NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });

let warned = false;

export async function POST(req: Request) {
  try {
    const allowedIps = list(process.env.SEPAY_ALLOWED_IPS);
    if (!warned && process.env.NODE_ENV === 'production' && !process.env.SEPAY_WEBHOOK_SECRET && !allowedIps.length) {
      warned = true; // I-04: API key tĩnh lộ ra là giả được giao dịch → nên dùng chữ ký HMAC hoặc giới hạn IP của SePay
      console.warn('SePay webhook: đang xác thực bằng API key tĩnh, chưa đặt SEPAY_WEBHOOK_SECRET hay SEPAY_ALLOWED_IPS.');
    }
    if (allowedIps.length && !allowedIps.includes(clientIp(req))) return unauthorized();

    const raw = await readText(req, 64 * 1024);
    if (!authorized(req, raw)) return unauthorized();

    let body: Record<string, unknown> | null = null;
    try { body = JSON.parse(raw); } catch {}
    const id = Number(body?.id);
    const amount = Math.floor(Number(body?.transferAmount));
    if (!body || typeof body !== 'object' || !Number.isSafeInteger(id) || id <= 0 || !Number.isFinite(amount)) {
      return NextResponse.json({ success: false, error: 'Invalid payload' }, { status: 400 });
    }
    // Chỉ quan tâm tiền vào. Tiền ra vẫn trả success để SePay không gửi lại.
    if (body.transferType !== 'in' || amount <= 0) return NextResponse.json({ success: true });

    const accountNumber = text(body.accountNumber, 30);
    const accounts = list(process.env.SEPAY_ACCOUNT_NUMBERS);
    if (accounts.length && !accounts.includes(accountNumber) && !accounts.includes(text(body.subAccount, 30))) {
      console.warn('SePay webhook: bỏ qua giao dịch tới tài khoản không khai báo', accountNumber);
      return NextResponse.json({ success: true }); // không ghi nhận, nhưng không để SePay gửi lại
    }

    const date = text(body.transactionDate, 19);
    const transferredAt = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(date) ? date : null;
    // SePay có thể gửi lại cùng 1 giao dịch (retry) → provider_id UNIQUE + INSERT IGNORE để không trùng
    const content = text(body.content, 500) || text(body.description, 500);
    await transaction(async (conn) => {
      const [res] = await conn.query<ResultSetHeader>(
        `INSERT IGNORE INTO bank_transfers
           (provider_id, gateway, account_number, amount, content, reference_code, transferred_at)
         VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, NOW()))`,
        [id, text(body.gateway, 50), accountNumber, amount, content, text(body.referenceCode, 100), transferredAt]);
      // Nội dung có mã đơn (MIU123) → tự ghi nhận đơn đã trả
      if (res.affectedRows) await matchTransfer(conn, res.insertId, content, amount);
    });
    return NextResponse.json({ success: true }, { status: 201 });
  } catch (err) {
    if (err instanceof ApiError) return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    return errorResponse(err);
  }
}
