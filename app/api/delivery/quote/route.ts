import { NextResponse } from 'next/server';
import { ApiError, readJson, str, withAuth } from '@/lib/api';
import { geocode, rememberAddress, roadMatrix, assertGuestMapQuota } from '@/lib/geo';
import { readShop } from '@/lib/shop';
import { shipFee } from '@/lib/ship-fee';

// Báo phí ship cho 1 địa chỉ: quãng đường xe chạy từ quán tới khách → bảng giá trong lib/ship-fee.ts.
// lat/lng: toạ độ khi người dùng chọn từ gợi ý địa chỉ (khỏi phải tìm lại).
export const POST = withAuth(async (req, { user }) => {
  await assertGuestMapQuota(user, req, 'search');
  const body = await readJson(req);
  const address = str(body.address, 'Địa chỉ', { required: true, max: 300 });
  const shop = await readShop();
  if (!shop) throw new ApiError(409, 'Chưa có địa chỉ quán (nhập ở trang Giao hàng) nên chưa tính được phí ship.');

  const picked = typeof body.lat === 'number' && typeof body.lng === 'number' ? { lat: body.lat, lng: body.lng } : null;
  if (picked) await rememberAddress(address, picked).catch(() => {});
  let geo;
  try {
    geo = picked ? { ...picked, approx: false } : await geocode(address);
  } catch (e) {
    console.error('geocode', e); // chi tiết lỗi dịch vụ ngoài chỉ ghi log, không trả cho trình duyệt (I-08)
    throw new ApiError(502, 'Không gọi được dịch vụ bản đồ. Thử lại sau ít phút.');
  }
  if (!geo) return NextResponse.json({ found: false });

  const m = await roadMatrix([shop, { lat: geo.lat, lng: geo.lng }]);
  const distance = Math.round(m.distance[0][1]);
  return NextResponse.json({ found: true, distance, fee: shipFee(distance), approx: geo.approx, road: m.road });
}, { audit: false });
