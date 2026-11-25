// Tạo / nâng cấp database + bảng (chạy nhiều lần an toàn, không xoá dữ liệu):
//   npm run db:init              → database trên máy
//   npm run db:init -- --prod    → database từ xa (cần tài khoản có quyền CREATE / ALTER, vd. root)
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import mysql from 'mysql2/promise';
import { sslConfig } from '../lib/ssl';
import { guardRemote } from './guard';

async function main() {
  guardRemote('db:init');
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
  const migrations: [table: string, column: string, ddl: string, after?: string][] = [
    ['users', 'token_version', 'ALTER TABLE users ADD COLUMN token_version INT UNSIGNED NOT NULL DEFAULT 0 AFTER display_name'],
    // Tài khoản có sẵn giữ toàn quyền (owner); tài khoản tạo mới sau này mặc định là nhân viên
    ['users', 'role', "ALTER TABLE users ADD COLUMN role VARCHAR(10) NOT NULL DEFAULT 'staff' AFTER token_version", "UPDATE users SET role = 'owner'"],
    ['menu_items', 'price_small', 'ALTER TABLE menu_items ADD COLUMN price_small BIGINT UNSIGNED NULL AFTER price'],
    ['menu_items', 'price_large', 'ALTER TABLE menu_items ADD COLUMN price_large BIGINT UNSIGNED NULL AFTER price_small'],
    ['order_items', 'size', "ALTER TABLE order_items ADD COLUMN size VARCHAR(10) NOT NULL DEFAULT '' AFTER qty"],
  ];
  for (const [table, column, ddl, after] of migrations) {
    const [rows] = await conn.query<mysql.RowDataPacket[]>(
      'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?',
      [name, table, column]);
    if (!rows.length) {
      await conn.query(ddl);
      if (after) await conn.query(after);
      console.log(`  + Đã thêm cột ${table}.${column}`);
    }
  }
  await conn.end();
  console.log(`✔ Đã tạo bảng trong database "${name}".`);
  console.log('  Tiếp theo: npm run user:create -- <tên_đăng_nhập> <mật_khẩu> [tên hiển thị] [--role owner|staff]');
}

main().catch((e) => { console.error(e); process.exit(1); });
