import { NextResponse } from 'next/server';
import { query, type RowDataPacket } from '@/lib/db';
import { withAuth } from '@/lib/api';
import { readShop } from '@/lib/shop';

// Đơn có địa chỉ để chọn đi giao: đơn đang làm / đang giao (7 ngày gần nhất) và đơn đã hoàn thành hôm nay.
export const GET = withAuth(async () => {
  const orders = await query<RowDataPacket>(
    `SELECT o.id, o.customer_name, o.phone, o.address, o.status, o.total, o.paid_at, o.paid_amount, o.created_at,
            (SELECT GROUP_CONCAT(CONCAT(i.qty, '× ', i.name) ORDER BY i.id SEPARATOR ', ') FROM order_items i WHERE i.order_id = o.id) AS summary
       FROM orders o
      WHERE o.address <> ''
        AND ((o.status IN ('new', 'cooking', 'shipping') AND o.created_at >= CURDATE() - INTERVAL 7 DAY)
             OR (o.status = 'done' AND o.created_at >= CURDATE()))
      ORDER BY FIELD(o.status, 'shipping', 'cooking', 'new', 'done'), o.created_at, o.id
      LIMIT 200`);
  return NextResponse.json({ shop: await readShop(), orders: orders.map((o) => ({ ...o, summary: o.summary ?? '' })) });
});
