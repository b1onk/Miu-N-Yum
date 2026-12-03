import { NextResponse } from 'next/server';
import { ApiError, readJson, withAuth } from '@/lib/api';
import { roadMatrix, routeLine, assertGuestMapQuota } from '@/lib/geo';
import { googleMapsLink, solveRoute, type LatLng } from '@/lib/route-opt';

const MAX_STOPS = 40;

const isPoint = (p: unknown): p is LatLng => {
  const o = p as LatLng;
  return !!o && Number.isFinite(o.lat) && Number.isFinite(o.lng) && Math.abs(o.lat) <= 90 && Math.abs(o.lng) <= 180;
};

// points[0] = quán, còn lại = điểm giao. Trả thứ tự ghé tối ưu (chỉ số trong points), từng chặng và đường vẽ bản đồ.
export const POST = withAuth(async (req, { user }) => {
  await assertGuestMapQuota(user, req, 'search');
  const body = await readJson(req);
  const points = body.points;
  if (!Array.isArray(points) || points.length < 2 || !points.every(isPoint)) throw new ApiError(400, 'Cần quán và ít nhất 1 điểm giao.');
  if (points.length - 1 > MAX_STOPS) throw new ApiError(400, `Tối đa ${MAX_STOPS} điểm giao mỗi lượt.`);
  const roundTrip = body.round_trip !== false;

  const m = await roadMatrix(points);
  const { order, distance, exact } = solveRoute(m.distance, roundTrip);
  const path = [0, ...order, ...(roundTrip ? [0] : [])];
  const legs = path.slice(1).map((to, i) => ({ to, distance: m.distance[path[i]][to], duration: m.duration[path[i]][to] }));
  const visit = path.map((i) => points[i]);
  // So sánh: đi theo đúng thứ tự đã chọn (chưa sắp xếp)
  const naive = points.slice(1).reduce((s, _, i) => s + m.distance[i][i + 1], 0) + (roundTrip ? m.distance[points.length - 1][0] : 0);

  return NextResponse.json({
    order, distance, exact, road: m.road, naive,
    duration: legs.reduce((s, l) => s + l.duration, 0),
    legs,
    line: await routeLine(visit),
    maps: googleMapsLink(visit),
  });
}, { audit: false });
