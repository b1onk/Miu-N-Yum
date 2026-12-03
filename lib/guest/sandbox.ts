import { gunzipSync, gzipSync } from 'node:zlib';
import type { DatabaseSync } from 'node:sqlite';
import { sandboxSchema, SANDBOX_TABLES } from './schema';

/* =====================================================================
 * Database tạm cho tài khoản trải nghiệm.
 *
 * Dữ liệu của khách nằm trong localStorage trên trình duyệt (chuỗi JSON nén gzip, base64).
 * Mỗi request: trình duyệt gửi kèm chuỗi đó → máy chủ dựng SQLite trong RAM → chạy đúng route handler
 * như tài khoản thật (query() trong lib/db.ts tự chuyển sang đây) → có thay đổi thì trả chuỗi mới về.
 * Database MySQL thật không bị đọc hay ghi dữ liệu quán.
 *
 * Câu SQL viết cho MySQL được dịch sang SQLite: chỉ phần app đang dùng (DATE_ADD/INTERVAL, DATE_FORMAT,
 * IF, GREATEST, ON DUPLICATE KEY UPDATE, FOR UPDATE…). Thêm câu SQL dùng hàm MySQL mới thì kiểm tra
 * lại bằng lib/guest/sandbox.test.ts.
 * ===================================================================== */

export type Row = Record<string, unknown>;
export interface Header { insertId: number; affectedRows: number; changedRows: number; warningStatus: number; fieldCount: number }

const SNAPSHOT_VERSION = 1;
/** Giới hạn chuỗi gửi lên (base64), kích thước sau giải nén và tổng số dòng: chặn file nén "bom".
 *  Dữ liệu mẫu ≈ 112 KB base64 / 500 KB JSON / 6.300 dòng; dữ liệu lặp lại nén được hàng trăm lần nên phải giới hạn
 *  cả số dòng, không chỉ dung lượng gửi lên (114 KB nén từng bung ra 2 triệu dòng, tốn 16 s và 1,3 GB RAM). */
export const MAX_SNAPSHOT_CHARS = 1024 * 1024;
const MAX_JSON_BYTES = 8 * 1024 * 1024;
export const MAX_SNAPSHOT_ROWS = 40_000;

/* ---------- Giờ địa phương (DB_TIMEZONE) ---------- */
export function tzOffsetMin(): number {
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(process.env.DB_TIMEZONE || '+07:00');
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 420;
}
const fmt = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');
const localNow = () => fmt(new Date(Date.now() + tzOffsetMin() * 60_000));

/** 'YYYY-MM-DD[ HH:MM:SS]' → Date (đọc bằng hàm UTC). */
function parseDt(v: unknown): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(String(v ?? ''));
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)));
}
const isDateOnly = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v));

/** DATE_ADD(x, INTERVAL n unit) theo cách MySQL: cộng tháng thì kẹp về ngày cuối tháng; vào là ngày thì ra ngày. */
export function dateAdd(v: unknown, n: unknown, unit: unknown): string | null {
  const d = parseDt(v);
  const k = Number(n);
  if (!d || !Number.isFinite(k)) return null;
  const u = String(unit).toUpperCase();
  if (u === 'MONTH' || u === 'YEAR' || u === 'QUARTER') {
    const months = k * (u === 'YEAR' ? 12 : u === 'QUARTER' ? 3 : 1);
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + months);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, last));
  } else {
    const ms = { WEEK: 7 * 86_400_000, DAY: 86_400_000, HOUR: 3_600_000, MINUTE: 60_000, SECOND: 1000 }[u];
    if (!ms) throw new Error(`INTERVAL ${u} chưa hỗ trợ trong database trải nghiệm`);
    d.setTime(d.getTime() + k * ms);
  }
  const out = fmt(d);
  return isDateOnly(v) && ['DAY', 'WEEK', 'MONTH', 'YEAR', 'QUARTER'].includes(u) ? out.slice(0, 10) : out;
}

