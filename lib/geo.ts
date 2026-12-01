import 'server-only';
// Bản đồ miễn phí, không cần key: OpenStreetMap Nominatim (đổi địa chỉ → toạ độ) và OSRM (quãng đường thật theo đường xe chạy).
// Đổi máy chủ bằng biến môi trường GEOCODE_URL / OSRM_URL nếu tự host hoặc dùng nhà cung cấp khác cùng chuẩn.
// Lưu ý: địa chỉ khách (không có tên/SĐT) được gửi tới các dịch vụ này. Kết quả được cache trong bảng geocode_cache.
import { execute, query, type RowDataPacket } from './db';
import { haversine, parseLatLng, type LatLng } from './route-opt';

const GEOCODE_URL = process.env.GEOCODE_URL || 'https://nominatim.openstreetmap.org/search';
const OSRM_URL = (process.env.OSRM_URL || 'https://router.project-osrm.org').replace(/\/$/, '');
const UA = 'MiuNyum-delivery/1.0';
const TIMEOUT = 8000;

/** Khung Đà Nẵng (gồm cả phần Quảng Nam cũ gần biển: Hội An, Điện Bàn) — ưu tiên kết quả trong khung này. */
const DN_BOX = { west: 107.8, south: 15.75, east: 108.5, north: 16.25 };
const inDaNang = (p: LatLng) => p.lat >= DN_BOX.south && p.lat <= DN_BOX.north && p.lng >= DN_BOX.west && p.lng <= DN_BOX.east;

export interface Geo extends LatLng { label: string; approx: boolean }

const norm = (s: string) => s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

// Nominatim chỉ cho 1 request/giây
let lastCall = 0;
async function politeFetch(url: string): Promise<Response> {
  const wait = lastCall + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall = Date.now();
  return fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'vi' }, signal: AbortSignal.timeout(TIMEOUT) });
}

async function nominatim(q: string, bounded: boolean): Promise<Geo | null> {
  const p = new URLSearchParams({
    q, format: 'jsonv2', limit: '1', countrycodes: 'vn',
    viewbox: `${DN_BOX.west},${DN_BOX.north},${DN_BOX.east},${DN_BOX.south}`, bounded: bounded ? '1' : '0',
  });
  const res = await politeFetch(`${GEOCODE_URL}?${p}`);
  if (!res.ok) throw new Error(`Dịch vụ bản đồ lỗi ${res.status}`);
  const [hit] = (await res.json()) as { lat: string; lon: string; display_name: string }[];
  if (!hit) return null;
  const g = { lat: Number(hit.lat), lng: Number(hit.lon) };
  return inDaNang(g) ? { ...g, label: hit.display_name, approx: false } : null;
}

/** Bỏ dần phần chi tiết (số nhà, kiệt/hẻm) để vẫn tìm được ít nhất là con đường. */
function variants(address: string): { q: string; approx: boolean }[] {
  const a = address.replace(/\b(?:sđt|sdt|đt)\b.*$/i, '').trim();
  const withCity = /đà nẵng|da nang/i.test(a) ? a : `${a}, Đà Nẵng`;
  const noKiet = withCity.replace(/^\s*(?:k|kiệt|hẻm|h|ngõ)\.?\s*\d+[\w/]*\s*/i, '').replace(/\b(?:kiệt|hẻm|ngõ|k)\.?\s*\d+[\w/]*\s*/gi, '');
  const noNumber = noKiet.replace(/^\s*(?:số\s*)?\d+[\w/-]*\s*/i, '');
  const out = [{ q: withCity, approx: false }, { q: noKiet, approx: true }, { q: noNumber, approx: true }];
  return out.filter((v, i) => v.q.length > 3 && out.findIndex((x) => x.q === v.q) === i);
}

/** Địa chỉ → toạ độ. Nhận cả toạ độ / link Google Maps dán trực tiếp. */
export async function geocode(address: string): Promise<Geo | null> {
  const direct = parseLatLng(address);
  if (direct) return { ...direct, label: 'Toạ độ nhập tay', approx: false };
  const key = norm(address).slice(0, 255);
  if (!key) return null;
  if (Math.random() < CLEAN_RATE) await cleanCache().catch(() => {});
  const [cached] = await query<RowDataPacket>(
    `SELECT lat, lng, label, approx, used_at < NOW() - INTERVAL ${TOUCH_DAYS} DAY AS stale FROM geocode_cache WHERE q = ?`, [key]);
  if (cached) {
    // Đánh dấu còn dùng (chỉ ghi khi đã lâu chưa đánh dấu, đỡ ghi DB mỗi lần đọc)
    if (cached.stale) await execute('UPDATE geocode_cache SET used_at = NOW() WHERE q = ?', [key]).catch(() => {});
    return cached.lat == null ? null : { lat: cached.lat, lng: cached.lng, label: cached.label, approx: !!cached.approx };
  }
  let found: Geo | null = null;
  for (const v of variants(address)) {
    found = await nominatim(v.q, true);
    if (found) { found.approx = v.approx; break; }
  }
  await execute(
    `INSERT INTO geocode_cache (q, lat, lng, label, approx) VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE lat = VALUES(lat), lng = VALUES(lng), label = VALUES(label), approx = VALUES(approx), used_at = NOW()`,
    [key, found?.lat ?? null, found?.lng ?? null, (found?.label ?? '').slice(0, 300), found?.approx ? 1 : 0]);
  return found;
}

