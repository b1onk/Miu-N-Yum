'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Cat, burst, motionOff, type Coat, type Mood, type Pose } from './cats';
import { Icon, type IconName } from './icons';
import { clearDraft } from './order-draft';
import { guestFetch, guestPath, isGuestTab } from './guest';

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
  const req: RequestInit = {
    ...rest,
    headers: json !== undefined ? { 'Content-Type': 'application/json', ...rest.headers } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
    cache: 'no-store',
  };
  // Tab của tài khoản trải nghiệm: dữ liệu ở localStorage, đi qua /api/guest (components/guest.ts)
  const res = isGuestTab() && guestPath(url) ? await guestFetch(url, req) : await fetch(url, req);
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

/** err: mèo buồn · love: mèo vui + bắn dấu chân (lưu đơn, đổi quà…) */
export type NoteKind = 'ok' | 'err' | 'love';
interface UiCtx {
  notify: (msg: string, kind?: NoteKind) => void;
  confirm: (opts: DialogOpts) => Promise<boolean>;
  form: (opts: DialogOpts & { fields: Field[] }) => Promise<Record<string, string> | null>;
}
const Ctx = createContext<UiCtx | null>(null);

export function useUi(): UiCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useUi must be used inside <UiProvider>');
  return c;
}

const MOOD: Record<NoteKind, Mood> = { ok: 'happy', err: 'sad', love: 'love' };
let noteSeq = 0;

export function UiProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ id: number; msg: string; kind: NoteKind; out?: boolean } | null>(null);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const notify = useCallback((msg: string, kind: NoteKind = 'ok') => {
    timers.current.forEach(clearTimeout);
    setToast({ id: ++noteSeq, msg, kind });
    if (kind === 'love') burst(innerWidth / 2, innerHeight - 110);
    timers.current = [
      setTimeout(() => setToast((t) => t && { ...t, out: true }), 3200),
      setTimeout(() => setToast(null), 3400),
    ];
  }, []);
  const form = useCallback(
    (opts: DialogOpts) => new Promise<Record<string, string> | null>((resolve) => setDialog({ ...opts, resolve })),
    []);
  const confirm = useCallback(async (opts: DialogOpts) => (await form(opts)) !== null, [form]);

  return (
    <Ctx.Provider value={{ notify, confirm, form }}>
      {children}
      {toast && (
        <div key={toast.id} className={'toast ' + toast.kind + (toast.out ? ' out' : '')} role="status">
          <Cat pose="head" coat={toast.kind === 'err' ? 'moi' : 'cam'} mood={MOOD[toast.kind]} size={44} />
          <span>{toast.msg}</span>
        </div>
      )}
      {dialog && <Dialog key={dialog.title + dialog.text} state={dialog} close={() => setDialog(null)} />}
    </Ctx.Provider>
  );
}

/** Đóng có hiệu ứng: gắn class .closing rồi mới gỡ khỏi trang. Esc chỉ đóng hộp thoại trên cùng. */
function useOverlay(done: () => void) {
  const back = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState(false);
  const started = useRef(false);
  const cb = useRef(done);
  cb.current = done;
  const leave = useCallback((after?: () => void) => {
    if (started.current) return;
    started.current = true;
    setClosing(true);
    setTimeout(() => (after ?? cb.current)(), motionOff() ? 0 : 160);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const all = document.querySelectorAll('.modal-back');
      if (all[all.length - 1] === back.current) leave();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [leave]);
  // Trả focus về chỗ cũ khi đóng
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    return () => { if (prev?.isConnected) prev.focus({ preventScroll: true }); };
  }, []);
  return { back, closing, leave };
}

/** Hộp thoại nội dung tự do (bottom sheet trên điện thoại). children nhận hàm đóng. */
export function Modal({ title, sub, onClose, children, wide = true }: {
  title: string; sub?: string; onClose: () => void; wide?: boolean; children: (close: () => void) => ReactNode;
}) {
  const { back, closing, leave } = useOverlay(onClose);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!panel.current?.contains(document.activeElement)) panel.current?.focus({ preventScroll: true }); }, []);
  return createPortal(
    <div ref={back} className={'modal-back' + (closing ? ' closing' : '')} onMouseDown={(e) => e.target === e.currentTarget && leave()}>
      <div ref={panel} className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Đóng" onClick={() => leave()}><Icon name="x" /></button>
        </div>
        {sub && <p>{sub}</p>}
        {children(() => leave())}
      </div>
    </div>, document.body);
}

