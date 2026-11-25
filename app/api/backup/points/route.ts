import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/api';
import { listRestorePoints } from '@/lib/backup';

// GET /api/backup/points — các bản chụp tự động trước mỗi lần khôi phục
export const GET = withAuth(async () => NextResponse.json(await listRestorePoints()), { owner: true });