function dateFormat(v: unknown, f: unknown): string | null {
  const d = parseDt(v);
  if (!d) return null;
  const p = (n: number) => String(n).padStart(2, '0');
  const map: Record<string, string> = {
    Y: String(d.getUTCFullYear()), y: p(d.getUTCFullYear() % 100), m: p(d.getUTCMonth() + 1), c: String(d.getUTCMonth() + 1),
    d: p(d.getUTCDate()), e: String(d.getUTCDate()), H: p(d.getUTCHours()), i: p(d.getUTCMinutes()), s: p(d.getUTCSeconds()), '%': '%',
  };
  return String(f).replace(/%(.)/g, (all, c) => map[c] ?? all);
}

/* ---------- Dịch câu SQL MySQL → SQLite ---------- */

/** Vị trí dấu ")" đóng của "(" tại vị trí open (bỏ qua chuỗi trong nháy). */
function closeParen(s: string, open: number): number {
  let depth = 0;
  let q = '';
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === q) q = ''; continue; }
    if (c === "'" || c === '"' || c === '`') q = c;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  return -1;
}

/** Tách theo dấu phẩy ở cấp ngoài cùng. */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0, q = '', last = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === q) q = ''; continue; }
    if (c === "'" || c === '"' || c === '`') q = c;
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === ',' && depth === 0) { out.push(s.slice(last, i)); last = i + 1; }
  }
  out.push(s.slice(last));
  return out;
}

/** Thay mọi lời gọi NAME(...) bằng kết quả của fn(nội dung trong ngoặc). */
function rewriteCalls(sql: string, name: string, fn: (inner: string) => string): string {
  const re = new RegExp(`\\b${name}\\s*\\(`, 'gi');
  let out = '';
  let pos = 0;
  for (let m = re.exec(sql); m; m = re.exec(sql)) {
    const open = m.index + m[0].length - 1;
    const close = closeParen(sql, open);
    if (close < 0) break;
    out += sql.slice(pos, m.index) + fn(sql.slice(open + 1, close));
    pos = close + 1;
    re.lastIndex = pos;
  }
  return out + sql.slice(pos);
}

const cache = new Map<string, string>();

export function translate(sql: string): string {
  const hit = cache.get(sql);
  if (hit !== undefined) return hit;
  let s = sql;
  s = s.replace(/\bFOR\s+UPDATE\b/gi, '');
  s = s.replace(/\bINSERT\s+IGNORE\b/gi, 'INSERT OR IGNORE');
  // DATE_ADD(x, INTERVAL n DAY) / DATE_SUB(...)
  for (const [fn, sign] of [['DATE_ADD', ''], ['DATE_SUB', '-']] as const) {
    s = rewriteCalls(s, fn, (inner) => {
      const [x, iv] = splitTop(inner);
      const m = /^\s*INTERVAL\s+(.+?)\s+([A-Za-z]+)\s*$/i.exec(iv ?? '');
      if (!m) throw new Error(`Không dịch được ${fn}(${inner})`);
      return `__date_add(${translate(x)}, ${sign}(${m[1]}), '${m[2].toUpperCase()}')`;
    });
  }
  // NOW() - INTERVAL 7 DAY, CURDATE() - INTERVAL 7 DAY
  s = s.replace(/\b(NOW\(\)|CURDATE\(\))\s*([-+])\s*INTERVAL\s+(\S+)\s+([A-Za-z]+)/gi,
    (_all, base, op, n, unit) => `__date_add(${base}, ${op === '-' ? '-' : ''}(${n}), '${String(unit).toUpperCase()}')`);
  // GROUP_CONCAT(x ORDER BY y SEPARATOR ', ') → group_concat(x, ', ' ORDER BY y)
  s = rewriteCalls(s, 'GROUP_CONCAT', (inner) => {
    const sep = /\s+SEPARATOR\s+('(?:[^']|'')*')\s*$/i.exec(inner);
    let body = sep ? inner.slice(0, sep.index) : inner;
    const ord = /\s+ORDER\s+BY\s+/i.exec(body);
    const order = ord ? body.slice(ord.index) : '';
    if (ord) body = body.slice(0, ord.index);
    return `group_concat(${body}, ${sep ? sep[1] : "','"}${order})`;
  });
  s = s.replace(/\bIF\s*\(/gi, 'iif(');
  const dup = /\bON\s+DUPLICATE\s+KEY\s+UPDATE\b/i.exec(s);
  if (dup) {
    s = s.slice(0, dup.index) + 'ON CONFLICT DO UPDATE SET'
      + s.slice(dup.index + dup[0].length).replace(/\bVALUES\s*\(\s*(\w+)\s*\)/gi, 'excluded.$1');
  }
  if (/^\s*(DELETE|UPDATE)\b/i.test(s)) s = s.replace(/\s+LIMIT\s+\d+\s*$/i, '');
  if (cache.size > 2000) cache.clear();
  cache.set(sql, s);
  return s;
}

