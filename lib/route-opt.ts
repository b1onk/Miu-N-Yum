// Sắp xếp thứ tự giao hàng ngắn nhất (bài toán người giao hàng — TSP). Thuần tính toán, dùng được cả server lẫn test.
// Ma trận khoảng cách có thể bất đối xứng (đường một chiều): m[i][j] = quãng đường từ điểm i tới điểm j (mét).
// Điểm 0 luôn là quán.

export interface LatLng { lat: number; lng: number }

/** Số điểm giao tối đa giải chính xác (Held-Karp O(2^n · n²)). Nhiều hơn thì dùng heuristic. */
export const EXACT_LIMIT = 12;

/**
 * Trả về thứ tự ghé các điểm 1..n-1 (không gồm quán).
 * roundTrip = true: tính cả quãng quay về quán; false: giao xong điểm cuối là kết thúc.
 */
export function solveRoute(m: number[][], roundTrip: boolean): { order: number[]; distance: number; exact: boolean } {
  const n = m.length;
  if (n <= 1) return { order: [], distance: 0, exact: true };
  if (n - 1 <= EXACT_LIMIT) {
    const order = heldKarp(m, roundTrip);
    return { order, distance: tourLength(m, order, roundTrip), exact: true };
  }
  const order = improve(m, nearestNeighbor(m), roundTrip);
  return { order, distance: tourLength(m, order, roundTrip), exact: false };
}

export function tourLength(m: number[][], order: number[], roundTrip: boolean): number {
  let d = 0;
  let prev = 0;
  for (const i of order) { d += m[prev][i]; prev = i; }
  return roundTrip && order.length ? d + m[prev][0] : d;
}

/** Quy hoạch động trên tập con: dp[mask][j] = quãng ngắn nhất từ quán đi qua đúng các điểm trong mask, dừng ở j. */
function heldKarp(m: number[][], roundTrip: boolean): number[] {
  const k = m.length - 1; // số điểm giao, điểm giao thứ j (0-based) là đỉnh j+1
  const full = (1 << k) - 1;
  const dp = new Float64Array((1 << k) * k).fill(Infinity);
  const parent = new Int8Array((1 << k) * k).fill(-1);
  for (let j = 0; j < k; j++) dp[(1 << j) * k + j] = m[0][j + 1];
  for (let mask = 1; mask <= full; mask++) {
    for (let j = 0; j < k; j++) {
      const cur = dp[mask * k + j];
      if (!(mask & (1 << j)) || cur === Infinity) continue;
      for (let t = 0; t < k; t++) {
        if (mask & (1 << t)) continue;
        const nm = mask | (1 << t);
        const v = cur + m[j + 1][t + 1];
        if (v < dp[nm * k + t]) { dp[nm * k + t] = v; parent[nm * k + t] = j; }
      }
    }
  }
  let best = Infinity;
  let last = 0;
  for (let j = 0; j < k; j++) {
    const v = dp[full * k + j] + (roundTrip ? m[j + 1][0] : 0);
    if (v < best) { best = v; last = j; }
  }
  const order: number[] = [];
  let mask = full;
  for (let j = last; j >= 0;) {
    order.push(j + 1);
    const p = parent[mask * k + j];
    mask &= ~(1 << j);
    j = p;
  }
  return order.reverse();
}

function nearestNeighbor(m: number[][]): number[] {
  const left = new Set(m.map((_, i) => i).slice(1));
  const order: number[] = [];
  let cur = 0;
  while (left.size) {
    let best = -1;
    for (const i of left) if (best < 0 || m[cur][i] < m[cur][best]) best = i;
    order.push(best);
    left.delete(best);
    cur = best;
  }
  return order;
}

/** Cải thiện cục bộ: đảo đoạn (2-opt) và dời 1–3 điểm sang chỗ khác (or-opt), lặp tới khi không ngắn hơn được. */
function improve(m: number[][], start: number[], roundTrip: boolean): number[] {
  let best = start.slice();
  let bestLen = tourLength(m, best, roundTrip);
  const n = best.length;
  for (let changed = true, guard = 0; changed && guard < 200; guard++) {
    changed = false;
    for (let i = 0; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        const cand = [...best.slice(0, i), ...best.slice(i, j + 1).reverse(), ...best.slice(j + 1)];
        const len = tourLength(m, cand, roundTrip);
        if (len < bestLen - 1e-9) { best = cand; bestLen = len; changed = true; }
      }
    }
    for (let seg = 1; seg <= 3; seg++) {
      for (let i = 0; i + seg <= n; i++) {
        const piece = best.slice(i, i + seg);
        const rest = [...best.slice(0, i), ...best.slice(i + seg)];
        for (let p = 0; p <= rest.length; p++) {
          if (p === i) continue;
          const cand = [...rest.slice(0, p), ...piece, ...rest.slice(p)];
          const len = tourLength(m, cand, roundTrip);
          if (len < bestLen - 1e-9) { best = cand; bestLen = len; changed = true; }
        }
      }
    }
  }
  return best;
}

/** Khoảng cách đường chim bay (mét) — dùng khi không gọi được dịch vụ chỉ đường. */
export function haversine(a: LatLng, b: LatLng): number {
  const R = 6_371_000;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Đọc toạ độ người dùng dán vào thay cho địa chỉ: "16.06, 108.22" hoặc link Google Maps (…/@16.06,108.22,17z, ?q=16.06,108.22).
 * Trả null nếu không phải toạ độ.
 */
export function parseLatLng(text: string): LatLng | null {
  const s = text.trim();
  const m = /@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/.exec(s)
    ?? /[?&](?:q|query|ll|destination)=(-?\d{1,2}\.\d+)(?:,|%2C)\s*(-?\d{1,3}\.\d+)/i.exec(s)
    ?? /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/.exec(s)
    ?? /^(-?\d{1,2}\.\d+)\s*[,;\s]\s*(-?\d{1,3}\.\d+)$/.exec(s);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

/** Chỉ đường từ vị trí hiện tại của điện thoại tới 1 điểm. */
export const directionsTo = (p: LatLng) =>
  `https://www.google.com/maps/dir/?api=1&destination=${p.lat.toFixed(6)},${p.lng.toFixed(6)}&travelmode=driving`;

/** Link mở Google Maps chỉ đường theo đúng thứ tự (app Maps trên điện thoại nhận tối đa ~9 điểm dừng). */
export function googleMapsLink(points: LatLng[]): string {
  const f = (p: LatLng) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
  if (points.length < 2) return '';
  const origin = points[0];
  const dest = points[points.length - 1];
  const mid = points.slice(1, -1);
  const q = new URLSearchParams({ api: '1', origin: f(origin), destination: f(dest), travelmode: 'driving' });
  if (mid.length) q.set('waypoints', mid.map(f).join('|'));
  return 'https://www.google.com/maps/dir/?' + q.toString();
}

// Chỉ tên miền Google thật: google.com, google.com.vn, google.de, google.co.uk… (không khớp google.evil.com — I-07)
export const GOOGLE_HOST = /^(?:[a-z0-9-]+\.)*google\.(?:com|[a-z]{2}|com\.[a-z]{2}|co\.[a-z]{2})$|^(?:[a-z0-9-]+\.)*goo\.gl$|^g\.co$/;
