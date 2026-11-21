import type { MetadataRoute } from 'next';

// Cho phép "Thêm vào Màn hình chính" (iOS) / "Cài đặt ứng dụng" (Android) mở như 1 app riêng, không có thanh địa chỉ.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Miu N' Yum – Quản lý quán",
    short_name: 'MiuNyum',
    description: 'Sổ tích điểm khách hàng, đơn hàng, nhập kho và báo cáo doanh thu',
    lang: 'vi',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#faf9e5',
    theme_color: '#faf9e5',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
