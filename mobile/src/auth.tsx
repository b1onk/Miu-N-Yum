import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import * as SecureStore from 'expo-secure-store';
import { api, setToken, setUnauthorizedHandler } from './api';
import type { User } from './types';

const TOKEN_KEY = 'miu_session';

interface AuthCtx {
  user: User | null;
  ready: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}
const Ctx = createContext<AuthCtx | null>(null);

export function useAuth(): AuthCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth must be used inside <AuthProvider>');
  return c;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  const logout = useCallback(async () => {
    setToken(null);
    setUser(null);
    await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
  }, []);

  // Token hết hạn / tài khoản bị xoá → quay về màn đăng nhập
  useEffect(() => {
    setUnauthorizedHandler(() => { logout(); });
    return () => setUnauthorizedHandler(null);
  }, [logout]);

  // Khôi phục phiên đã lưu khi mở app
  useEffect(() => {
    (async () => {
      try {
        const saved = await SecureStore.getItemAsync(TOKEN_KEY);
        if (saved) {
          setToken(saved);
          setUser(await api<User>('/api/auth/me'));
        }
      } catch {
        // Mất mạng thì vẫn giữ token, nhưng chưa có thông tin user → hiện màn đăng nhập
        setToken(null);
      } finally {
        setReady(true);
      }
    })();
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const r = await api<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      json: { username, password, client: 'mobile' },
    });
    if (!r.token) throw new Error('Máy chủ chưa hỗ trợ đăng nhập từ app. Hãy cập nhật bản web mới nhất.');
    setToken(r.token);
    await SecureStore.setItemAsync(TOKEN_KEY, r.token);
    setUser(r.user);
  }, []);

  return <Ctx.Provider value={{ user, ready, login, logout }}>{children}</Ctx.Provider>;
}