function Dialog({ state, close }: { state: DialogState; close: () => void }) {
  const [values, setValues] = useState<Record<string, string>>(
    () => Object.fromEntries((state.fields ?? []).map((f) => [f.name, f.value == null ? '' : String(f.value)])));
  const finish = (v: Record<string, string> | null) => { state.resolve(v); close(); };
  const { back, closing, leave } = useOverlay(() => finish(null));

  return createPortal(
    <div ref={back} className={'modal-back' + (closing ? ' closing' : '')} onMouseDown={(e) => e.target === e.currentTarget && leave()}>
      <form className="modal" role="dialog" aria-modal="true" aria-labelledby="dlg-title"
        onSubmit={(e) => { e.preventDefault(); leave(() => finish(values)); }}>
        <div className="modal-cat"><Cat pose="peek" coat={state.danger ? 'moi' : 'ca'} mood={state.danger ? 'sad' : 'happy'} size={76} sticker={false} /></div>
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
          <button type="button" className="btn ghost" onClick={() => leave()}>{state.cancelText ?? 'Huỷ'}</button>
          <button type="submit" className={'btn ' + (state.danger ? 'danger-solid' : 'primary')} autoFocus={!state.fields?.length}>
            {state.confirmText ?? 'Đồng ý'}
          </button>
        </div>
      </form>
    </div>, document.body);
}

/** Khung trống kèm mèo. icon="⏳" hoặc tiêu đề "Đang…" = đang tải (mèo đang ăn). */
export function Empty({ icon, title, hint, coat, pose, children }: { icon?: string; title: string; hint?: string; coat?: Coat; pose?: Pose; children?: ReactNode }) {
  const loading = icon === '⏳' || title.startsWith('Đang ');
  return (
    <div className={'empty' + (loading ? ' loading' : '')} role={loading ? 'status' : undefined}>
      <span className="empty-art"><Cat pose={pose ?? (loading ? 'eat' : 'sleep')} coat={coat ?? (loading ? 'moi' : 'cam')} size={loading ? 92 : 112} /></span>
      <strong>{title}</strong>
      {hint && <div className="empty-hint">{hint}</div>}
      {children}
    </div>
  );
}

/** Nút ⋯ chứa các thao tác phụ của một dòng. */
export function MoreMenu({ label, items }: { label: string; items: { label: string; icon?: IconName; danger?: boolean; owner?: boolean; onClick: () => void }[] }) {
  const isOwner = useIsOwner();
  const shown = items.filter((i) => isOwner || !i.owner);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const open = pos !== null;

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector('button')?.focus({ preventScroll: true });
    const close = () => setPos(null);
    const outside = (e: Event) => { if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { close(); btn.current?.focus(); }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const all = [...(menu.current?.querySelectorAll('button') ?? [])];
      const i = all.indexOf(document.activeElement as HTMLButtonElement);
      all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', key);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const toggle = () => {
    if (open) return setPos(null);
    const r = btn.current!.getBoundingClientRect();
    const h = shown.length * 44 + 12;
    setPos({ top: r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4, right: document.documentElement.clientWidth - r.right });
  };
  if (!shown.length) return null;
  return (
    <>
      <button ref={btn} type="button" className="icon-btn more-btn" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={toggle}><Icon name="more" strokeWidth={3} /></button>
      {pos && createPortal(
        <div ref={menu} className="pop-menu" role="menu" style={pos}>
          {shown.map((it) => (
            <button key={it.label} type="button" role="menuitem" className={it.danger ? 'danger' : undefined} onClick={() => { setPos(null); it.onClick(); }}>
              {it.icon && <Icon name={it.icon} size={16} />}{it.label}
            </button>
          ))}
        </div>, document.body)}
    </>
  );
}

/** Nhóm nút lọc danh sách, kèm số lượng. */
export function FilterChips<K extends string>({ value, onChange, options, label }: {
  value: K; onChange: (k: K) => void; label: string; options: { key: K; label: string; count?: number }[];
}) {
  return (
    <div className="pills" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.key} type="button" aria-pressed={value === o.key} onClick={() => onChange(o.key)}>
          {o.label}{o.count !== undefined && <span className="pill-n">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Đọc tham số trên URL một lần lúc mở trang (vd. /customers?filter=ready). */
export function useOpenParams(fn: (p: URLSearchParams) => void) {
  const ref = useRef(fn);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (!p.size) return;
    ref.current(p);
    // Bỏ tham số để tải lại trang không mở lại hộp thoại
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }, []);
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
  clearDraft();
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

/* ---------- Tài khoản đang đăng nhập ---------- */
export interface Me { username: string; name: string; role: 'owner' | 'staff'; guest?: boolean }
export const useMe = () => useApi<Me>('/api/auth/me').data;
/** Ẩn nút chỉ dành cho chủ quán. Máy chủ vẫn tự kiểm tra quyền; đây chỉ là giao diện. */
export const useIsOwner = () => useMe()?.role === 'owner';
