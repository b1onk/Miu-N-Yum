// Phí ship tự động theo quãng đường xe chạy từ quán tới khách. Sửa bảng giá ở đây.
// upTo: dưới số km này thì áp giá đó; dòng cuối (upTo = Infinity) cho mọi quãng xa hơn.
export const SHIP_TIERS: { upTo: number; fee: number }[] = [
  { upTo: 3, fee: 0 },       // dưới 3 km: miễn phí
  { upTo: 5, fee: 10_000 },  // 3 – dưới 5 km
  { upTo: 7, fee: 15_000 },  // 5 – dưới 7 km
  { upTo: Infinity, fee: 25_000 }, // từ 7 km trở lên
];

/** Phí ship cho quãng đường (mét). */
export function shipFee(meters: number): number {
  const km = meters / 1000;
  return (SHIP_TIERS.find((t) => km < t.upTo) ?? SHIP_TIERS[SHIP_TIERS.length - 1]).fee;
}

/** Mô tả bảng giá, vd. "Dưới 3 km: miễn phí · 3–5 km: 10.000đ · …" */
export function shipTiersText(): string {
  const f = (n: number) => (n ? `${n.toLocaleString('vi-VN')}đ` : 'miễn phí');
  return SHIP_TIERS.map((t, i) => {
    const from = i ? SHIP_TIERS[i - 1].upTo : 0;
    const range = !from ? `Dưới ${t.upTo} km` : t.upTo === Infinity ? `Từ ${from} km` : `${from}–${t.upTo} km`;
    return `${range}: ${f(t.fee)}`;
  }).join(' · ');
}
