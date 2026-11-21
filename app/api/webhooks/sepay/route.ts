import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { execute } from '@/lib/db';
import { errorResponse } from '@/lib/api';

// SePay gọi vào đây mỗi khi tài khoản ngân hàng có biến động.
// Không dùng phiên đăng nhập: xác thực bằng header "Authorization: Apikey <SEPAY_WEBHOOK_KEY>".
// Tài liệu: https://docs.sepay.vn/tich-hop-webhooks.html

function authorized(req: Request): boolean {
  const key = process.env.SEPAY_WEBHOOK_KEY;
  if (!key || key.length < 16) return false;
  const m = /^Apikey\s+(.+)$/i.exec(req.headers.get('authorization')?.trim() ?? '');
  if (!m) return false;
  const a = Buffer.from(m[1].trim());
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export async function POST(req: Request) {
  if (!authorized(req)) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const id = Number(body?.id);
    const amount = Math.floor(Number(body?.transferAmount));
    if (!body || !Number.isSafeInteger(id) || id <= 0 || !Number.isFinite(amount)) {
      return NextResponse.json({ success: false, error: 'Invalid payload' }, { status: 400 });
    }
    // Chỉ quan tâm tiền vào. Tiền ra vẫn trả success để SePay không gửi lại.
    if (body.transferType !== 'in' || amount <= 0) return NextResponse.json({ success: true });

    const date = text(body.transactionDate, 19);
    const transferredAt = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(date) ? date : null;
    // SePay có thể gửi lại cùng 1 giao dịch (retry) → provider_id UNIQUE + INSERT IGNORE để không trùng
    await execute(
      `INSERT IGNORE INTO bank_transfers
         (provider_id, gateway, account_number, amount, content, reference_code, transferred_at)
       VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, NOW()))`,
      [id, text(body.gateway, 50), text(body.accountNumber, 30), amount,
        text(body.content, 500) || text(body.description, 500), text(body.referenceCode, 100), transferredAt]);
    return NextResponse.json({ success: true }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
