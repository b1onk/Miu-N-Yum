<div align="center">

# ✦ MiuNyum

**Sổ quản lý cho quán nhỏ: đơn hàng, khách quen & tích điểm, kho nguyên liệu, giao hàng, báo cáo và trợ lý AI — trong một ứng dụng web.**

![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![MySQL](https://img.shields.io/badge/MySQL-8-4479A1?logo=mysql&logoColor=white)
![Expo](https://img.shields.io/badge/Mobile-Expo-000020?logo=expo)
![Netlify](https://img.shields.io/badge/Deploy-Netlify-00C7B7?logo=netlify&logoColor=white)

[Demo](https://miunyum.netlify.app)

</div>

---

## Giới thiệu

MiuNyum ra đời để thay cuốn sổ ghi đơn và file Excel của một quán đồ ăn cho thú cưng. Chủ quán và nhân viên dùng chung một ứng dụng trên máy tính hoặc điện thoại: nhận đơn từ tin nhắn hay giọng nói, thu tiền bằng VietQR, theo dõi tồn kho, xếp tuyến giao hàng và xem quán đang lời lỗ ra sao.

## Tính năng

### 🧾 Đơn hàng
- **Dán tin nhắn đặt hàng** (Zalo, Messenger): tự tách tên, món, size, SĐT, địa chỉ, tổng tiền ngay trên trình duyệt, không cần AI.
- **Ghi đơn bằng giọng nói**: nói một câu, app điền sẵn đơn (Whisper → ElevenLabs → Gemini, cái sau dự phòng cho cái trước).
- Size nhỏ / vừa / to với giá riêng, món ngoài thực đơn, phí ship và giảm giá.
- Trạng thái: Mới → Đang làm → Đang giao → Hoàn thành, hoặc Huỷ (tự trừ lại điểm, không tính doanh thu).
- **Thu tiền VietQR** đúng số tiền và mã đơn; chuyển khoản qua **SePay** tự đánh dấu "Đã trả".

### 👥 Khách hàng & khuyến mãi
- Tích điểm theo số tiền đã mua, đổi quà khi đủ mốc, tích điểm hàng loạt cho đơn cũ.
- Chương trình khuyến mãi tự áp vào đơn.
- Ghi nhận feedback của khách.

### 🚚 Giao hàng
- Gợi ý địa chỉ khi gõ, **tự tính phí ship** theo khoảng cách.
- Xếp tuyến giao nhiều đơn theo thứ tự ngắn nhất, mở thẳng trên Google Maps.

### 📦 Kho & thực đơn
- Định lượng nguyên liệu cho từng món; tồn kho = kiểm kho gần nhất + nhập − dùng, cảnh báo khi sắp hết.
- Phiếu nhập kho, chi phí nhập theo nguyên liệu và khoảng thời gian.

### 📊 Báo cáo, dự báo & cố vấn AI
- Doanh thu, số đơn, giá trị trung bình, chi phí nhập và lãi gộp; món bán chạy; lọc theo khoảng ngày.
- Dự báo doanh thu / lượng bán những ngày tới.
- **Cố vấn AI** trả lời câu hỏi về tình hình quán dựa trên số liệu tổng hợp (không gửi tên/SĐT/địa chỉ khách). Dùng mọi API tương thích OpenAI (mặc định Groq), tự chuyển sang Gemini khi nhà cung cấp chính lỗi.
- Xuất **Excel (.xlsx)** hoặc in / lưu **PDF**.

### 🔐 Tài khoản & bảo mật
- Không có tự đăng ký: tài khoản do chủ quán tạo bằng script.
- Hai quyền: **chủ quán** (toàn quyền) và **nhân viên** (bán hàng; không xoá, không sao lưu, không sửa giá / định lượng; có hạn mức tiền).
- Mật khẩu bcrypt, phiên trong cookie httpOnly có ký số và thu hồi được, giới hạn đăng nhập sai, chống CSRF, CSP có nonce.
- Nhật ký thao tác: ai làm gì, lúc nào (dữ liệu cá nhân trong nhật ký tự che sau 90 ngày).
- **Nút "Trải nghiệm"** (tuỳ chọn): khách dùng thử đủ chức năng, không cần mật khẩu, trên database MySQL tạm riêng có dữ liệu mẫu. Đăng xuất hoặc hết hạn là database bị xoá. AI bị giới hạn token.

### 💾 Sao lưu
- Xuất toàn bộ dữ liệu ra JSON và khôi phục, tự chụp lại dữ liệu trước mỗi lần khôi phục để quay lại được.

### 📱 App điện thoại
- PWA: "Thêm vào Màn hình chính" là dùng như app.
- App Expo (Android / iOS) trong `mobile/`: bọc bản web trong WebView, thêm chia sẻ file Excel/JSON, in PDF, nút Back Android, màn hình thử lại khi mất mạng.

## Công nghệ

| Thành phần | Công nghệ |
|---|---|
| Web & API | Next.js 16 (App Router, Route Handlers), React 19, TypeScript |
| Cơ sở dữ liệu | MySQL 8 / TiDB Cloud (`mysql2`) |
| Xác thực | JWT (`jose`), `bcryptjs` |
| AI | API tương thích OpenAI (Groq, Gemini, OpenRouter…) |
| Thanh toán | VietQR, webhook SePay |
| Xuất báo cáo | ExcelJS |
| Mobile | Expo + WebView |
| Triển khai | Netlify |

## Chạy trên máy

Cần **Node.js 22+** và một database **MySQL 8** (cài trên máy hoặc dịch vụ cloud như TiDB Cloud, Aiven, Railway).

```bash
git clone https://github.com/b1onk/Miu-N-Yum.git
cd Miu-N-Yum
npm install
cp .env.example .env        # rồi điền thông tin database và AUTH_SECRET
```

Tạo `AUTH_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Khởi tạo database, tạo tài khoản chủ quán, (tuỳ chọn) nạp dữ liệu mẫu, rồi chạy:

```bash
npm run db:init
npm run user:create -- admin - "Chủ quán" --role owner   # "-" = nhập mật khẩu ẩn
npm run db:seed                                          # tuỳ chọn
npm run dev
```

Mở http://localhost:3000 và đăng nhập.

> Nên dùng database riêng cho máy dev và tài khoản MySQL ít quyền cho app — xem `db/app-user.sql`.

### Biến môi trường

Bắt buộc: `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `AUTH_SECRET` (và `DB_SSL=1` với hầu hết MySQL cloud).

Tuỳ chọn: trợ lý AI (`AI_API_KEY`, `AI_BACKUP_API_KEY`…), webhook SePay (`SEPAY_WEBHOOK_SECRET`…), nút Trải nghiệm (`GUEST_LOGIN`, `GUEST_DB_*`, `GUEST_AI_*`…), hạn mức nhân viên (`STAFF_*`). Mô tả đầy đủ trong [`.env.example`](.env.example).

### Lệnh hữu ích

| Lệnh | Việc |
|---|---|
| `npm run dev` | Chạy bản phát triển |
| `npm run build` / `npm start` | Build và chạy bản production |
| `npm test` | Chạy test |
| `npm run typecheck` | Kiểm tra kiểu TypeScript |
| `npm run db:init` | Tạo / nâng cấp bảng (chạy lại an toàn, không xoá dữ liệu) |
| `npm run db:seed` | Nạp dữ liệu mẫu (`-- --clean` để xoá riêng dữ liệu mẫu) |
| `npm run user:create` | Tạo tài khoản, đặt lại mật khẩu hoặc đổi quyền |
| `npm run transfer:test` | Giả lập một giao dịch chuyển khoản SePay |

Các script làm việc với database từ xa cần thêm `-- --prod`.

## Triển khai

Repo đã có sẵn `netlify.toml`: kết nối repo với Netlify, khai báo các biến môi trường như trên (database phải là MySQL cloud) và chạy `npm run db:init -- --prod` một lần để tạo bảng.

Webhook SePay: `https://<tên-miền>/api/webhooks/sepay`, nên dùng xác thực HMAC-SHA256 (`SEPAY_WEBHOOK_SECRET`).

## App mobile

```bash
cd mobile
npm install
npx expo start
```

Mặc định app mở bản web đã deploy. Muốn trỏ vào web đang chạy trên máy, đặt `EXPO_PUBLIC_WEB_URL` trong `mobile/.env` (xem `mobile/.env.example`) và chạy web bằng `npm run dev -- -H 0.0.0.0`. Nếu tự deploy, đổi `EXPO_PUBLIC_WEB_URL` trong `mobile/eas.json` và thông tin dự án Expo trong `mobile/app.json` thành của bạn.

Build APK Android trên máy chủ Expo: `npx eas-cli build -p android --profile preview`.

## Cấu trúc dự án

```
app/
  (app)/        Các trang: đơn hàng, khách hàng, thực đơn, kho, giao hàng, khuyến mãi, báo cáo, cố vấn, cài đặt
  api/          API backend
  login/        Trang đăng nhập
components/     Thành phần giao diện dùng chung
lib/            Nghiệp vụ: đơn hàng, tích điểm, kho, giao hàng, AI, bảo mật, tài khoản trải nghiệm
db/             Cấu trúc database và tài khoản MySQL ít quyền
scripts/        Khởi tạo database, dữ liệu mẫu, quản lý tài khoản
mobile/         App Expo (Android / iOS)
legacy/         Bản HTML/JS đầu tiên, giữ để tham khảo
proxy.ts        CSP và kiểm tra phiên cho mọi request
```

## Bảo mật

Nếu phát hiện lỗ hổng, vui lòng báo riêng qua GitHub (Security → Report a vulnerability) thay vì mở issue công khai.

---

<div align="center">© MiuNyum</div>
