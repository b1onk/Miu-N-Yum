import type { NextConfig } from 'next';

const dev = process.env.NODE_ENV !== 'production';

// Content-Security-Policy: chỉ cho tải script/style/ảnh/kết nối từ chính tên miền của app.
// 'unsafe-inline' cho script là bắt buộc vì Next.js chèn script inline khi render;
// app không render HTML do người dùng nhập (React tự escape) nên rủi ro XSS vẫn thấp.
// Dev cần thêm 'unsafe-eval' (React dev tools) và ws: (hot reload).
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://tile.openstreetmap.org", // nền bản đồ trang Giao hàng
  "font-src 'self' data:",
  `connect-src 'self'${dev ? ' ws: wss:' : ''}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'", // chống clickjacking: không trang nào được nhúng app vào iframe
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=(), payment=(), usb=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  ...(dev ? [] : [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }]),
];

const nextConfig: NextConfig = {
  // mysql2 và exceljs chạy ở server, không cần bundle
  serverExternalPackages: ['mysql2', 'exceljs'],
  poweredByHeader: false,
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // Dữ liệu API có thông tin khách (SĐT, địa chỉ) → không cho trình duyệt/CDN lưu cache
      { source: '/api/:path*', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
    ];
  },
};

export default nextConfig;
