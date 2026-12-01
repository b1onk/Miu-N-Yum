// Xoá TOÀN BỘ dữ liệu (đơn, khách, feedback, kho, menu, nguyên liệu, định lượng, chuyển khoản, phiên đăng nhập, nhật ký...)
// để bắt đầu dùng thật. Chỉ giữ lại tài khoản đăng nhập (bảng users).
//   npm run db:wipe -- --yes          (database từ xa: thêm --prod)
import 'dotenv/config';
import mysql from 'mysql2/promise';
import { sslConfig } from '../lib/ssl';
import { guardRemote } from './guard';

const TABLES = ['feedback', 'order_items', 'orders', 'customers', 'bank_transfers', 'stock_imports', 'recipe_items',
  'ingredients', 'menu_items', 'promotions', 'rate_limits', 'sessions', 'audit_log', 'restore_points', 'settings', 'geocode_cache'];

(async () => {
  const args = guardRemote('db:wipe');
  if (!args.includes('--yes')) {
    console.error('✖ Lệnh này xoá sạch dữ liệu (trừ tài khoản) và không khôi phục được. Thêm --yes để xác nhận.');
    process.exit(1);
  }
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER,
    password: process.env.DB_PASSWORD, database: process.env.DB_NAME || 'miunyum', ssl: sslConfig() as never,
  });
  try {
    await conn.beginTransaction();
    for (const t of TABLES) {
      const [r] = await conn.query<mysql.ResultSetHeader>(`DELETE FROM ${t}`);
      console.log(`  - ${t}: ${r.affectedRows} dòng`);
    }
    await conn.commit();
    console.log('✔ Đã xoá sạch dữ liệu, giữ lại tài khoản đăng nhập.');
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    await conn.end();
  }
})();
