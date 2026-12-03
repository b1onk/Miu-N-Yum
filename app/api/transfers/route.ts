import { NextResponse } from 'next/server';
import { query, type RowDataPacket } from '@/lib/db';
import { withAuth } from '@/lib/api';

// Danh sách tiền chuyển khoản mới nhất. ?after=<id> chỉ lấy các giao dịch mới hơn id đó (dùng để thăm dò).
export const GET = withAuth(async (req) => {
  const url = new URL(req.url);
  const after = Math.max(0, Math.floor(Number(url.searchParams.get('after')) || 0));
  const limit = Math.min(100, Math.max(1, Math.floor(Number(url.searchParams.get('limit'))) || 20));
  const transfers = await query<RowDataPacket>(
    `SELECT id, gateway, account_number, amount, content, reference_code, transferred_at, order_id
       FROM bank_transfers WHERE id > ? ORDER BY id DESC LIMIT ${limit}`, [after]);
  return NextResponse.json({ transfers });
});
