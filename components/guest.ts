/* Tài khoản trải nghiệm — phía trình duyệt (xem lib/guest ở máy chủ).
 *  - Toàn bộ dữ liệu của khách nằm trong localStorage (khoá miu_guest_db, chuỗi nén do máy chủ tạo).
 *  - Mọi lời gọi /api/... của tab khách đi qua POST /api/guest kèm dữ liệu đó; có thay đổi thì lưu bản mới.
 *  - Tab khách được đánh dấu bằng sessionStorage (mất khi đóng tab). Mở lại / tab khác không có dấu
 *    → máy chủ từ chối (401) → về trang đăng nhập → xoá sạch localStorage. */

const TAB = 'miu_guest_tab';
const DB = 'miu_guest_db';
const VER = 'miu_guest_ver';

const safe = <T,>(fn: () => T, fallback: T): T => { try { return fn(); } catch { return fallback; } };

export const isGuestTab = () => safe(() => sessionStorage.getItem(TAB) === '1', false);

/** Còn dấu vết phiên khách (tab khách hoặc dữ liệu khách) trên trình duyệt này. */
export const hasGuestTraces = () => isGuestTab() || safe(() => localStorage.getItem(DB) !== null, false);

/** Vừa đăng nhập bằng tài khoản trải nghiệm: bắt đầu với dữ liệu mẫu mới. */
export function startGuestTab() {
  safe(() => {
    localStorage.removeItem(DB);
    localStorage.removeItem(VER);
    sessionStorage.setItem(TAB, '1');
  }, undefined);
}

/** Kết thúc phiên khách: xoá TẤT CẢ dữ liệu localStorage / sessionStorage của trang. */
export function endGuest() {
  safe(() => { localStorage.clear(); sessionStorage.clear(); }, undefined);
}

/** Đường dẫn API nào của tab khách phải đi qua /api/guest. */
export const guestPath = (url: string) =>
  url.startsWith('/api/') && !/^\/api\/(guest|auth\/login|auth\/logout)(\/|\?|$)/.test(url);

const version = () => safe(() => Number(localStorage.getItem(VER)) || 0, 0);

function save(db: string, seenVersion: number, write: boolean) {
  // Lệnh đọc (GET) cũng có thể đổi dữ liệu (nhật ký, cache địa chỉ) — chỉ lưu nếu chưa có lệnh ghi nào chen vào
  if (!write && version() !== seenVersion) return;
  try {
    localStorage.setItem(DB, db);
    localStorage.setItem(VER, String(version() + 1));
  } catch (e) {
    console.warn('Không lưu được dữ liệu trải nghiệm vào localStorage:', e);
  }
}

async function tunnel(meta: object, body: Blob | null, write: boolean, signal?: AbortSignal | null): Promise<Response> {
  const seen = version();
  const fd = new FormData();
  fd.set('meta', JSON.stringify(meta));
  const db = safe(() => localStorage.getItem(DB), null);
  if (db) fd.set('db', db);
  if (body) fd.set('body', body);
  const res = await fetch('/api/guest', { method: 'POST', body: fd, cache: 'no-store', signal: signal ?? undefined });
  if (!res.ok || !res.headers.get('content-type')?.includes('multipart/form-data')) return res;
  const out = await res.formData();
  const next = out.get('db');
  if (typeof next === 'string' && next) save(next, seen, write);
  const status = Number(out.get('status')) || 500;
  const headers = safe(() => JSON.parse(String(out.get('headers') || '{}')) as Record<string, string>, {});
  const b = out.get('body');
  return new Response(status === 204 || status === 304 ? null : (b as Blob | null), { status, headers });
}

let init: Promise<unknown> | null = null;
/** Lần đầu: nhờ máy chủ tạo dữ liệu mẫu (1 lần, các request song song dùng chung). */
function ensureDb(): Promise<unknown> {
  if (safe(() => localStorage.getItem(DB), null)) return Promise.resolve();
  init ??= tunnel({ init: true }, null, true).finally(() => { init = null; });
  return init;
}

async function toBlob(init: RequestInit): Promise<Blob | null> {
  const b = init.body;
  if (b == null) return null;
  if (b instanceof Blob) return b;
  if (typeof b === 'string') {
    const type = new Headers(init.headers).get('content-type') || 'text/plain;charset=UTF-8';
    return new Blob([b], { type });
  }
  return new Response(b as BodyInit).blob(); // FormData, URLSearchParams… (giữ nguyên content-type kèm boundary)
}

// Lệnh ghi chạy lần lượt: lệnh sau luôn dựa trên dữ liệu đã có kết quả của lệnh trước
let writes: Promise<unknown> = Promise.resolve();

/** fetch() thay thế cho tab khách. */
export async function guestFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const method = (init.method || 'GET').toUpperCase();
  const body = await toBlob(init);
  await ensureDb();
  const run = () => tunnel({ method, url }, body, method !== 'GET', init.signal);
  if (method === 'GET') return run();
  const p = writes.then(run, run);
  writes = p.catch(() => {});
  return p;
}

/** Link tải file (Xuất Excel, Xuất JSON…) trong tab khách: tải qua /api/guest rồi lưu file. */
export function installGuestDownloads(): () => void {
  const onClick = async (e: MouseEvent) => {
    const a = (e.target as Element | null)?.closest?.('a[href^="/api/"]') as HTMLAnchorElement | null;
    if (!a || !isGuestTab() || e.defaultPrevented) return;
    const href = a.getAttribute('href')!;
    if (!guestPath(href)) return;
    e.preventDefault();
    try {
      const res = await guestFetch(href);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error((data as { error?: string }).error || 'Không tải được file.');
      }
      const blob = await res.blob();
      const cd = res.headers.get('content-disposition') || '';
      const name = /filename\*=UTF-8''([^;]+)/i.exec(cd)?.[1] ?? /filename="?([^";]+)"?/i.exec(cd)?.[1];
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = name ? decodeURIComponent(name) : a.getAttribute('download') || 'miunyum';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    } catch (err) {
      alert((err as Error).message);
    }
  };
  document.addEventListener('click', onClick, true);
  return () => document.removeEventListener('click', onClick, true);
}
