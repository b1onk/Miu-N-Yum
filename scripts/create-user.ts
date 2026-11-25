// Tạo hoặc đặt lại mật khẩu tài khoản (web không cho đăng ký):
//   npm run user:create -- admin MatKhauManh123 "Chủ quán" --role owner
//   npm run user:create -- nhanvien MatKhauManh456 "Nhân viên" --role staff
// Chỉ đổi quyền, giữ nguyên mật khẩu:
//   npm run user:create -- nhanvien --role staff
// Quyền: owner = toàn quyền · staff = bán hàng (không xoá, không sao lưu, không sửa giá / định lượng).
// Không ghi --role: tài khoản đầu tiên là owner, các tài khoản sau là staff; tài khoản có sẵn giữ nguyên quyền.
// Database từ xa phải thêm --prod.
// Tối đa MAX_USERS tài khoản. Muốn tạo thêm thì xoá bớt trên TiDB/MySQL:
//   DELETE FROM users WHERE username = 'ten_cu';
// (đơn hàng/phiếu nhập/feedback của tài khoản đó vẫn giữ, chỉ mất thông tin "người tạo";
//  phiên đăng nhập của tài khoản bị xoá hết hiệu lực trong vòng 1 phút)
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import mysql from 'mysql2/promise';
import { sslConfig } from '../lib/ssl';
import { guardRemote } from './guard';

const MAX_USERS = 2;

async function main() {
  const args = guardRemote('user:create');
  const ri = args.indexOf('--role');
  const role = ri >= 0 ? args.splice(ri, 2)[1] : undefined;
  if (ri >= 0 && role !== 'owner' && role !== 'staff') {
    console.error('--role chỉ nhận owner hoặc staff.');
    process.exit(1);
  }
  const [usernameRaw, password, displayName = ''] = args;
  const username = (usernameRaw || '').trim().toLowerCase();
  if (!/^[a-z0-9_.-]{3,50}$/.test(username) || (!password && !role)) {
    console.error('Cách dùng: npm run user:create -- <tên_đăng_nhập> <mật_khẩu> [tên hiển thị] [--role owner|staff]');
    console.error('Tên đăng nhập: 3–50 ký tự a-z, 0-9, _ . -');
    process.exit(1);
  }
  if (password && (password.length < 8 || password.length > 72)) {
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
  const [[existing]] = await conn.query<mysql.RowDataPacket[]>('SELECT id, role FROM users WHERE username = ?', [username]);
  const [[owners]] = await conn.query<mysql.RowDataPacket[]>("SELECT COUNT(*) AS n FROM users WHERE role = 'owner' AND username <> ?", [username]);
  if (role === 'staff' && existing?.role === 'owner' && !Number(owners.n)) {
    await conn.end();
    console.error('✖ Phải còn ít nhất 1 tài khoản owner.');
    process.exit(1);
  }
  if (!password) {
    if (!existing) {
      await conn.end();
      console.error(`✖ Không có tài khoản "${username}".`);
      process.exit(1);
    }
    await conn.query('UPDATE users SET role = ? WHERE id = ?', [role, existing.id]);
    await conn.end();
    console.log(`✔ "${username}" giờ là ${role}.`);
    return;
  }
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
  const newRole = role ?? existing?.role ?? (Number(owners.n) ? 'staff' : 'owner');
  const hash = await bcrypt.hash(password, 10);
  // Đặt lại mật khẩu tài khoản có sẵn → tăng token_version để đăng xuất mọi phiên cũ
  await conn.query(
    `INSERT INTO users (username, password_hash, display_name, role) VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), token_version = token_version + 1,
       role = VALUES(role),
       display_name = IF(VALUES(display_name) = '', display_name, VALUES(display_name))`,
    [username, hash, displayName, newRole]);
  await conn.end();
  console.log(existing
    ? `✔ Đã đặt lại mật khẩu "${username}" (các phiên đăng nhập cũ đã bị đăng xuất).`
    : `✔ Đã tạo tài khoản "${username}" (${newRole}).`);
}

main().catch((e) => { console.error(e); process.exit(1); });
