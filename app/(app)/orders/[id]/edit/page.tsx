'use client';

import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { Order } from '@/lib/types';
import { OrderForm } from '@/components/order-form';
import { Empty, api } from '@/components/ui';

// Luôn lấy bản mới nhất, không dùng cache, để không sửa đè lên nội dung cũ
export default function EditOrderPage() {
  const { id } = useParams<{ id: string }>();
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api<Order>(`/api/orders/${id}`).then(setOrder, (e: Error) => setError(e.message)); }, [id]);
  if (error) return <div className="error-box">{error}</div>;
  if (!order) return <Empty title="Đang tải…" />;
  if (order.status === 'cancelled') return <Empty title="Đơn đã huỷ" hint="Mở lại đơn trong danh sách trước khi sửa." pose="sit" />;
  return <OrderForm order={order} />;
}
