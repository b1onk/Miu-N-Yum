import { NextResponse } from 'next/server';
import { transaction, type RowDataPacket } from '@/lib/db';
import { withAuth } from '@/lib/api';
import { earnPoints } from '@/lib/orders';

export const POST = withAuth(async () => {
  const count = await transaction(async (conn) => {
    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT id FROM orders WHERE points_added = 0 AND total > ship_fee AND status <> 'cancelled' ORDER BY created_at, id");
    let n = 0;
    for (const r of rows) if (await earnPoints(conn, r.id)) n++;
    return n;
  });
  return NextResponse.json({ count });
});
