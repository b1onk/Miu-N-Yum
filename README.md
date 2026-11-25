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
- **Dán tin nhắn đặt hàng** (Zalo, Messenger): tự đọc tên, món, size, SĐT, địa chỉ, tổng tiền ngay trên trình duyệt, không dùng AI.
- Size nhỏ / vừa / to, giá riêng cho từng size (đặt trong Thực đơn).
- Tạo đơn từ món trong thực đơn hoặc nhập thành tiền tuỳ chỉnh cho món ngoài thực đơn.
- Tự động cộng điểm cho khách (tạo khách mới nếu chưa có), tích điểm hàng loạt cho đơn cũ.
- Xoá đơn có tuỳ chọn trừ lại điểm đã cộng.
- Trạng thái đơn: Mới → Đang làm → Đang giao → Hoàn thành, hoặc Huỷ (không tính doanh thu, tự trừ lại điểm).
- Thu tiền: mã VietQR đúng số tiền và mã đơn (`MIU<số đơn>`). Chuyển khoản qua SePay có mã đơn thì tự ghi "Đã trả". Nhập tài khoản ở Cài đặt.
- Sửa đơn đã lưu, phí ship và giảm giá riêng. Điểm tự tính lại, không tính phí ship.

### 📦 Kho nguyên liệu
- Tồn kho = số kiểm kho gần nhất + nhập − dùng theo định lượng; cảnh báo khi xuống dưới mức đã đặt.
- Ghi phiếu nhập theo số lượng × đơn giá, hoặc nhập trực tiếp số tiền đã trả.
- Tổng tiền nhập kho theo khoảng thời gian, theo từng nguyên liệu kèm tỷ trọng chi phí.

### 📊 Báo cáo doanh thu
- Doanh thu, số đơn, giá trị trung bình mỗi đơn, chi phí nhập kho và lãi gộp.
- Biểu đồ và bảng số liệu theo ngày, danh sách món bán chạy.
- Lọc nhanh: hôm nay, 7 ngày, tháng này, tháng trước, năm nay.
- **Xuất file Excel (.xlsx)** hoặc **in / lưu PDF**.

### 🔐 Bảo mật
- Đăng nhập bằng tài khoản do quản trị viên cấp – không có chức năng tự đăng ký.
- Mật khẩu mã hoá bcrypt, phiên đăng nhập lưu trong cookie httpOnly có ký số, đăng xuất là thu hồi phiên trên máy chủ.
- Hai quyền: **chủ quán** (toàn quyền) và **nhân viên** (bán hàng; không xoá dữ liệu, không sao lưu, không sửa giá / định lượng).
- Nhật ký thao tác (trang Cài đặt): ai làm gì, lúc nào, giữ cả nội dung đơn đã xoá.
- Database dùng tài khoản ít quyền, máy dev dùng database riêng – xem `db/app-user.sql`.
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
mobile/         App điện thoại (Expo + WebView), mở bản web nên giống hệt web
```

## App mobile (Android / iOS)

Thư mục `mobile/` là app Expo **bọc bản web trong WebView**: mở đúng trang web MiuNyum đã deploy, nên giao diện và chức năng trên điện thoại **giống hệt web** (kể cả Cố vấn/AI, dự báo, chuyển khoản…). Sửa web là app cập nhật theo, không cần phát hành lại app.

App bổ sung những phần WebView không tự làm được:
- **Xuất Excel / Xuất JSON**: tải file rồi mở hộp thoại chia sẻ để lưu hoặc gửi đi.
- **In / PDF**: mở hộp thoại in của hệ điều hành (có "Lưu thành PDF").
- **Nút Back Android** lùi trang trong app; link ngoài (điện thoại, email, trang khác) mở bằng app của máy.
- Màu thanh trạng thái / vùng tai thỏ theo chế độ sáng – tối của web; màn hình "Thử lại" khi mất mạng.

### Dùng ở mọi nơi, không cần chung Wi-Fi

App mặc định mở **https://miunyum.netlify.app**, nên chạy được qua Wi-Fi bất kỳ hoặc 4G, không cần bật máy tính:

| Thành phần | Chạy ở đâu |
|---|---|
| Web + API | Netlify (tự deploy mỗi lần `git push` lên `main`) |
| Cơ sở dữ liệu | TiDB Cloud (MySQL) |
| App điện thoại | Expo Go tải app từ máy chủ Expo (EAS Update), hoặc file APK cho Android |

**iPhone / Android qua Expo Go, không cần máy tính bật** – app được đẩy lên máy chủ Expo (EAS Update), Expo Go tải về từ đó nên dùng được ở mạng nào cũng được:

1. Cài **Expo Go** từ App Store / Google Play, đăng nhập tài khoản Expo của dự án.
2. Mở trang https://expo.dev/accounts/b1onk/projects/miunyum/updates → chọn bản mới nhất → **Preview** → quét QR bằng Camera của iPhone. Lần sau app nằm sẵn trong mục *Recently opened* của Expo Go.
   Hoặc mở link: `exp://u.expo.dev/703f2bc6-0e0e-4fe4-b9ca-94258f62774c?channel-name=main&runtime-version=exposdk:58.0.0`

Sửa web thì app tự có bản mới. Chỉ khi sửa code trong `mobile/` mới cần đẩy lại – luôn đẩy chung iOS + Android trong một lệnh để nút Preview trên expo.dev mở được trên cả hai loại máy (PowerShell):

```powershell
cd mobile; $env:CI=1
npx eas-cli update --branch main --platform all --environment production --message "mô tả thay đổi"
```

**Tạo file APK Android** (build trên máy chủ của Expo, không cần Android Studio):

```bash
cd mobile
npx eas-cli build -p android --profile preview
```

Build xong (~10–15 phút) EAS in ra link + mã QR: mở trên điện thoại để tải APK và cài (cho phép "Cài ứng dụng không rõ nguồn gốc" nếu máy hỏi). Gửi link đó cho người khác là họ cũng cài được. Chỉ cần build lại khi đổi icon, tên app hoặc code trong `mobile/`; sửa web thì app tự cập nhật.

Bản phát hành lên Google Play: `npx eas-cli build -p android --profile production` (file .aab). iPhone cần tài khoản Apple Developer để cài app; nếu chưa có, mở web bằng Safari → Chia sẻ → "Thêm vào MH chính" để dùng như app.

**Chạy thử khi đang sửa code** (cần Expo Go, máy tính bật):

```bash
cd mobile
npm install
npx expo start
```

Muốn app trỏ vào web đang chạy trên máy tính thì đặt `EXPO_PUBLIC_WEB_URL` trong `mobile/.env` (xem `.env.example`) và chạy web bằng `npm run dev -- -H 0.0.0.0`.

Ngoài ra web đã có manifest PWA: trên điện thoại có thể "Thêm vào Màn hình chính" để dùng như app mà không cần cài.

---

<div align="center">© MiuNyum</div>
