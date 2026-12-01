import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXACT_LIMIT, googleMapsLink, parseLatLng, solveRoute, tourLength } from './route-opt';

/** Duyệt mọi hoán vị để có đáp án chuẩn. */
function brute(m: number[][], roundTrip: boolean): number {
  const ids = m.map((_, i) => i).slice(1);
  let best = Infinity;
  const go = (left: number[], acc: number[]) => {
    if (!left.length) { best = Math.min(best, tourLength(m, acc, roundTrip)); return; }
    left.forEach((x, i) => go([...left.slice(0, i), ...left.slice(i + 1)], [...acc, x]));
  };
  go(ids, []);
  return best;
}

function rng(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}
function randomMatrix(n: number, seed: number, asym = true): number[][] {
  const r = rng(seed);
  const pts = Array.from({ length: n }, () => [r() * 10_000, r() * 10_000]);
  return pts.map((a, i) => pts.map((b, j) => (i === j ? 0
    : Math.hypot(a[0] - b[0], a[1] - b[1]) * (asym && i > j ? 1 + r() * 0.3 : 1))));
}

test('ít điểm: thứ tự hiển nhiên trên một đường thẳng', () => {
  // Quán ở 0, khách ở 3 km, 1 km, 2 km → đi 1, 2, 3 km
  const x = [0, 3000, 1000, 2000];
  const m = x.map((a) => x.map((b) => Math.abs(a - b)));
  assert.deepEqual(solveRoute(m, false).order, [2, 3, 1]);
  assert.equal(solveRoute(m, false).distance, 3000);
  assert.equal(solveRoute(m, true).distance, 6000);
});

test('không có điểm giao / 1 điểm giao', () => {
  assert.deepEqual(solveRoute([[0]], true), { order: [], distance: 0, exact: true });
  assert.deepEqual(solveRoute([[0, 5], [7, 0]], true).distance, 12);
});

test('Held-Karp khớp duyệt toàn bộ (bất đối xứng, có/không quay về)', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const m = randomMatrix(2 + (seed % 7), seed);
    for (const rt of [true, false]) {
      const r = solveRoute(m, rt);
      assert.equal(r.exact, true);
      assert.equal(new Set(r.order).size, m.length - 1);
      assert.ok(Math.abs(r.distance - brute(m, rt)) < 1e-6, `seed ${seed} rt ${rt}`);
    }
  }
});

test('nhiều điểm: heuristic ghé đủ mọi điểm và không tệ hơn đi theo thứ tự nhập', () => {
  const n = EXACT_LIMIT + 8;
  const m = randomMatrix(n, 42);
  const r = solveRoute(m, true);
  assert.equal(r.exact, false);
  assert.deepEqual([...r.order].sort((a, b) => a - b), Array.from({ length: n - 1 }, (_, i) => i + 1));
  const naive = tourLength(m, Array.from({ length: n - 1 }, (_, i) => i + 1), true);
  assert.ok(r.distance < naive);
});

test('đọc toạ độ và link Google Maps', () => {
  assert.deepEqual(parseLatLng('16.0544, 108.2022'), { lat: 16.0544, lng: 108.2022 });
  assert.deepEqual(parseLatLng('https://www.google.com/maps/place/X/@16.0611,108.2277,17z/data'), { lat: 16.0611, lng: 108.2277 });
  assert.deepEqual(parseLatLng('https://maps.google.com/?q=16.07,108.21'), { lat: 16.07, lng: 108.21 });
  assert.equal(parseLatLng('12 Lê Duẩn, Hải Châu'), null);
  assert.equal(parseLatLng('99.5, 108.2'), null);
});

test('link chỉ đường giữ đúng thứ tự', () => {
  const url = googleMapsLink([{ lat: 16, lng: 108 }, { lat: 16.1, lng: 108.1 }, { lat: 16.2, lng: 108.2 }]);
  const q = new URL(url).searchParams;
  assert.equal(q.get('origin'), '16.000000,108.000000');
  assert.equal(q.get('waypoints'), '16.100000,108.100000');
  assert.equal(q.get('destination'), '16.200000,108.200000');
});
