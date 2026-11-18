# MiuNyum – Sổ quản lý quán

Web app Next.js (App Router, React + TypeScript) + MySQL.

- **Khách hàng**: tích điểm (500.000đ = 1 lượt quà), đổi quà, sao lưu / nhập JSON (nhập được cả file từ bản app HTML cũ trong `legacy/`).
- **Thực đơn**, **Đơn hàng**: như bản cũ, giá món lấy từ DB ở server.
- **Nhập kho**: phiếu nhập nguyên liệu (số lượng × đơn giá, hoặc nhập thẳng thành tiền), tổng tiền nhập kho theo kỳ / theo nguyên liệu.
- **Báo cáo doanh thu**: doanh thu, số đơn, tiền nhập kho, lãi gộp theo ngày, món bán chạy. Xuất **Excel (.xlsx)** hoặc **In / PDF**.
- **Đăng nhập**: không có trang đăng ký. Tài khoản chỉ tạo bằng lệnh `npm run user:create`.

## Chạy local

```bash
npm install
cp .env.example .env        # sửa thông tin MySQL + AUTH_SECRET
npm run db:init             # tạo database + bảng
npm run user:create -- admin MatKhauManh123 "Chủ quán"
npm run dev                 # http://localhost:3000
```

Chạy lại `npm run user:create` với cùng tên đăng nhập để **đặt lại mật khẩu**. Người dùng cũng tự đổi mật khẩu được trên web.

## Deploy lên Netlify

Netlify không có MySQL, nên cần một MySQL trên cloud (ví dụ Aiven, TiDB Cloud Serverless, Railway, DigitalOcean…). Hầu hết đều yêu cầu SSL → đặt `DB_SSL=1`.

1. Tạo MySQL cloud, lấy host / port / user / password / tên database.
2. Từ máy bạn, trỏ `.env` vào MySQL cloud đó rồi chạy:
   ```bash
   npm run db:init
   npm run user:create -- admin MatKhauManh123 "Chủ quán"
   ```
3. Đẩy code lên GitHub, trên Netlify chọn **Add new site → Import from Git**. Netlify tự nhận Next.js (cấu hình sẵn trong `netlify.toml`).
4. Trong **Site configuration → Environment variables**, thêm:

   | Biến | Ví dụ |
   |---|---|
   | `DB_HOST` | `mysql-xxx.aivencloud.com` |
   | `DB_PORT` | `3306` (hoặc port nhà cung cấp đưa) |
   | `DB_USER` / `DB_PASSWORD` | tài khoản DB |
   | `DB_NAME` | `miunyum` |
   | `DB_SSL` | `1` |
   | `DB_TIMEZONE` | `+07:00` |
   | `AUTH_SECRET` | chuỗi ngẫu nhiên ≥ 32 ký tự |

   Tạo `AUTH_SECRET`: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
5. Deploy. Mở trang → đăng nhập bằng tài khoản vừa tạo.

## Cấu trúc

```
app/(app)/*        các trang (Khách hàng, Thực đơn, Đơn hàng, Nhập kho, Báo cáo)
app/login          trang đăng nhập
app/api/*          backend (route handlers), mọi route đều kiểm tra phiên đăng nhập
lib/               db pool, auth/session (JWT cookie httpOnly), logic tích điểm, báo cáo + xuất Excel
proxy.ts           chặn trang khi chưa đăng nhập
db/schema.sql      schema MySQL
scripts/           init DB, tạo tài khoản
legacy/            bản HTML cũ (localStorage)
```
