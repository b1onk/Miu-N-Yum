import 'server-only';
// Bản đồ miễn phí, không cần key: OpenStreetMap Nominatim (đổi địa chỉ → toạ độ) và OSRM (quãng đường thật theo đường xe chạy).
// Đổi máy chủ bằng biến môi trường GEOCODE_URL / OSRM_URL nếu tự host hoặc dùng nhà cung cấp khác cùng chuẩn.
// Lưu ý: địa chỉ khách (không có tên/SĐT) được gửi tới các dịch vụ này. Kết quả được cache trong bảng geocode_cache.
import { execute, query, type RowDataPacket } from './db';
import { GOOGLE_HOST, haversine, parseLatLng, type LatLng } from './route-opt';
import { ApiError, rateIp, type CurrentUser } from './api';
import { consume, waitText } from './ratelimit';

const GEOCODE_URL = process.env.GEOCODE_URL || 'https://nominatim.openstreetmap.org/search';
const OSRM_URL = (process.env.OSRM_URL || 'https://router.project-osrm.org').replace(/\/$/, '');
const UA = 'MiuNyum-delivery/1.0';
const TIMEOUT = 8000;

/** Tài khoản trải nghiệm: giới hạn số lần dùng chức năng có gọi dịch vụ bản đồ miễn phí bên ngoài (Nominatim, Photon,
 *  OSRM có giới hạn sử dụng; bị chặn thì cả quán mất tính năng giao hàng). Tài khoản thật không bị giới hạn ở đây.
 *  'suggest' = gợi ý khi gõ (gọi nhiều hơn), 'search' = tìm toạ độ / tính đường. */
export async function assertGuestMapQuota(user: CurrentUser, req: Request, kind: 'search' | 'suggest'): Promise<void> {
  if (!user.guest) return;
  const HOUR = 3600_000;
  const [perSession, perIp, all] = kind === 'suggest' ? [120, 240, 3000] : [30, 60, 600];
  const wait = await consume([
    { key: `geo:${kind}:s:${user.sid}`, limit: perSession, windowMs: HOUR },
    { key: `geo:${kind}:ip:${rateIp(req)}`, limit: perIp, windowMs: HOUR },
    { key: `geo:${kind}:guests`, limit: all, windowMs: HOUR },
  ]);
  if (wait) throw new ApiError(429, `Tài khoản trải nghiệm đã dùng hết lượt tra bản đồ, thử lại sau ${waitText(wait)}.`);
}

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

const PHOTON_URL = process.env.PHOTON_URL || 'https://photon.komoot.io/api/';

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: { name?: string; housenumber?: string; street?: string; district?: string; locality?: string; city?: string; county?: string; state?: string };
}

/** Chữ thường, bỏ dấu (đ → d) để so khớp chữ người dùng gõ không dấu. */
export const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();
const noRoadWord = (s = '') => s.replace(/^(?:đường|phố)\s+/i, '');

/** Tách phần số nhà / kiệt người dùng gõ ở đầu ("52", "K12/3", "kiệt 45") khỏi phần tên đường. */
export function splitHouse(q: string): { house: string; rest: string } {
  const m = /^\s*((?:(?:số|so)\s*)?(?:(?:k|kiệt|kiet|hẻm|hem|h|ngõ|ngo)\.?\s*)?\d+[\w/-]*(?:\s+(?:kiệt|kiet|k|hẻm|hem)\.?\s*\d+[\w/-]*)?)\s*,?\s+(.*)$/i.exec(q);
  return m && /\p{L}/u.test(m[2]) ? { house: m[1].trim(), rest: m[2].trim() } : { house: '', rest: q.trim() };
}

