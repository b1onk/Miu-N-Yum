'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PetCat } from '@/components/cats';
import { Icon } from '@/components/icons';
import { FxToggle, ThemeToggle } from '@/components/shell';
import { api, clearApiCache, dateTimeVi, useApi, useMe, useUi } from '@/components/ui';

interface RestorePoint { id: number; created_by: string; size: number; created_at: string }
interface AuditRow { id: number; username: string; action: string; detail: string; ip: string; created_at: string }

/** Nhật ký thao tác (chỉ chủ quán): ai làm gì, lúc nào; bấm để xem chi tiết, kể cả nội dung đã xoá. */
function AuditLog() {
  const { notify } = useUi();
  const first = useApi<AuditRow[]>('/api/audit');
  const [more, setMore] = useState<AuditRow[]>([]);
  const [end, setEnd] = useState(false);
  const rows = [...(first.data ?? []), ...more];
  const loadMore = async () => {
    try {
      const next = await api<AuditRow[]>(`/api/audit?before=${rows[rows.length - 1].id}`);
      setMore((m) => [...m, ...next]);
      setEnd(next.length < 50);
    } catch (e) {
      notify((e as Error).message, 'err');
    }
  };
  return (
    <details className="panel set-fold">
      <summary><h2>Nhật ký thao tác</h2></summary>
      {first.error && <div className="error-box">{first.error}</div>}
      <div className="audit">
        {rows.map((r) => (
          <details key={r.id}>
            <summary><b>{r.username}</b> {r.action}<small>{dateTimeVi(r.created_at)}{r.ip && ' · ' + r.ip}</small></summary>
            {r.detail && <pre>{r.detail}</pre>}
          </details>
        ))}
      </div>
      {rows.length >= 50 && !end && <button className="btn ghost" type="button" onClick={loadMore}>Xem thêm</button>}
    </details>
  );
}

export default function SettingsPage() {
  const router = useRouter();
  const { notify, confirm, form } = useUi();
  const me = useMe();
  const isOwner = me?.role === 'owner';
  const points = useApi<RestorePoint[]>(isOwner ? '/api/backup/points' : null);
  const fileRef = useRef<HTMLInputElement>(null);
  const name = me ? me.name || me.username : '';

  async function changePassword() {
    const v = await form({
      title: 'Đổi mật khẩu',
      confirmText: 'Lưu mật khẩu',
      fields: [
        { name: 'current', label: 'Mật khẩu hiện tại', type: 'password', required: true },
        { name: 'next', label: 'Mật khẩu mới (tối thiểu 8 ký tự)', type: 'password', required: true },
        { name: 'again', label: 'Nhập lại mật khẩu mới', type: 'password', required: true },
      ],
    });
    if (!v) return;
    if (v.next !== v.again) return notify('Mật khẩu nhập lại không khớp.', 'err');
    try {
      await api('/api/auth/password', { method: 'POST', json: { current: v.current, next: v.next } });
      notify('Đã đổi mật khẩu.');
    } catch (e) {
      notify((e as Error).message, 'err');
    }
  }

  async function logout() {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    clearApiCache();
    router.replace('/login');
    router.refresh();
  }

  const importBackup = async (file: File) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      return notify('File không hợp lệ. Hãy chọn file JSON đã xuất từ app.', 'err');
    }
    if (!(await confirm({
      title: 'Nhập bản sao lưu',
      text: 'Dữ liệu hiện tại trên máy chủ (khách, thực đơn, đơn hàng, và kho, định lượng, feedback nếu file có) sẽ bị THAY THẾ bằng dữ liệu trong file. Hệ thống tự chụp lại dữ liệu hiện tại trước khi thay. Tiếp tục?',
      confirmText: 'Nhập dữ liệu', danger: true,
    }))) return;
    try {
      const r = await api<{ customers: number; menu: number; orders: number }>('/api/backup', { method: 'POST', json: parsed });
      clearApiCache();
      points.reload();
      notify(`Đã nhập ${r.customers} khách, ${r.menu} món, ${r.orders} đơn.`, 'love');
    } catch (e) {
      notify((e as Error).message, 'err');
    }
  };

  return (
    <div className="settings">
      <section className="panel set-account">
        <PetCat coat="ca" pose="sit" size={96} />
        <div><h2>{name || 'Tài khoản'}</h2><p className="sub">{me && `Tên đăng nhập: ${me.username} · ${isOwner ? 'Chủ quán' : 'Nhân viên'}`}</p></div>
        <div className="set-actions">
          <button className="btn secondary" onClick={changePassword}><Icon name="key" size={16} />Đổi mật khẩu</button>
        </div>
      </section>
      <section className="panel">
        <h2>Giao diện</h2>
        <div className="set-row"><div><b>Màu nền</b><small>Áp dụng cho máy này</small></div><ThemeToggle /></div>
        <div className="set-row"><div><b>Chuyển động</b><small>Tắt nếu máy chậm hoặc thấy rối mắt</small></div><FxToggle /></div>
      </section>
      {isOwner && <section className="panel">
        <h2>Sao lưu dữ liệu</h2>
        <div className="set-row">
          <div><b>Xuất dữ liệu</b><small>Tải toàn bộ dữ liệu ra file JSON</small></div>
          <a className="btn secondary" href="/api/backup" download><Icon name="download" size={16} />Xuất JSON</a>
        </div>
        <div className="set-row">
          <div><b>Nhập bản sao lưu</b><small>Thay thế dữ liệu hiện có bằng dữ liệu trong file</small></div>
          <button className="btn danger" type="button" onClick={() => fileRef.current?.click()}>Chọn file…</button>
          <input ref={fileRef} type="file" accept=".json,application/json" hidden
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importBackup(f); }} />
        </div>
        {points.data?.map((p) => (
          <div className="set-row" key={p.id}>
            <div><b>Bản chụp trước khi nhập</b><small>{dateTimeVi(p.created_at)} · {p.created_by} · {Math.max(1, Math.round(p.size / 1024))} KB</small></div>
            <a className="btn ghost" href={`/api/backup?point=${p.id}`} download><Icon name="download" size={16} />Tải về</a>
          </div>
        ))}
      </section>}
      {isOwner && <AuditLog />}
      <button className="btn ghost set-logout" onClick={logout}><Icon name="logout" size={16} />Đăng xuất</button>
    </div>
  );
}
