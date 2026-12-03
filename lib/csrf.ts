/** Chống CSRF (F-10): request ghi dữ liệu bằng cookie phải đến từ chính trang của app.
 *  Không dựa riêng vào SameSite=Lax: lớp đó mất tác dụng nếu sau này dùng tên miền riêng có subdomain khác,
 *  hoặc đổi cookie sang SameSite=None.
 *  - GET/HEAD/OPTIONS: không đổi dữ liệu → bỏ qua.
 *  - Có header Authorization (Bearer): trình duyệt không tự gửi kèm → không phải CSRF.
 *  - Trình duyệt luôn gửi Origin (và Sec-Fetch-Site) với request ghi khác nguồn → so khớp với host của app.
 *  - Không có cả hai header (script, curl…): không thể là CSRF từ trình duyệt → cho qua. */
export function crossSiteWrite(method: string, headers: Headers, hosts: readonly string[]): string | null {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return null;
  if (/^Bearer\s/i.test(headers.get('authorization') ?? '')) return null;
  const site = headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return `sec-fetch-site=${site}`;
  const origin = headers.get('origin');
  if (origin) {
    let host = '';
    try { host = new URL(origin).host.toLowerCase(); } catch {}
    if (!host || !hosts.some((h) => h.toLowerCase() === host)) return `origin=${origin.slice(0, 100)}`;
  }
  return null;
}
