// Dữ liệu mẫu để thử mọi chức năng (báo cáo, cố vấn, dự báo, kho, định lượng, feedback, tích điểm, chuyển khoản):
//   npm run db:seed                → nạp vào database đang trống (từ xa: thêm --prod). Có dữ liệu rồi thì dừng.
//   npm run db:seed -- --clean     → chỉ xoá dữ liệu mẫu (từ xa: thêm --prod), giữ nguyên dữ liệu thật
//   npm run db:seed -- --dry       → chỉ tạo và in thống kê, không kết nối database
// Không đụng tới tài khoản đăng nhập. Nhận biết dữ liệu mẫu: tên khách "... mẫu", nhà cung cấp "... mẫu", chuyển khoản TEST.
import 'dotenv/config';
import mysql from 'mysql2/promise';
import { sslConfig } from '../lib/ssl';
import { INGREDIENTS, MENU, NAMES, SUPPLIERS, generate } from '../lib/demo-data';
import { guardRemote } from './guard';

const TZ = process.env.DB_TIMEZONE || '+07:00';

async function main() {
  const { tables, revenue, skipped } = generate();
  const report = () => {
    for (const [t, , rows] of tables) console.log(`  ${t.padEnd(16)} ${rows.length}`);
    console.log(`  Doanh thu ${revenue.toLocaleString('vi-VN')}đ · ${skipped} đơn chưa cộng điểm`);
  };
  if (process.argv.includes('--dry')) return report();

  guardRemote('db:seed');
  const database = process.env.DB_NAME || 'miunyum';
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database,
    charset: 'utf8mb4',
    ssl: sslConfig(),
  });
  try {
    await conn.query('SET time_zone = ?', [TZ]);
    await conn.beginTransaction();
    if (process.argv.includes('--clean')) {
      const del = async (sql: string, params: unknown[]) => {
        const [r] = await conn.query<mysql.ResultSetHeader>(sql, params);
        console.log(`  - ${r.affectedRows} dòng: ${sql.split(' ')[2]}`);
      };
      const dishes = MENU.map((m) => m[0]);
      await del('DELETE FROM feedback WHERE customer_name IN (?)', [NAMES]);
      await del('DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE customer_name IN (?))', [NAMES]);
      await del('DELETE FROM orders WHERE customer_name IN (?)', [NAMES]);
      await del('DELETE FROM customers WHERE name IN (?)', [NAMES]);
      await del('DELETE FROM stock_imports WHERE supplier IN (?)', [SUPPLIERS]);
      await del("DELETE FROM bank_transfers WHERE gateway = 'TEST' AND reference_code LIKE 'MAU%'", []);
      // Món / nguyên liệu mẫu đã được dùng trong đơn hoặc phiếu nhập thật thì giữ lại
      await del('DELETE FROM menu_items WHERE name IN (?) AND id NOT IN (SELECT menu_item_id FROM order_items WHERE menu_item_id IS NOT NULL)', [dishes]);
      await del(`DELETE FROM ingredients WHERE name IN (?) AND id NOT IN (SELECT ingredient_id FROM stock_imports)
                   AND id NOT IN (SELECT ingredient_id FROM recipe_items)`, [INGREDIENTS.map((g) => g[0])]);
      await conn.commit();
      return console.log('✔ Đã dọn dữ liệu mẫu.');
    }
    for (const [t] of tables) {
      const [found] = await conn.query<mysql.RowDataPacket[]>(`SELECT 1 FROM ${t} LIMIT 1`);
      if (found.length) throw new Error(`Bảng ${t} đã có dữ liệu, không nạp thêm. Dọn dữ liệu mẫu cũ: --clean`);
    }
    for (const [t, cols, rows] of tables) {
      for (let i = 0; i < rows.length; i += 500) await conn.query(`INSERT INTO ${t} (${cols}) VALUES ?`, [rows.slice(i, i + 500)]);
    }
    // Đơn mẫu đều là đơn cũ: đã xong, đã trả tiền (bảng orders trống trước khi nạp)
    await conn.query("UPDATE orders SET status = 'done', paid_at = created_at, paid_amount = total");
    await conn.commit();
    console.log(`✔ Đã nạp dữ liệu mẫu vào ${database}:`);
    report();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    await conn.end();
  }
}

main().catch((e) => { console.error('✖', (e as Error).message); process.exit(1); });
