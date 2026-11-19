<div align="center">

# ✦ MiuNyum

**Sổ quản lý quán – tích điểm khách hàng, đơn hàng, nhập kho và báo cáo doanh thu trong một ứng dụng web.**

![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![MySQL](https://img.shields.io/badge/MySQL-8-4479A1?logo=mysql&logoColor=white)
![Netlify](https://img.shields.io/badge/Deploy-Netlify-00C7B7?logo=netlify&logoColor=white)

</div>

---

## Giới thiệu

MiuNyum là ứng dụng quản lý dành cho quán nhỏ, giúp chủ quán theo dõi khách quen, ghi nhận đơn hàng, kiểm soát chi phí nguyên liệu và nắm rõ tình hình kinh doanh qua báo cáo doanh thu. Ứng dụng chạy trên trình duyệt, dùng tốt trên cả máy tính lẫn điện thoại, dữ liệu được lưu tập trung trên máy chủ nên có thể truy cập từ nhiều thiết bị.

## Tính năng

### 👥 Khách hàng & tích điểm
- Hồ sơ khách hàng với tiền tích luỹ và thanh tiến độ đến phần quà tiếp theo.
- Tự động quy đổi: cứ **500.000đ** chi tiêu được **1 lượt đổi quà**, tiền dư được giữ lại để tích tiếp.
- Xác nhận đổi quà, cộng tiền mua thêm, tìm kiếm nhanh theo tên.

### 🍽️ Thực đơn
- Quản lý danh sách món và giá bán.
- Thay đổi giá không ảnh hưởng đến các đơn đã lưu.

### 🧾 Đơn hàng
- Tạo đơn từ món trong thực đơn hoặc nhập thành tiền tuỳ chỉnh cho món ngoài thực đơn.
- Tự động cộng điểm cho khách (tạo khách mới nếu chưa có), tích điểm hàng loạt cho đơn cũ.
- Xoá đơn có tuỳ chọn trừ lại điểm đã cộng.

### 📦 Nhập kho nguyên liệu
- Ghi phiếu nhập theo số lượng × đơn giá, hoặc nhập trực tiếp số tiền đã trả.
- Tổng tiền nhập kho theo khoảng thời gian, theo từng nguyên liệu kèm tỷ trọng chi phí.

### 📊 Báo cáo doanh thu
- Doanh thu, số đơn, giá trị trung bình mỗi đơn, chi phí nhập kho và lãi gộp.
- Biểu đồ và bảng số liệu theo ngày, danh sách món bán chạy.
- Lọc nhanh: hôm nay, 7 ngày, tháng này, tháng trước, năm nay.
- **Xuất file Excel (.xlsx)** hoặc **in / lưu PDF**.

### 🔐 Bảo mật
- Đăng nhập bằng tài khoản do quản trị viên cấp – không có chức năng tự đăng ký.
- Mật khẩu mã hoá bcrypt, phiên đăng nhập lưu trong cookie httpOnly có ký số.
- Giới hạn số lần đăng nhập sai, mọi API đều kiểm tra quyền truy cập.

### 💾 Sao lưu
- Xuất toàn bộ dữ liệu ra file JSON và khôi phục khi cần.

## Công nghệ

| Thành phần | Công nghệ |
|---|---|
| Giao diện | React 19, TypeScript |
| Backend | Next.js 16 (App Router, Route Handlers) |
| Cơ sở dữ liệu | MySQL 8 |
| Xác thực | JWT (jose), bcrypt |
| Xuất báo cáo | ExcelJS |
| Triển khai | Netlify |

## Cấu trúc dự án

```
app/
  (app)/        Các trang chức năng: khách hàng, thực đơn, đơn hàng, nhập kho, báo cáo
  api/          API backend
  login/        Trang đăng nhập
components/     Thành phần giao diện dùng chung
lib/            Kết nối CSDL, xác thực, nghiệp vụ tích điểm, báo cáo
db/schema.sql   Cấu trúc cơ sở dữ liệu
scripts/        Khởi tạo CSDL và quản lý tài khoản
mobile/         App điện thoại (React Native + Expo), dùng chung API và MySQL
```

## App mobile (React Native)

Thư mục `mobile/` là app Android/iOS viết bằng React Native (Expo). App **không** kết nối thẳng MySQL mà gọi vào API của bản web, nên dữ liệu dùng chung hoàn toàn với web. App đăng nhập bằng token (header `Authorization: Bearer`), web vẫn dùng cookie như cũ.

```bash
cd mobile
npm install
cp .env.example .env      # sửa EXPO_PUBLIC_API_URL thành địa chỉ máy chủ web
npx expo start            # quét QR bằng app Expo Go trên điện thoại
```

Chạy web local cho điện thoại thật dùng: `npm run dev -- -H 0.0.0.0` rồi đặt `EXPO_PUBLIC_API_URL=http://<IP-LAN>:3000`.

---

<div align="center">© MiuNyum</div>
