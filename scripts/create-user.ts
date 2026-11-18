// Tạo hoặc đặt lại mật khẩu tài khoản (web không cho đăng ký):
//   npm run user:create -- admin MatKhauManh123 "Chủ quán"
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import mysql from 'mysql2/promise';

async function main() {
  const [usernameRaw, password, displayName = ''] = process.argv.slice(2);
  const username = (usernameRaw || '').trim().toLowerCase();
  if (!/^[a-z0-9_.-]{3,50}$/.test(username) || !password) {
    console.error('Cách dùng: npm run user:create -- <tên_đăng_nhập> <mật_khẩu> [tên hiển thị]');
    console.error('Tên đăng nhập: 3–50 ký tự a-z, 0-9, _ . -');
    process.exit(1);
  }
  if (password.length < 8) {
    console.error('Mật khẩu tối thiểu 8 ký tự.');
    process.exit(1);
  }
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'miunyum',
    ssl: process.env.DB_SSL === '1' ? { rejectUnauthorized: true, minVersion: 'TLSv1.2' } : undefined,
  });
  const hash = await bcrypt.hash(password, 10);
  await conn.query(
    `INSERT INTO users (username, password_hash, display_name) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash),
       display_name = IF(VALUES(display_name) = '', display_name, VALUES(display_name))`,
    [username, hash, displayName]);
  await conn.end();
  console.log(`✔ Đã lưu tài khoản "${username}".`);
}

main().catch((e) => { console.error(e); process.exit(1); });
