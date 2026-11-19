import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';

const inter = Inter({ subsets: ['latin', 'vietnamese'], display: 'swap', variable: '--font' });

export const metadata: Metadata = {
  title: 'MiuNyum – Quản lý quán',
  description: 'Sổ tích điểm khách hàng, đơn hàng, nhập kho và báo cáo doanh thu',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" className={inter.variable}>
      <body>{children}</body>
    </html>
  );
}
