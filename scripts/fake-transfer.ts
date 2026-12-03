// Giả lập SePay gửi 1 giao dịch chuyển khoản vào app (không cần ngân hàng):
//   npm run transfer:test                          → 50.000đ vào http://localhost:3000
//   npm run transfer:test -- 120000 "Ban 5 tra tien"
//   npm run transfer:test -- 50000 "test" https://ten-mien.netlify.app --prod
//   (server trên máy này mà .env trỏ database từ xa, hoặc gửi tới tên miền khác → bắt buộc thêm --prod)
//   npm run transfer:test -- --clean               → xoá các giao dịch test khỏi database (database từ xa: thêm --prod)
// Giao dịch giả có gateway = "TEST" để dễ nhận biết và dọn.
import { config } from 'dotenv';
import mysql from 'mysql2/promise';
import { sslConfig } from '../lib/ssl';
import { guardRemote } from './guard';

config({ path: ['.env.local', '.env'], quiet: true });

async function clean() {
  guardRemote('transfer:test --clean');
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'miunyum',
    ssl: sslConfig(),
  });
  const [res] = await conn.query<mysql.ResultSetHeader>("DELETE FROM bank_transfers WHERE gateway = 'TEST'");
  await conn.end();
  console.log(`✔ Đã xoá ${res.affectedRows} giao dịch test.`);
}

async function send() {
  const args = process.argv.slice(2).filter((a) => a !== '--prod');
  const [amountArg, content = 'Chuyen khoan thu nghiem', base = 'http://localhost:3000'] = args;
  // Giao dịch giả được webhook tự khớp vào đơn chưa trả → gửi nhầm vào database thật là đơn thật bị đánh dấu đã thanh toán.
  // Gửi tới server trên máy này: server đó dùng database trong .env → chặn nếu là database từ xa.
  // Gửi tới tên miền khác (Netlify…): chắc chắn là dữ liệu thật → bắt buộc thêm --prod.
  const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(base);
  if (local) guardRemote('transfer:test');
  else if (!process.argv.includes('--prod')) {
    console.error(`✖ transfer:test: ${base} không phải máy này — giao dịch giả sẽ vào dữ liệu thật. Nếu đúng ý, thêm --prod.`);
    process.exit(1);
  }
  const amount = Number(amountArg || 50000);
  const key = process.env.SEPAY_WEBHOOK_KEY;
  if (!key) {
    console.error('Thiếu SEPAY_WEBHOOK_KEY trong .env.local hoặc .env');
    process.exit(1);
  }
  const now = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 19).replace('T', ' ');
  const res = await fetch(base.replace(/\/$/, '') + '/api/webhooks/sepay', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Apikey ${key}` },
    body: JSON.stringify({
      id: 900_000_000 + Math.floor(Math.random() * 99_999_999), // id ngẫu nhiên để không bị coi là trùng
      gateway: 'TEST',
      transactionDate: now,
      accountNumber: '0000000000',
      content,
      transferType: 'in',
      transferAmount: amount,
      referenceCode: 'TEST',
    }),
  });
  console.log(res.status, await res.text());
  if (res.ok) console.log(`✔ Đã gửi +${amount.toLocaleString('vi-VN')}đ. Mở web (đã đăng nhập) để xem thông báo trong ~8 giây.`);
}

(process.argv.includes('--clean') ? clean() : send()).catch((e) => { console.error(e); process.exit(1); });