/* ---------- Gắn tham số "?" giống mysql2.query (định dạng ở phía client) ---------- */
function literal(v: unknown, nested = false): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? 'NULL' : `'${fmt(new Date(v.getTime() + tzOffsetMin() * 60_000))}'`;
  if (v instanceof Uint8Array) return `X'${Buffer.from(v).toString('hex')}'`;
  if (Array.isArray(v)) {
    // [[a, b], [c, d]] → (a, b), (c, d) — dùng cho INSERT ... VALUES ?
    if (!nested && v.some(Array.isArray)) return v.map((r) => `(${(r as unknown[]).map((x) => literal(x, true)).join(', ')})`).join(', ');
    return v.map((x) => literal(x, true)).join(', ');
  }
  if (typeof v === 'object') {
    // { a: 1, b: 2 } → a = 1, b = 2 (SET ?)
    return Object.entries(v as Record<string, unknown>).map(([k, x]) => `"${k.replace(/"/g, '')}" = ${literal(x, true)}`).join(', ');
  }
  return `'${String(v).replace(/'/g, "''")}'`;
}

export function bind(sql: string, params: unknown[] = []): string {
  if (!params.length) return sql;
  let out = '';
  let q = '';
  let n = 0;
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (q) { if (c === q) q = ''; out += c; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; out += c; continue; }
    if (c === '?') { out += literal(params[n++]); continue; }
    out += c;
  }
  return out;
}

/* ---------- Lỗi SQLite → mã lỗi MySQL mà code đang bắt ---------- */
function mysqlError(e: unknown, sql: string): Error {
  const msg = (e as Error)?.message ?? String(e);
  const err = new Error(msg) as Error & { code?: string; errno?: number; sql?: string };
  err.sql = sql;
  if (/UNIQUE constraint failed|PRIMARY KEY/i.test(msg)) Object.assign(err, { code: 'ER_DUP_ENTRY', errno: 1062 });
  else if (/FOREIGN KEY constraint failed/i.test(msg)) {
    Object.assign(err, /^\s*INSERT/i.test(sql) ? { code: 'ER_NO_REFERENCED_ROW_2', errno: 1452 } : { code: 'ER_ROW_IS_REFERENCED_2', errno: 1451 });
  } else if (/no such table/i.test(msg)) Object.assign(err, { code: 'ER_NO_SUCH_TABLE', errno: 1146 });
  else if (/no such column/i.test(msg)) Object.assign(err, { code: 'ER_BAD_FIELD_ERROR', errno: 1054 });
  else if (/NOT NULL constraint failed/i.test(msg)) Object.assign(err, { code: 'ER_BAD_NULL_ERROR', errno: 1048 });
  return err;
}

/* ---------- Snapshot ---------- */
interface Snapshot { v: number; t: Record<string, { c: string[]; r: unknown[][] }> }

const encodeCell = (v: unknown) => (v instanceof Uint8Array ? { $b: Buffer.from(v).toString('base64') } : v);
function decodeCell(v: unknown): unknown {
  if (v === null || typeof v === 'number' || typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v && typeof v === 'object' && typeof (v as { $b?: unknown }).$b === 'string') return Buffer.from((v as { $b: string }).$b, 'base64');
  throw new Error('bad cell');
}

