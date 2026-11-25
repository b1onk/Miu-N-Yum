import { dateRange, withAuth } from '@/lib/api';
import { revenueWorkbook } from '@/lib/reports';

// GET /api/reports/revenue/export?from=&to= → tải file Excel
export const GET = withAuth(async (req, { audit }) => {
  const { from, to } = dateRange(new URL(req.url));
  audit({ from, to });
  const buf = await revenueWorkbook(from, to);
  return new Response(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="bao-cao-doanh-thu_${from}_${to}.xlsx"`,
      'Cache-Control': 'no-store',
    },
  });
}, { owner: true });
