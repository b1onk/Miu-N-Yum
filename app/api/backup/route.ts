import { NextResponse } from 'next/server';
import { ApiError, readText, withAuth } from '@/lib/api';
import { exportData, readRestorePoint, restoreData } from '@/lib/backup';

// Netlify Functions nhận body tối đa ~6 MB
const MAX_BACKUP_BYTES = 5 * 1024 * 1024;

// GET: xuất toàn bộ dữ liệu thành JSON. ?point=<id>: tải bản chụp tự động trước lần khôi phục đó.
export const GET = withAuth(async (req, { audit }) => {
  const raw = new URL(req.url).searchParams.get('point');
  const point = raw === null ? null : Number(raw);
  if (point !== null && (!Number.isInteger(point) || point <= 0)) throw new ApiError(400, 'Bản chụp không hợp lệ.');
  const text = point === null ? JSON.stringify(await exportData(), null, 2) : await readRestorePoint(point);
  audit(point === null ? { export: true } : { point });
  return new Response(text, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="sao-luu-miunyum${point === null ? '' : '-truoc-khoi-phuc-' + point}.json"`,
      'Cache-Control': 'no-store',
    },
  });
}, { owner: true });

// POST: nhập file sao lưu (cả file của app cũ). Tự chụp lại dữ liệu hiện tại trước khi ghi đè.
export const POST = withAuth(async (req, { user, audit }) => {
  const text = await readText(req, MAX_BACKUP_BYTES);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ApiError(400, 'File không hợp lệ.');
  }
  const result = await restoreData(parsed, user);
  audit(result);
  return NextResponse.json(result);
}, { owner: true });