export class SnapshotError extends Error {}

function sqlite(): typeof import('node:sqlite') {
  // getBuiltinModule: không để bundler của Next đụng vào module node:sqlite
  const mod = process.getBuiltinModule?.('node:sqlite') as typeof import('node:sqlite') | undefined;
  if (!mod) throw new Error('Máy chủ cần Node.js ≥ 22.13 để chạy tài khoản trải nghiệm.');
  return mod;
}

// node:sqlite in cảnh báo "experimental" một lần mỗi tiến trình — bỏ qua riêng cảnh báo đó
let warned = false;
function silenceSqliteWarning() {
  if (warned) return;
  warned = true;
  const orig = process.emitWarning.bind(process) as (...a: unknown[]) => void;
  process.emitWarning = ((w: unknown, ...rest: unknown[]) => {
    const text = typeof w === 'string' ? w : (w as Error)?.message ?? '';
    if (/SQLite is an experimental feature/i.test(text)) return;
    orig(w, ...rest);
  }) as typeof process.emitWarning;
}

export class Sandbox {
  readonly db: DatabaseSync;
  /** Có câu lệnh ghi nào chạy chưa → cần gửi snapshot mới về trình duyệt. */
  changed = false;
  private depth = 0;

  private constructor() {
    silenceSqliteWarning();
    const { DatabaseSync } = sqlite();
    this.db = new DatabaseSync(':memory:');
    const fn = (name: string, f: (...a: unknown[]) => unknown, varargs = false) =>
      this.db.function(name, { varargs, deterministic: name !== 'NOW' && name !== 'CURDATE' }, f as never);
    fn('NOW', () => localNow());
    fn('CURDATE', () => localNow().slice(0, 10));
    fn('__date_add', (v, n, u) => dateAdd(v, n, u));
    fn('DATE_FORMAT', (v, f) => dateFormat(v, f));
    fn('DAYOFWEEK', (v) => { const d = parseDt(v); return d ? d.getUTCDay() + 1 : null; });
    fn('HOUR', (v) => { const d = parseDt(v); return d ? d.getUTCHours() : null; });
    fn('GREATEST', (...a) => (a.some((x) => x == null) ? null : a.reduce((m, x) => ((x as number) > (m as number) ? x : m))), true);
    fn('LEAST', (...a) => (a.some((x) => x == null) ? null : a.reduce((m, x) => ((x as number) < (m as number) ? x : m))), true);
    fn('FIELD', (x, ...list) => list.findIndex((y) => y === x) + 1, true);
    fn('CONCAT', (...a) => (a.some((x) => x == null) ? null : a.map(String).join('')), true);
    this.db.exec(sandboxSchema(tzOffsetMin()));
  }

  /** snapshot = chuỗi base64 trình duyệt gửi lên; null = tạo mới (seed là hàm nạp dữ liệu mẫu). */
  static open(snapshot: string | null, seed: (sb: Sandbox) => void): Sandbox {
    const sb = new Sandbox();
    if (!snapshot) {
      sb.db.exec('BEGIN');
      seed(sb);
      sb.db.exec('COMMIT');
      sb.changed = true;
    } else sb.load(snapshot);
    sb.db.exec('PRAGMA foreign_keys = ON');
    return sb;
  }

