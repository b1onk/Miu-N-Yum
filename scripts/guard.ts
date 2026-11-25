// Chặn chạy nhầm script ghi dữ liệu lên database thật: DB_HOST không phải máy này thì phải thêm --prod.
import { isLocalDb } from '../lib/ssl';

/** Trả về tham số dòng lệnh đã bỏ --prod. Thoát nếu đang trỏ tới database từ xa mà không có --prod. */
export function guardRemote(what: string): string[] {
  const args = process.argv.slice(2);
  const confirmed = args.includes('--prod');
  if (!isLocalDb() && !confirmed) {
    console.error(`✖ ${what}: database đang trỏ tới ${process.env.DB_HOST}/${process.env.DB_NAME || 'miunyum'} (không phải máy này).`);
    console.error('  Nếu đúng là muốn chạy trên database đó, thêm --prod vào cuối lệnh.');
    process.exit(1);
  }
  return args.filter((a) => a !== '--prod');
}
