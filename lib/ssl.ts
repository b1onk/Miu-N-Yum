// Cấu hình SSL cho MySQL cloud, dùng chung cho app và scripts.
// DB_SSL=1 bật SSL. DB_SSL_CA (tuỳ chọn) = nội dung file CA (PEM) cho nhà cung cấp dùng CA riêng như Aiven.
export function sslConfig() {
  if (process.env.DB_SSL !== '1') return undefined;
  const ca = process.env.DB_SSL_CA?.replace(/\\n/g, '\n').trim();
  return { rejectUnauthorized: true, minVersion: 'TLSv1.2', ...(ca ? { ca } : {}) };
}

/** Database nằm trên chính máy này? (dùng để cảnh báo / chặn chạy nhầm lên database thật) */
export function isLocalDb(): boolean {
  return ['127.0.0.1', 'localhost', '::1'].includes(process.env.DB_HOST || '127.0.0.1');
}