  private load(snapshot: string) {
    if (snapshot.length > MAX_SNAPSHOT_CHARS) throw new SnapshotError('Dữ liệu trải nghiệm quá lớn.');
    let data: Snapshot;
    try {
      const json = gunzipSync(Buffer.from(snapshot, 'base64'), { maxOutputLength: MAX_JSON_BYTES }).toString('utf8');
      data = JSON.parse(json) as Snapshot;
    } catch {
      throw new SnapshotError('Dữ liệu trải nghiệm bị hỏng.');
    }
    if (!data || data.v !== SNAPSHOT_VERSION || !data.t || typeof data.t !== 'object') throw new SnapshotError('Dữ liệu trải nghiệm không đúng phiên bản.');
    let rows = 0;
    for (const table of SANDBOX_TABLES) { const r = data.t[table]?.r; if (Array.isArray(r)) rows += r.length; }
    if (rows > MAX_SNAPSHOT_ROWS) throw new SnapshotError('Dữ liệu trải nghiệm quá lớn.');
    this.db.exec('BEGIN');
    try {
      for (const table of SANDBOX_TABLES) {
        const t = data.t[table];
        if (!t || !Array.isArray(t.c) || !Array.isArray(t.r)) continue;
        const known = new Set((this.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name));
        const idx = t.c.map((c, i) => [c, i] as const).filter(([c]) => typeof c === 'string' && known.has(c));
        if (!idx.length) continue;
        const stmt = this.db.prepare(
          `INSERT INTO ${table} (${idx.map(([c]) => `"${c}"`).join(', ')}) VALUES (${idx.map(() => '?').join(', ')})`);
        for (const row of t.r) {
          if (!Array.isArray(row)) continue;
          stmt.run(...(idx.map(([, i]) => decodeCell(row[i])) as never[]));
        }
      }
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      if (e instanceof SnapshotError) throw e;
      throw new SnapshotError('Dữ liệu trải nghiệm bị hỏng.');
    }
  }

  /** Xuất toàn bộ dữ liệu thành chuỗi base64 (gzip JSON) để trình duyệt lưu lại. */
  dump(): string {
    const t: Snapshot['t'] = {};
    for (const table of SANDBOX_TABLES) {
      const stmt = this.db.prepare(`SELECT * FROM ${table}`);
      const cols = stmt.columns().map((c) => c.name);
      const rows = stmt.all() as Row[];
      t[table] = { c: cols, r: rows.map((r) => cols.map((c) => encodeCell(r[c]))) };
    }
    return gzipSync(JSON.stringify({ v: SNAPSHOT_VERSION, t } satisfies Snapshot), { level: 6 }).toString('base64');
  }

  /** Chạy 1 câu SQL kiểu mysql2: SELECT → mảng dòng, còn lại → ResultSetHeader. */
  run(sql: string, params: unknown[] = []): Row[] | Header {
    if (/^\s*SET\s/i.test(sql)) return { insertId: 0, affectedRows: 0, changedRows: 0, warningStatus: 0, fieldCount: 0 };
    const text = bind(translate(sql), params);
    try {
      if (/^\s*(\(\s*)?(SELECT|WITH|VALUES)\b/i.test(text)) {
        return (this.db.prepare(text).all() as Row[]).map(fixRow);
      }
      this.changed = true;
      const r = this.db.prepare(text).run();
      const changes = Number(r.changes);
      const isInsert = /^\s*(INSERT|REPLACE)\b/i.test(text);
      return {
        insertId: isInsert && changes ? Number(r.lastInsertRowid) - changes + 1 : 0,
        affectedRows: changes, changedRows: changes, warningStatus: 0, fieldCount: 0,
      };
    } catch (e) {
      throw mysqlError(e, text);
    }
  }

  /* Transaction lồng nhau được (savepoint) vì mọi request trong sandbox dùng chung 1 kết nối. */
  begin() { this.db.exec(`SAVEPOINT sp${++this.depth}`); }
  commit() { this.db.exec(`RELEASE sp${this.depth--}`); }
  rollback() { this.db.exec(`ROLLBACK TO sp${this.depth}`); this.db.exec(`RELEASE sp${this.depth--}`); }

  close() { try { this.db.close(); } catch {} }
}

/** mysql2 trả BLOB dạng Buffer; node:sqlite trả Uint8Array. */
function fixRow(r: Row): Row {
  const out: Row = {};
  for (const k in r) {
    const v = r[k];
    out[k] = v instanceof Uint8Array && !Buffer.isBuffer(v) ? Buffer.from(v) : v;
  }
  return out;
}
