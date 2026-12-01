import type { Metadata, Viewport } from 'next';
import { Baloo_2, Nunito } from 'next/font/google';
import Script from 'next/script';
import { Motion } from '@/components/motion';
import './globals.css';
import './miu.css';

const body = Nunito({ subsets: ['latin', 'vietnamese'], display: 'swap', variable: '--font' });
const round = Baloo_2({ subsets: ['latin', 'vietnamese'], display: 'swap', variable: '--font-round' });

const THEME_SCRIPT = `try{var t=localStorage.getItem('theme');if(t!=='light'&&t!=='dark')t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.dataset.theme=t;if(localStorage.getItem('fx')==='off')document.documentElement.dataset.fx='off'}catch(e){}`;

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
    { media: '(prefers-color-scheme: light)', color: '#fbf8ea' },
    { media: '(prefers-color-scheme: dark)', color: '#1b1714' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" className={`${body.variable} ${round.variable}`} suppressHydrationWarning>
      <body>
        {/* Đặt theme trước khi vẽ trang để không nháy sáng khi đang ở chế độ tối.
            Dùng next/script (beforeInteractive) thay cho <script> thô để React không cảnh báo. */}
        <Script id="theme-init" strategy="beforeInteractive">{THEME_SCRIPT}</Script>
        {children}
        <Motion />
      </body>
    </html>
  );
}
