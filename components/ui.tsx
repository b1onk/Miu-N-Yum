'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

/* ---------- Tiện ích ---------- */
const moneyFmt = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 });
export const money = (n: number | null | undefined) => moneyFmt.format(Number(n) || 0);
export const numberVi = (n: number) => new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 }).format(n);
export const dateVi = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');
export const dateTimeVi = (s: string) => {
  const [d, t = ''] = s.split(' ');
  return `${t.slice(0, 5)} · ${dateVi(d)}`;
};
export function todayIso(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}
export function monthStartIso(): string {
  return todayIso().slice(0, 8) + '01';
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** fetch JSON tới API; hết phiên thì quay về trang đăng nhập. */
export async function api<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(url, {
    ...rest,
    headers: json !== undefined ? { 'Content-Type': 'application/json', ...rest.headers } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
    cache: 'no-store',
  });
  if (res.status === 401 && !url.startsWith('/api/auth/login')) {
    window.location.href = '/login?next=' + encodeURIComponent(window.location.pathname);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(res.status, (data as { error?: string }).error || 'Có lỗi xảy ra.');
  return data as T;
}

/* ---------- Toast + hộp thoại ---------- */
interface Field { name: string; label: string; type?: 'text' | 'number' | 'password'; value?: string | number; placeholder?: string; min?: number; step?: number | 'any'; required?: boolean }
interface DialogOpts { title: string; text?: string; confirmText?: string; cancelText?: string; danger?: boolean; fields?: Field[] }
type DialogState = DialogOpts & { resolve: (v: Record<string, string> | null) => void };

interface UiCtx {
  notify: (msg: string) => void;
  confirm: (opts: DialogOpts) => Promise<boolean>;
  form: (opts: DialogOpts & { fields: Field[] }) => Promise<Record<string, string> | null>;
}
const Ctx = createContext<UiCtx | null>(null);

export function useUi(): UiCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useUi must be used inside <UiProvider>');
  return c;
}

export function UiProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState('');
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(''), 3000);
  }, []);
  const form = useCallback(
    (opts: DialogOpts) => new Promise<Record<string, string> | null>((resolve) => setDialog({ ...opts, resolve })),
    []);
  const confirm = useCallback(async (opts: DialogOpts) => (await form(opts)) !== null, [form]);

  return (
    <Ctx.Provider value={{ notify, confirm, form }}>
      {children}
      {toast && <div className="toast" role="status">{toast}</div>}
      {dialog && <Dialog key={dialog.title + dialog.text} state={dialog} close={() => setDialog(null)} />}
    </Ctx.Provider>
  );
}

function Dialog({ state, close }: { state: DialogState; close: () => void }) {
  const [values, setValues] = useState<Record<string, string>>(
    () => Object.fromEntries((state.fields ?? []).map((f) => [f.name, f.value == null ? '' : String(f.value)])));
  const done = (v: Record<string, string> | null) => { state.resolve(v); close(); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { state.resolve(null); close(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, close]);

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && done(null)}>
      <form className="modal" role="dialog" aria-modal="true" aria-labelledby="dlg-title"
        onSubmit={(e) => { e.preventDefault(); done(values); }}>
        <h2 id="dlg-title">{state.title}</h2>
        {state.text && <p>{state.text}</p>}
        {state.fields?.map((f, i) => (
          <div className="field" key={f.name}>
            <label htmlFor={'dlg-' + f.name}>{f.label}</label>
            <input id={'dlg-' + f.name} type={f.type ?? 'text'} value={values[f.name]} placeholder={f.placeholder}
              min={f.min} step={f.step} required={f.required} autoFocus={i === 0}
              onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))} />
          </div>
        ))}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={() => done(null)}>{state.cancelText ?? 'Huỷ'}</button>
          <button type="submit" className={'btn ' + (state.danger ? 'danger-solid' : 'primary')} autoFocus={!state.fields?.length}>
            {state.confirmText ?? 'Đồng ý'}
          </button>
        </div>
      </form>
    </div>
  );
}

export function Empty({ icon, title, hint }: { icon: string; title: string; hint?: string }) {
  return (
    <div className="empty">
      <div style={{ fontSize: 30, marginBottom: 8 }}>{icon}</div>
      <strong>{title}</strong>
      {hint && <div style={{ fontSize: 13, marginTop: 6 }}>{hint}</div>}
    </div>
  );
}

/* ---------- Cache dữ liệu phía trình duyệt ----------
 * Quay lại trang đã xem thì hiện ngay dữ liệu cũ, đồng thời tải lại ngầm (stale-while-revalidate).
 * Các lời gọi trùng URL đang chạy dùng chung 1 request. */
const cache = new Map<string, unknown>();
const inflight = new Map<string, Promise<unknown>>();

function load<T>(url: string): Promise<T> {
  let p = inflight.get(url) as Promise<T> | undefined;
  if (!p) {
    p = api<T>(url)
      .then((d) => { cache.set(url, d); return d; })
      .finally(() => inflight.delete(url));
    inflight.set(url, p);
  }
  return p;
}

/** Xoá cache (khi đăng xuất) để tài khoản khác không thấy dữ liệu cũ. */
export function clearApiCache() {
  cache.clear();
}

/** true sau khi đã chạy ở trình duyệt. Dùng cho phần phụ thuộc ngày hôm nay, vì trang được prerender lúc build. */
export function useMounted(): boolean {
  const [m, setM] = useState(false);
  useEffect(() => setM(true), []);
  return m;
}

/** Tải trước dữ liệu (vd. khi rê chuột lên tab) để lúc mở trang có sẵn. */
export function prefetchApi(url: string) {
  if (!cache.has(url)) load(url).catch(() => {});
}

/** Tải dữ liệu từ API, kèm hàm reload. */
export function useApi<T>(url: string | null) {
  const [data, setData] = useState<T | null>(() => (url ? (cache.get(url) as T | undefined) ?? null : null));
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    if (!url) return;
    setLoading(true);
    try {
      setData(await load<T>(url));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [url]);
  useEffect(() => {
    // Đổi URL (vd. tìm kiếm, đổi ngày): hiện ngay kết quả đã cache nếu có
    if (url && cache.has(url)) setData(cache.get(url) as T);
    reload();
  }, [url, reload]);
  return { data, error, loading, reload, setData };
}
