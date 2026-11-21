// Tạo hoặc đặt lại mật khẩu tài khoản (web không cho đăng ký):
//   npm run user:create -- admin MatKhauManh123 "Chủ quán"
// Tối đa MAX_USERS tài khoản. Muốn tạo thêm thì xoá bớt trên TiDB/MySQL:
//   DELETE FROM users WHERE username = 'ten_cu';
// (đơn hàng/phiếu nhập/feedback của tài khoản đó vẫn giữ, chỉ mất thông tin "người tạo";
//  phiên đăng nhập của tài khoản bị xoá hết hiệu lực trong vòng 1 phút)
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import mysql from 'mysql2/promise';
import { sslConfig } from '../lib/ssl';

const MAX_USERS = 2;

async function main() {
  const [usernameRaw, password, displayName = ''] = process.argv.slice(2);
  const username = (usernameRaw || '').trim().toLowerCase();
  if (!/^[a-z0-9_.-]{3,50}$/.test(username) || !password) {
    console.error('Cách dùng: npm run user:create -- <tên_đăng_nhập> <mật_khẩu> [tên hiển thị]');
    console.error('Tên đăng nhập: 3–50 ký tự a-z, 0-9, _ . -');
    process.exit(1);
  }
  if (password.length < 8 || password.length > 72) {
    console.error('Mật khẩu từ 8 đến 72 ký tự.');
    process.exit(1);
  }
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'miunyum',
    ssl: sslConfig(),
  });
  const [[existing]] = await conn.query<mysql.RowDataPacket[]>('SELECT id FROM users WHERE username = ?', [username]);
  if (!existing) {
    const [users] = await conn.query<mysql.RowDataPacket[]>('SELECT username FROM users ORDER BY id');
    if (users.length >= MAX_USERS) {
      await conn.end();
      console.error(`✖ Đã đủ ${MAX_USERS} tài khoản: ${users.map((u) => u.username).join(', ')}.`);
      console.error(`  Muốn tạo "${username}" thì xoá bớt 1 tài khoản trên TiDB/MySQL trước:`);
      console.error(`    DELETE FROM users WHERE username = '${users[users.length - 1].username}';`);
      process.exit(1);
    }
  }
  const hash = await bcrypt.hash(password, 10);
  // Đặt lại mật khẩu tài khoản có sẵn → tăng token_version để đăng xuất mọi phiên cũ
  await conn.query(
    `INSERT INTO users (username, password_hash, display_name) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), token_version = token_version + 1,
       display_name = IF(VALUES(display_name) = '', display_name, VALUES(display_name))`,
    [username, hash, displayName]);
  await conn.end();
  console.log(existing
    ? `✔ Đã đặt lại mật khẩu "${username}" (các phiên đăng nhập cũ đã bị đăng xuất).`
    : `✔ Đã tạo tài khoản "${username}".`);
}

main().catch((e) => { console.error(e); process.exit(1); });