/* Tự dọn cache: xoá địa chỉ tìm tự động lâu không dùng (tìm lại chỉ mất ~1 giây).
 * Địa chỉ ghim tay (pinned = 1) giữ mãi. Địa chỉ "không tìm thấy" hết hạn sớm để thử lại khi bản đồ được cập nhật. */
const KEEP_DAYS = 180;
const MISS_DAYS = 14;
const TOUCH_DAYS = 7;
const CLEAN_RATE = 0.02;

export async function cleanCache(): Promise<number> {
  const r = await execute(
    `DELETE FROM geocode_cache WHERE pinned = 0
       AND (used_at < NOW() - INTERVAL ${KEEP_DAYS} DAY OR (lat IS NULL AND used_at < NOW() - INTERVAL ${MISS_DAYS} DAY))`);
  return r.affectedRows;
}

const SHORT_HOSTS = new Set(['maps.app.goo.gl', 'goo.gl', 'g.co']);
const GOOGLE_HOST = /(^|\.)google\.[a-z.]+$|(^|\.)goo\.gl$|^g\.co$/;

/** Toạ độ từ chữ người dùng dán: "16.05, 108.21", link Google Maps đầy đủ, hoặc link rút gọn maps.app.goo.gl
 *  (mở link để lấy địa chỉ thật; chỉ đi theo chuyển hướng trong tên miền Google). */
export async function resolvePin(text: string): Promise<LatLng | null> {
  const direct = parseLatLng(text);
  if (direct || !text.trim()) return direct;
  let url: URL;
  try { url = new URL(text.trim().split(/\s+/).find((w) => /^https?:\/\//i.test(w)) ?? ''); } catch { return null; }
  if (url.protocol !== 'https:' || !SHORT_HOSTS.has(url.hostname)) return null;
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(url, { redirect: 'manual', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(TIMEOUT) }).catch(() => null);
    const loc = res?.headers.get('location');
    if (!loc) return null;
    const next = new URL(loc, url);
    const p = parseLatLng(decodeURIComponent(next.href));
    if (p) return p;
    if (next.protocol !== 'https:' || !GOOGLE_HOST.test(next.hostname)) return null;
    url = next;
  }
  return null;
}

/** Ghi đè toạ độ cho 1 địa chỉ (khi người dùng ghim tay trên bản đồ / dán link). */
export async function pinAddress(address: string, p: LatLng) {
  const key = norm(address).slice(0, 255);
  if (!key || parseLatLng(address)) return;
  await execute(
    `INSERT INTO geocode_cache (q, lat, lng, label, approx, pinned) VALUES (?, ?, ?, 'Ghim tay', 0, 1)
     ON DUPLICATE KEY UPDATE lat = VALUES(lat), lng = VALUES(lng), label = VALUES(label), approx = 0, pinned = 1, used_at = NOW()`,
    [key, p.lat, p.lng]);
}

export interface Matrix { distance: number[][]; duration: number[][]; road: boolean }

/** Ma trận quãng đường (m) và thời gian (giây) giữa mọi cặp điểm theo đường xe máy/ô tô. Lỗi mạng → đường chim bay × 1.35. */
export async function roadMatrix(points: LatLng[]): Promise<Matrix> {
  try {
    const coords = points.map((p) => `${p.lng},${p.lat}`).join(';');
    const res = await fetch(`${OSRM_URL}/table/v1/driving/${coords}?annotations=distance,duration`,
      { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(TIMEOUT) });
    const data = (await res.json()) as { code: string; distances?: (number | null)[][]; durations?: (number | null)[][] };
    if (data.code !== 'Ok' || !data.distances || !data.durations) throw new Error(data.code);
    const fill = (m: (number | null)[][], f: (i: number, j: number) => number) => m.map((r, i) => r.map((v, j) => v ?? f(i, j)));
    return {
      distance: fill(data.distances, (i, j) => haversine(points[i], points[j]) * 1.35),
      duration: fill(data.durations, (i, j) => (haversine(points[i], points[j]) * 1.35) / 7),
      road: true,
    };
  } catch (e) {
    console.warn('OSRM không dùng được, tính theo đường chim bay:', (e as Error).message);
    const distance = points.map((a) => points.map((b) => haversine(a, b) * 1.35));
    return { distance, duration: distance.map((r) => r.map((d) => d / 7)), road: false }; // ~25 km/h trong phố
  }
}

/** Đường vẽ trên bản đồ theo thứ tự đã chọn ([lat, lng][]). */
export async function routeLine(points: LatLng[]): Promise<[number, number][]> {
  try {
    const coords = points.map((p) => `${p.lng},${p.lat}`).join(';');
    const res = await fetch(`${OSRM_URL}/route/v1/driving/${coords}?overview=simplified&geometries=geojson`,
      { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(TIMEOUT) });
    const data = (await res.json()) as { code: string; routes?: { geometry: { coordinates: [number, number][] } }[] };
    if (data.code === 'Ok' && data.routes?.[0]) return data.routes[0].geometry.coordinates.map(([lng, lat]) => [lat, lng]);
  } catch {}
  return points.map((p) => [p.lat, p.lng]);
}
