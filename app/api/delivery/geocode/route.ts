import { NextResponse } from 'next/server';
import { ApiError, readJson, str, withAuth } from '@/lib/api';
import { geocode, pinAddress, rememberAddress, resolvePin, assertGuestMapQuota } from '@/lib/geo';

// Đổi 1 địa chỉ khách → toạ độ. Trình duyệt gọi lần lượt từng địa chỉ (Nominatim giới hạn 1 lần/giây,
// gộp cả loạt vào 1 request dễ quá thời gian chờ của Netlify).
// pin: toạ độ hoặc link Google Maps người dùng dán cho địa chỉ này → lưu lại, lần sau tự dùng.
export const POST = withAuth(async (req, { user }) => {
  await assertGuestMapQuota(user, req, 'search');
  const body = await readJson(req);
  const address = str(body.address, 'Địa chỉ', { required: true, max: 255 });
  // Chọn từ gợi ý địa chỉ: đã có toạ độ, chỉ cần nhớ lại
  if (typeof body.lat === 'number' && typeof body.lng === 'number') {
    await rememberAddress(address, { lat: body.lat, lng: body.lng });
    return NextResponse.json({ ok: true });
  }
  const pinText = str(body.pin, 'Toạ độ', { max: 2000 });
  if (pinText) {
    const p = await resolvePin(pinText);
    if (!p) throw new ApiError(400, 'Không đọc được toạ độ. Dán link Google Maps (có @16.0…,108.2…) hoặc “16.05, 108.21”.');
    await pinAddress(address, p);
    return NextResponse.json({ geo: { ...p, label: 'Ghim tay', approx: false } });
  }
  try {
    return NextResponse.json({ geo: await geocode(address) });
  } catch (e) {
    // Chi tiết lỗi của dịch vụ ngoài chỉ ghi log máy chủ, không trả cho trình duyệt (I-08)
    console.error('geocode', e);
    throw new ApiError(502, 'Không gọi được dịch vụ bản đồ. Thử lại sau ít phút.');
  }
}, { audit: false });
