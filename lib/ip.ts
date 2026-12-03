// Không import 'server-only' để test được bằng tsx --test.

/** IP dùng làm key giới hạn số lần: IPv6 gom theo dải /64 (1 máy/nhà mạng thường cấp cả dải, đổi địa chỉ trong dải
 *  là lách được giới hạn theo IP). IPv4 giữ nguyên. */
export function ipBucket(ip: string): string {
  const s = ip.trim().replace(/^\[|\]$/g, '').split('%')[0];
  if (!s.includes(':')) return s.slice(0, 64);
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(s);
  if (v4) return v4[1];
  const [head, tail] = s.split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const parts = tail === undefined ? h : [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t];
  return parts.slice(0, 4).map((p) => (parseInt(p, 16) || 0).toString(16)).join(':') + '::/64';
}
