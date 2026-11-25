-- Tài khoản database ít quyền cho app (thay cho root). Chạy 1 lần bằng tài khoản root trên TiDB Cloud → SQL Editor.
-- Thay <PREFIX> bằng tiền tố của cluster (phần trước dấu chấm trong DB_USER hiện tại, TiDB Cloud bắt buộc có),
-- thay <MAT_KHAU_...> bằng chuỗi ngẫu nhiên khác nhau, vd:
--   node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"

-- 1) App chạy thật (khai báo trên Netlify): chỉ đọc/ghi dữ liệu, không tạo/xoá bảng, không xoá database.
CREATE USER '<PREFIX>.miu_app'@'%' IDENTIFIED BY '<MAT_KHAU_APP>';
GRANT SELECT, INSERT, UPDATE, DELETE ON miunyum.* TO '<PREFIX>.miu_app'@'%';

-- 2) Máy dev: database riêng, không đụng được dữ liệu thật (khai báo trong .env của máy: DB_NAME=miunyum_dev).
CREATE DATABASE IF NOT EXISTS miunyum_dev CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER '<PREFIX>.miu_dev'@'%' IDENTIFIED BY '<MAT_KHAU_DEV>';
GRANT ALL PRIVILEGES ON miunyum_dev.* TO '<PREFIX>.miu_dev'@'%';

-- 3) Sau khi Netlify chạy ổn với miu_app: đổi mật khẩu root và chỉ dùng root khi cần npm run db:init.
