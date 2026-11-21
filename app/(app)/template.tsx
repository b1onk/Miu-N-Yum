// template.tsx được dựng lại mỗi lần chuyển trang (khác layout.tsx), nên hiệu ứng vào trang chạy lại mỗi lần.
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="page-enter">{children}</div>;
}
