import 'server-only';
import { execute } from './db';

export interface AuditEntry { userId?: number | null; username: string; action: string; detail?: unknown; ip: string }

/** Ghi nhật ký thao tác. Lỗi ghi nhật ký không được làm hỏng thao tác chính, nhưng phải hiện trong log máy chủ. */
export async function writeAudit(e: AuditEntry): Promise<void> {
  try {
    const detail = e.detail === undefined ? '' : JSON.stringify(e.detail).slice(0, 8000);
    await execute('INSERT INTO audit_log (user_id, username, action, detail, ip) VALUES (?, ?, ?, ?, ?)',
      [e.userId ?? null, e.username.slice(0, 50), e.action.slice(0, 120), detail, e.ip.slice(0, 64)]);
    // Giữ nhật ký 1 năm. SĐT/địa chỉ (của bản ghi đã xoá/sửa) chỉ giữ đầy đủ 90 ngày, sau đó che đi (I-05:
    // dữ liệu cá nhân không giữ lâu hơn mức cần để tra lại thao tác nhầm).
    if (Math.random() < 0.01) {
      await execute('DELETE FROM audit_log WHERE created_at < DATE_SUB(NOW(), INTERVAL 365 DAY) LIMIT 1000');
      await maskOldPersonalData().catch((err) => console.error('Không che được dữ liệu cá nhân trong nhật ký:', err));
    }
  } catch (err) {
    console.error('Không ghi được nhật ký:', e.action, err);
  }
}

const PII_KEYS = ['phone', 'address'];
const PII_DAYS = 90;

/** Thay giá trị "phone"/"address" trong chi tiết nhật ký cũ hơn PII_DAYS ngày bằng "***". */
export async function maskOldPersonalData(): Promise<void> {
  for (const k of PII_KEYS) {
    const value = String.raw`"(?:[^"\\]|\\.)+"`; // chuỗi JSON khác rỗng (kể cả có \" bên trong)
    await execute(
      `UPDATE audit_log SET detail = REGEXP_REPLACE(detail, ?, ?)
        WHERE created_at < DATE_SUB(NOW(), INTERVAL ${PII_DAYS} DAY) AND detail REGEXP ? LIMIT 2000`,
      [`"${k}":${value}`, `"${k}":"***"`, `"${k}":"(?:[^*"]|[*][^*"])`]);
  }
}
