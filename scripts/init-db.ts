// Tạo database + bảng: npm run db:init
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import mysql from 'mysql2/promise';
import { sslConfig } from '../lib/ssl';

async function main() {
  const name = process.env.DB_NAME || 'miunyum';
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true,
    ssl: sslConfig(),
  });
  // Một số MySQL cloud không cho tạo database mới — khi đó tạo sẵn trên dashboard rồi bỏ qua lỗi
  try {
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  } catch (e) {
    console.warn('Không tạo được database (có thể đã tồn tại):', (e as Error).message);
  }
  await conn.query(`USE \`${name}\``);
  await conn.query(readFileSync(join(process.cwd(), 'db', 'schema.sql'), 'utf8'));

  // Nâng cấp database cũ: thêm cột còn thiếu (MySQL 8 không hỗ trợ ADD COLUMN IF NOT EXISTS)
  const migrations: [table: string, column: string, ddl: string][] = [
    ['users', 'token_version', 'ALTER TABLE users ADD COLUMN token_version INT UNSIGNED NOT NULL DEFAULT 0 AFTER display_name'],
  ];
  for (const [table, column, ddl] of migrations) {
    const [rows] = await conn.query<mysql.RowDataPacket[]>(
      'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?',
      [name, table, column]);
    if (!rows.length) {
      await conn.query(ddl);
      console.log(`  + Đã thêm cột ${table}.${column}`);
    }
  }
  await conn.end();
  console.log(`✔ Đã tạo bảng trong database "${name}".`);
  console.log('  Tiếp theo: npm run user:create -- <tên_đăng_nhập> <mật_khẩu> [tên hiển thị]');
}

main().catch((e) => { console.error(e); process.exit(1); });
