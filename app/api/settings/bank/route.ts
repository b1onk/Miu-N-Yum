import { NextResponse } from 'next/server';
import { execute, query, type RowDataPacket } from '@/lib/db';
import { ApiError, readJson, str, withAuth } from '@/lib/api';
import { BANKS, type BankInfo } from '@/lib/vietqr';

const read = async (): Promise<BankInfo | null> => {
  const [row] = await query<RowDataPacket>("SELECT v FROM settings WHERE k = 'bank'");
  return row ? (JSON.parse(row.v) as BankInfo) : null;
};

export const GET = withAuth(async () => NextResponse.json({ bank: await read() }));

// Tài khoản nhận tiền: chỉ chủ quán đổi được
export const PUT = withAuth(async (req, { audit }) => {
  const body = await readJson(req);
  const bin = str(body.bin, 'Ngân hàng', { required: true });
  const account = str(body.account, 'Số tài khoản', { required: true, max: 19 }).replace(/[\s.-]/g, '');
  const holder = str(body.holder, 'Tên chủ tài khoản', { max: 60 });
  if (!BANKS.some((b) => b[0] === bin)) throw new ApiError(400, 'Ngân hàng không hợp lệ.');
  if (!/^[A-Za-z0-9]{4,19}$/.test(account)) throw new ApiError(400, 'Số tài khoản không hợp lệ.');
  const bank = { bin, account, holder };
  audit({ before: await read(), after: bank });
  await execute("INSERT INTO settings (k, v) VALUES ('bank', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [JSON.stringify(bank)]);
  return NextResponse.json({ bank });
}, { owner: true });
