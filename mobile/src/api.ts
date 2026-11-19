import { useCallback, useEffect, useState } from 'react';

// Địa chỉ máy chủ Next.js (web MiuNyum). Đặt trong mobile/.env: EXPO_PUBLIC_API_URL=https://ten-mien-cua-ban
// Chạy local trên điện thoại thật: dùng IP LAN của máy tính, ví dụ http://192.168.1.10:3000
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000').replace(/\/+$/, '');

let token: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function setToken(t: string | null) { token = t; }
export function setUnauthorizedHandler(fn: (() => void) | null) { onUnauthorized = fn; }

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Gọi API JSON của backend, tự gắn token đăng nhập. */
export async function api<T = unknown>(path: string, init: { method?: string; json?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (init.json !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method: init.method ?? 'GET',
      headers,
      body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
    });
  } catch {
    throw new HttpError(0, `Không kết nối được máy chủ (${API_URL}). Kiểm tra mạng và EXPO_PUBLIC_API_URL.`);
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith('/api/auth/login')) onUnauthorized?.();
  if (!res.ok) throw new HttpError(res.status, (data as { error?: string }).error || 'Có lỗi xảy ra.');
  return data as T;
}

/** Tải dữ liệu từ API, kèm hàm reload (dùng cho kéo để làm mới). */
export function useApi<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api<T>(path));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [path]);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, loading, reload };
}
