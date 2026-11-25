import { NextResponse } from 'next/server';
import { MAX_ID, withAuth } from '@/lib/api';
import { query, type RowDataPacket } from '@/lib/db';

// GET /api/audit?before=<id> — nhật ký thao tác, mới nhất trước, 50 dòng mỗi lần. Chỉ chủ quán xem được.
export const GET = withAuth(async (req) => {
  const raw = Number(new URL(req.url).searchParams.get('before'));
  const before = Number.isInteger(raw) && raw > 0 && raw <= MAX_ID ? raw : null;
  const rows = await query<RowDataPacket>(
    `SELECT id, username, action, detail, ip, created_at FROM audit_log ${before ? 'WHERE id < ?' : ''} ORDER BY id DESC LIMIT 50`,
    before ? [before] : []);
  return NextResponse.json(rows);
}, { owner: true });
