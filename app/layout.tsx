import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'MiuNyum – Quản lý quán',
  description: 'Sổ tích điểm khách hàng, đơn hàng, nhập kho và báo cáo doanh thu',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
