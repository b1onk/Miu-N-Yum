import type { Metadata, Viewport } from 'next';
import { Inter, Source_Serif_4 } from 'next/font/google';
import { Motion } from '@/components/motion';
import './globals.css';

const inter = Inter({ subsets: ['latin', 'vietnamese'], display: 'swap', variable: '--font' });
const serif = Source_Serif_4({ subsets: ['latin', 'vietnamese'], display: 'swap', variable: '--font-serif' });

const THEME_SCRIPT = `try{var t=localStorage.getItem('theme');if(t!=='light'&&t!=='dark')t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.dataset.theme=t}catch(e){}`;

export const metadata: Metadata = {
  title: 'MiuNyum – Quản lý quán',
  description: 'Sổ tích điểm khách hàng, đơn hàng, nhập kho và báo cáo doanh thu',
  // iOS: "Thêm vào MH chính" → mở toàn màn hình như app, tên hiện dưới icon là "MiuNyum"
  // (icon lấy từ app/apple-icon.png, manifest từ app/manifest.ts)
  appleWebApp: { capable: true, title: 'MiuNyum', statusBarStyle: 'default' },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f6f5f1' },
    { media: '(prefers-color-scheme: dark)', color: '#151513' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" className={`${inter.variable} ${serif.variable}`} suppressHydrationWarning>
      <head>
        {/* Đặt theme trước khi vẽ trang để không nháy sáng khi đang ở chế độ tối */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}<Motion /></body>
    </html>
  );
}
