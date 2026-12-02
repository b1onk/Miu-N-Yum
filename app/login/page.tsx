'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Cat } from '@/components/cats';
import { api } from '@/components/ui';
import { endGuest, hasGuestTraces, startGuestTab } from '@/components/guest';

/** Chỉ cho chuyển tới trang trong cùng tên miền.
 *  Kiểm tra bằng URL thật thay vì so chuỗi: "/\evil.com" hay "/<tab>/evil.com" đều bị trình duyệt hiểu là //evil.com. */
function safeNext(next: string | null): string {
  if (!next) return '/';
  try {
    const u = new URL(next, window.location.origin);
    if (u.origin !== window.location.origin) return '/';
    return u.pathname + u.search + u.hash;
  } catch {
    return '/';
  }
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [shy, setShy] = useState(false); // đang gõ mật khẩu: mèo che mắt
  const [busy, setBusy] = useState(false);

  // Về tới trang đăng nhập = phiên trải nghiệm (nếu có) đã kết thúc: đóng tab, hết hạn, mở tab khác…
  // → đăng xuất hẳn và xoá sạch dữ liệu trên trình duyệt
  useEffect(() => {
    if (!hasGuestTraces()) return;
    endGuest();
    fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api<{ guest?: boolean }>('/api/auth/login', { method: 'POST', json: { username, password } });
      if (r.guest) startGuestTab();
      router.replace(safeNext(params.get('next')));
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="login-card" onSubmit={submit}>
      <div className="login-cats">
        <Cat coat="den" pose={shy ? 'hide' : 'sit'} size={88} />
        <Cat coat="cam" pose={shy ? 'hide' : 'wave'} mood={error && !shy ? 'sad' : 'happy'} size={112} />
        <Cat coat="ca" pose={shy ? 'hide' : 'sit'} size={88} />
      </div>
      <h1>MiuNyum</h1>
      <p className="sub">Sổ quản lý quán</p>
      {error && <div className="error-box">{error}</div>}
      <div className="field">
        <label htmlFor="username">Tên đăng nhập</label>
        <input id="username" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus />
      </div>
      <div className="field">
        <label htmlFor="password">Mật khẩu</label>
        <input id="password" type="password" autoComplete="current-password" onFocus={() => setShy(true)} onBlur={() => setShy(false)} value={password} onChange={(e) => setPassword(e.target.value)} required />
      </div>
      <button className="btn primary full big" disabled={busy}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'}</button>
      <p className="footnote">Tài khoản do quản trị viên cấp. Liên hệ chủ quán nếu bạn chưa có tài khoản.</p>
    </form>
  );
}

export default function LoginPage() {
  return (
    <main className="login-page">
      <Suspense><LoginForm /></Suspense>
    </main>
  );
}
