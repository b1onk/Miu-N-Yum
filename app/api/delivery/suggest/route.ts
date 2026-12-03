import { NextResponse } from 'next/server';
import { query, type RowDataPacket } from '@/lib/db';
import { withAuth } from '@/lib/api';
import { suggestPlaces, assertGuestMapQuota } from '@/lib/geo';

type AddressSuggestion = { text: string; sub: string; source: 'history' | 'map'; lat?: number; lng?: number };

// Gợi ý địa chỉ khi gõ: ?q=chữ đang gõ &phone=SĐT khách (nếu có).
// 1) Địa chỉ đã dùng ở đơn cũ (của chính SĐT này trước, rồi tới mọi đơn khớp chữ đang gõ)
// 2) Địa điểm trên bản đồ Đà Nẵng (Photon / OpenStreetMap), chỉ khi gõ từ 3 ký tự
export const GET = withAuth(async (req, { user }) => {
  await assertGuestMapQuota(user, req, 'suggest');
  const url = new URL(req.url);
  const q = (url.searchParams.get('q') || '').trim().slice(0, 120);
  const phone = (url.searchParams.get('phone') || '').replace(/[^\d+]/g, '').slice(0, 20);
  const out: AddressSuggestion[] = [];
  const seen = new Set<string>();
  const add = (s: AddressSuggestion) => {
    const k = s.text.toLowerCase().replace(/\s+/g, ' ').trim();
    if (k && !seen.has(k) && out.length < 8) { seen.add(k); out.push(s); }
  };

  if (phone.length >= 6) {
    const rows = await query<RowDataPacket>(
      `SELECT address, COUNT(*) AS n FROM orders WHERE phone = ? AND address <> '' ${q ? 'AND address LIKE ?' : ''}
        GROUP BY address ORDER BY MAX(created_at) DESC LIMIT 3`, q ? [phone, `%${q}%`] : [phone]);
    rows.forEach((r) => add({ text: r.address, sub: `Khách này đã giao ${r.n} lần`, source: 'history' }));
  }
  if (q.length >= 2) {
    const rows = await query<RowDataPacket>(
      `SELECT address, COUNT(*) AS n FROM orders WHERE address LIKE ? GROUP BY address ORDER BY MAX(created_at) DESC LIMIT 4`, [`%${q}%`]);
    rows.forEach((r) => add({ text: r.address, sub: `Đã giao ${r.n} lần`, source: 'history' }));
  }
  if (q.length >= 3) {
    const places = await suggestPlaces(q).catch(() => []);
    places.forEach((p) => add({ ...p, source: 'map' }));
  }
  return NextResponse.json({ suggestions: out });
}, { audit: false });
