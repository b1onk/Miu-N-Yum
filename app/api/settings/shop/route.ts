import { NextResponse } from 'next/server';
import { execute } from '@/lib/db';
import { ApiError, readJson, str, withAuth } from '@/lib/api';
import { geocode, resolvePin } from '@/lib/geo';
import { readShop, type ShopInfo } from '@/lib/shop';

export const GET = withAuth(async () => NextResponse.json({ shop: await readShop() }));

// Địa chỉ quán = điểm xuất phát khi đi giao. pin: toạ độ / link Google Maps khi địa chỉ chữ tìm không ra hoặc lệch.
export const PUT = withAuth(async (req, { audit }) => {
  const body = await readJson(req);
  const address = str(body.address, 'Địa chỉ quán', { required: true, max: 255 });
  const pinText = str(body.pin, 'Toạ độ', { max: 2000 });
  const pin = await resolvePin(pinText);
  if (pinText && !pin) throw new ApiError(400, 'Không đọc được vị trí từ link. Dán link Google Maps của quán hoặc toạ độ “16.05, 108.21”.');
  const geo = pin ?? (await geocode(address));
  if (!geo) throw new ApiError(422, 'Không tìm thấy địa chỉ quán trên bản đồ. Ghi rõ tên đường, phường; hoặc dán link Google Maps của quán.');
  const shop: ShopInfo = { address, lat: geo.lat, lng: geo.lng };
  audit({ before: await readShop(), after: shop });
  await execute("INSERT INTO settings (k, v) VALUES ('shop', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [JSON.stringify(shop)]);
  return NextResponse.json({ shop });
}, { owner: true });
