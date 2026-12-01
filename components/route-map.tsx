'use client';
// Bản đồ tĩnh: ghép ảnh nền OpenStreetMap theo khung chứa mọi điểm, vẽ đường đi + điểm dừng đánh số bằng SVG.
// Không cần thư viện bản đồ; muốn kéo/zoom thì mở Google Maps.
import type { LatLng } from '@/lib/route-opt';

const W = 640;
const H = 400;
const TILE = 256;

const wx = (lng: number, z: number) => ((lng + 180) / 360) * TILE * 2 ** z;
const wy = (lat: number, z: number) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * TILE * 2 ** z;
};

export function RouteMap({ shop, stops, line }: { shop: LatLng; stops: LatLng[]; line: [number, number][] }) {
  const all: LatLng[] = [shop, ...stops, ...line.map(([lat, lng]) => ({ lat, lng }))];
  const lats = all.map((p) => p.lat);
  const lngs = all.map((p) => p.lng);
  const [n, s, e, w] = [Math.max(...lats), Math.min(...lats), Math.max(...lngs), Math.min(...lngs)];
  // Zoom lớn nhất mà khung vẫn vừa (chừa lề cho ghim)
  let z = 17;
  while (z > 10 && (wx(e, z) - wx(w, z) > W - 80 || wy(s, z) - wy(n, z) > H - 80)) z--;
  const cx = (wx(e, z) + wx(w, z)) / 2;
  const cy = (wy(s, z) + wy(n, z)) / 2;
  const x0 = cx - W / 2;
  const y0 = cy - H / 2;
  const px = (p: LatLng) => [wx(p.lng, z) - x0, wy(p.lat, z) - y0] as const;

  const tiles: { x: number; y: number }[] = [];
  for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + W) / TILE); tx++)
    for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y0 + H) / TILE); ty++) tiles.push({ x: tx, y: ty });

  const path = line.map(([lat, lng]) => px({ lat, lng }).map((v) => v.toFixed(1)).join(',')).join(' ');
  const [sx, sy] = px(shop);

  return (
    <div className="route-map" role="img" aria-label={`Bản đồ lộ trình qua ${stops.length} điểm giao`}>
      {tiles.map((t) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={`${t.x}-${t.y}`} alt="" draggable={false} loading="lazy"
          src={`https://tile.openstreetmap.org/${z}/${t.x}/${t.y}.png`}
          style={{ left: `${((t.x * TILE - x0) / W) * 100}%`, top: `${((t.y * TILE - y0) / H) * 100}%`, width: `${(TILE / W) * 100}%`, height: `${(TILE / H) * 100}%` }} />
      ))}
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <polyline points={path} className="route-line-casing" />
        <polyline points={path} className="route-line" />
        <g className="route-pin-shop" transform={`translate(${sx} ${sy})`}>
          <circle r="13" />
          <path d="M-6 1 0 -5 6 1V7H-6z" />
        </g>
        {stops.map((p, i) => {
          const [x, y] = px(p);
          return (
            <g key={i} className="route-pin-stop" transform={`translate(${x} ${y})`}>
              <circle r="12" />
              <text dy="4.5">{i + 1}</text>
            </g>
          );
        })}
      </svg>
      <a className="route-map-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
    </div>
  );
}
