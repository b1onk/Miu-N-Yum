import 'server-only';
import { query, type RowDataPacket } from './db';

/** Địa chỉ quán = điểm xuất phát khi đi giao (settings k = 'shop'). */
export interface ShopInfo { address: string; lat: number; lng: number }

export async function readShop(): Promise<ShopInfo | null> {
  const [row] = await query<RowDataPacket>("SELECT v FROM settings WHERE k = 'shop'");
  return row ? (JSON.parse(row.v) as ShopInfo) : null;
}