/** Gợi ý địa điểm khi đang gõ (Photon — OpenStreetMap, làm riêng cho tìm-khi-gõ; Nominatim cấm dùng kiểu này). */
export async function suggestPlaces(q: string): Promise<{ text: string; sub: string; lat?: number; lng?: number }[]> {
  const { house, rest } = splitHouse(q);
  if (rest.length < 2) return [];
  const p = new URLSearchParams({
    q: rest, limit: '15', lat: '16.0544', lon: '108.2022',
    bbox: `${DN_BOX.west},${DN_BOX.south},${DN_BOX.east},${DN_BOX.north}`,
  });
  const res = await fetch(`${PHOTON_URL}?${p}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(4000) });
  if (!res.ok) return [];
  const { features = [] } = (await res.json()) as { features?: PhotonFeature[] };
  const words = fold(rest).split(/[\s,]+/).filter((w) => w.length > 0);
  // Mỗi chữ đã gõ phải là đầu của 1 chữ trong tên (gõ dở "nguyen van l" vẫn khớp)
  const matches = (s: string) => {
    const hay = fold(s).split(/[\s,/-]+/);
    return words.every((w) => hay.some((h) => h.startsWith(w)));
  };
  const seen = new Set<string>();
  const list = features.flatMap((f) => {
    const [lng, lat] = f.geometry.coordinates;
    const a = f.properties;
    if (!inDaNang({ lat, lng })) return [];
    const street = noRoadWord(a.street).replace(/\s+(?:đường|phố)\s+/gi, ' ');
    const name = noRoadWord(a.name).replace(/\s+(?:đường|phố)\s+/gi, ' ');
    const isStreet = !!name && (name === street || !a.street) && !a.housenumber;
    const alley = isStreet && /^(?:kiệt|hẻm|ngõ)\s/i.test(name);
    if (house && alley) return []; // đã gõ số nhà / kiệt thì không ghép thêm vào tên kiệt khác
    // Phải khớp đủ chữ đã gõ trong tên hoặc tên đường, nếu không là kết quả "đoán bừa" của Photon
    if (!matches(name) && !matches(street)) return [];
    const area = [...new Set([a.district, a.city ?? a.county ?? a.state].filter(Boolean))] as string[];
    let head: string;
    if (isStreet) head = (house ? `${house} ` : '') + name;
    else head = [name, [a.housenumber, street].filter(Boolean).join(' ')].filter(Boolean).join(', ');
    if (!head) return [];
    const text = [head, ...area].join(', ');
    const k = fold(text);
    if (seen.has(k)) return [];
    seen.add(k);
    // Đã ghép số nhà vào tên đường thì toạ độ (giữa con đường) không đúng nhà → để lúc tính đường tự tìm lại
    const exact = !(isStreet && house);
    return [{ alley, text, sub: (isStreet ? (alley ? 'Kiệt · ' : 'Đường · ') : '') + (area.join(', ') || 'Đà Nẵng'), ...(exact ? { lat, lng } : {}) }];
  });
  // Đường chính trước kiệt (sort ổn định, giữ thứ tự liên quan của Photon)
  return list.sort((x, y) => Number(x.alley) - Number(y.alley)).slice(0, 5).map(({ alley: _, ...s }) => s);
}

/** Ghi nhớ toạ độ của 1 địa chỉ vừa chọn từ gợi ý (để tính đường không phải tìm lại; tự hết hạn như bình thường). */
export async function rememberAddress(address: string, p: LatLng) {
  const key = norm(address).slice(0, 255);
  if (!key || parseLatLng(address) || !inDaNang(p)) return;
  await execute(
    `INSERT INTO geocode_cache (q, lat, lng, label, approx) VALUES (?, ?, ?, 'Chọn từ gợi ý', 0)
     ON DUPLICATE KEY UPDATE lat = IF(pinned, lat, VALUES(lat)), lng = IF(pinned, lng, VALUES(lng)), approx = IF(pinned, approx, 0), used_at = NOW()`,
    [key, p.lat, p.lng]);
}

/** Ghi đè toạ độ cho 1 địa chỉ (khi người dùng ghim tay trên bản đồ / dán link). */
export async function pinAddress(address: string, p: LatLng) {
  const key = norm(address).slice(0, 255);
  if (!key || parseLatLng(address)) return;
  // Cache địa chỉ dùng chung cho cả quán: chỉ nhận toạ độ quanh vùng giao hàng (rộng hơn khung tìm kiếm ~50 km) — I-08
  const m = 0.5;
  if (!(p.lat >= DN_BOX.south - m && p.lat <= DN_BOX.north + m && p.lng >= DN_BOX.west - m && p.lng <= DN_BOX.east + m)) {
    throw new ApiError(400, 'Toạ độ nằm quá xa khu vực giao hàng của quán.');
  }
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
