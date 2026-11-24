'use client';

import { useRef } from 'react';
import { useRouter } from 'next/navigation';
import { PetCat } from '@/components/cats';
import { Icon } from '@/components/icons';
import { FxToggle, ThemeToggle } from '@/components/shell';
import { api, clearApiCache, useApi, useUi } from '@/components/ui';

export default function SettingsPage() {
  const router = useRouter();
  const { notify, confirm, form } = useUi();
  const me = useApi<{ username: string; name: string }>('/api/auth/me');
  const fileRef = useRef<HTMLInputElement>(null);
  const name = me.data ? me.data.name || me.data.username : '';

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
      text: 'Dữ liệu khách hàng, thực đơn và đơn hàng hiện tại trên máy chủ sẽ bị THAY THẾ bằng dữ liệu trong file. Tiếp tục?',
      confirmText: 'Nhập dữ liệu', danger: true,
    }))) return;
    try {
      const r = await api<{ customers: number; menu: number; orders: number }>('/api/backup', { method: 'POST', json: parsed });
      clearApiCache();
      notify(`Đã nhập ${r.customers} khách, ${r.menu} món, ${r.orders} đơn.`, 'love');
    } catch (e) {
      notify((e as Error).message, 'err');
    }
  };

  return (
    <div className="settings">
      <section className="panel set-account">
        <PetCat coat="ca" pose="sit" size={96} />
        <div><h2>{name || 'Tài khoản'}</h2><p className="sub">{me.data?.username && `Tên đăng nhập: ${me.data.username}`}</p></div>
        <div className="set-actions">
          <button className="btn secondary" onClick={changePassword}><Icon name="key" size={16} />Đổi mật khẩu</button>
          <button className="btn danger" onClick={logout}><Icon name="logout" size={16} />Đăng xuất</button>
        </div>
      </section>
      <section className="panel">
        <h2>Giao diện</h2>
        <div className="set-row"><div><b>Màu nền</b><small>Áp dụng cho máy này</small></div><ThemeToggle /></div>
        <div className="set-row"><div><b>Chuyển động</b><small>Tắt nếu máy chậm hoặc thấy rối mắt</small></div><FxToggle /></div>
      </section>
      <section className="panel">
        <h2>Sao lưu dữ liệu</h2>
        <div className="set-row">
          <div><b>Xuất dữ liệu</b><small>Tải toàn bộ dữ liệu ra file JSON</small></div>
          <a className="btn secondary" href="/api/backup" download><Icon name="download" size={16} />Xuất JSON</a>
        </div>
        <div className="set-row">
          <div><b>Nhập bản sao lưu</b><small>Thay thế khách, thực đơn và đơn hàng hiện có</small></div>
          <button className="btn danger" type="button" onClick={() => fileRef.current?.click()}>Chọn file…</button>
          <input ref={fileRef} type="file" accept=".json,application/json" hidden
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importBackup(f); }} />
        </div>
      </section>
    </div>
  );
}
