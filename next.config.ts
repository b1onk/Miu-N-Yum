import type { NextConfig } from 'next';

const dev = process.env.NODE_ENV !== 'production';

// Content-Security-Policy đặt trong proxy.ts (cần nonce mới cho mỗi request).
const securityHeaders = [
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
  // Nút "Trải nghiệm" tạo database tạm từ db/schema.sql → phải đóng gói file này cùng function trên Netlify
  outputFileTracingIncludes: { '/api/auth/guest': ['./db/schema.sql'] },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // Dữ liệu API có thông tin khách (SĐT, địa chỉ) → không cho trình duyệt/CDN lưu cache
      { source: '/api/:path*', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
    ];
  },
};

export default nextConfig;
