import 'server-only';
import { execute } from './db';

export interface AuditEntry { userId?: number | null; username: string; action: string; detail?: unknown; ip: string }

/** Ghi nhật ký thao tác. Lỗi ghi nhật ký không được làm hỏng thao tác chính, nhưng phải hiện trong log máy chủ. */
export async function writeAudit(e: AuditEntry): Promise<void> {
  try {
    const detail = e.detail === undefined ? '' : JSON.stringify(e.detail).slice(0, 8000);
    await execute('INSERT INTO audit_log (user_id, username, action, detail, ip) VALUES (?, ?, ?, ?, ?)',
      [e.userId ?? null, e.username.slice(0, 50), e.action.slice(0, 120), detail, e.ip.slice(0, 64)]);
    // Giữ nhật ký 1 năm
    if (Math.random() < 0.01) await execute('DELETE FROM audit_log WHERE created_at < DATE_SUB(NOW(), INTERVAL 365 DAY) LIMIT 1000');
  } catch (err) {
    console.error('Không ghi được nhật ký:', e.action, err);
  }
}
