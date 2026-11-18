// Tạo database + bảng: npm run db:init
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import mysql from 'mysql2/promise';

async function main() {
  const name = process.env.DB_NAME || 'miunyum';
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true,
    ssl: process.env.DB_SSL === '1' ? { rejectUnauthorized: true, minVersion: 'TLSv1.2' } : undefined,
  });
  // Một số MySQL cloud không cho tạo database mới — khi đó tạo sẵn trên dashboard rồi bỏ qua lỗi
  try {
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  } catch (e) {
    console.warn('Không tạo được database (có thể đã tồn tại):', (e as Error).message);
  }
  await conn.query(`USE \`${name}\``);
  await conn.query(readFileSync(join(process.cwd(), 'db', 'schema.sql'), 'utf8'));
  await conn.end();
  console.log(`✔ Đã tạo bảng trong database "${name}".`);
  console.log('  Tiếp theo: npm run user:create -- <tên_đăng_nhập> <mật_khẩu> [tên hiển thị]');
}

main().catch((e) => { console.error(e); process.exit(1); });
