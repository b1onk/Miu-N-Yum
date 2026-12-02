import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Sandbox, bind, dateAdd, translate } from './sandbox';
import { SANDBOX_TABLES } from './schema';

const empty = () => Sandbox.open(null, () => {});

test('dịch hàm ngày giờ MySQL', () => {
  assert.equal(translate('SELECT 1 FROM t WHERE a < DATE_ADD(?, INTERVAL 1 DAY)'), "SELECT 1 FROM t WHERE a < __date_add(?, (1), 'DAY')");
  assert.equal(translate('x >= DATE_SUB(NOW(), INTERVAL 14 DAY)'), "x >= __date_add(NOW(), -(14), 'DAY')");
  assert.equal(translate('o.created_at >= CURDATE() - INTERVAL 7 DAY'), "o.created_at >= __date_add(CURDATE(), -(7), 'DAY')");
  assert.equal(dateAdd('2026-12-01', 1, 'DAY'), '2026-12-02');
  assert.equal(dateAdd('2026-01-31', 1, 'MONTH'), '2026-02-28');
  assert.equal(dateAdd('2026-12-01 23:30:00', 1, 'HOUR'), '2026-12-02 00:30:00');
});

test('dịch IF, FOR UPDATE, ON DUPLICATE KEY, GROUP_CONCAT, DELETE LIMIT', () => {
  assert.equal(translate('SELECT IF(a, 1, 2), NULLIF(b, 0) FROM t FOR UPDATE').trim(), 'SELECT iif(a, 1, 2), NULLIF(b, 0) FROM t');
  assert.equal(translate('INSERT INTO s (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)'),
    'INSERT INTO s (k, v) VALUES (?, ?) ON CONFLICT DO UPDATE SET v = excluded.v');
  assert.equal(translate("GROUP_CONCAT(CONCAT(i.qty, '× ', i.name) ORDER BY i.id SEPARATOR ', ')"),
    "group_concat(CONCAT(i.qty, '× ', i.name), ', ' ORDER BY i.id)");
  assert.equal(translate('DELETE FROM a WHERE x < 1 LIMIT 1000'), 'DELETE FROM a WHERE x < 1');
});

test('gắn tham số giống mysql2', () => {
  assert.equal(bind('a IN (?) AND b = ?', [[1, 2], "O'Neil"]), "a IN (1, 2) AND b = 'O''Neil'");
  assert.equal(bind('INSERT INTO t (a, b) VALUES ?', [[[1, 'x'], [2, null]]]), "INSERT INTO t (a, b) VALUES (1, 'x'), (2, NULL)");
  assert.equal(bind("SELECT '?' , ?", [5]), "SELECT '?' , 5");
});

test('chạy câu SQL của app trên SQLite', () => {
  const sb = empty();
  const r = sb.run('INSERT INTO customers (name, balance) VALUES (?, ?)', ['An', 1000]) as { insertId: number };
  assert.equal(r.insertId, 1);
  sb.run('INSERT INTO menu_items (name, price) VALUES (?, ?)', ['Trà', 30000]);
  sb.run("INSERT INTO orders (customer_name, total, customer_id, created_at) VALUES ('An', 30000, 1, '2026-12-01 10:00:00')");
  sb.run('INSERT INTO order_items (order_id, menu_item_id, name, price, qty) VALUES ?', [[[1, 1, 'Trà', 30000, 2], [1, null, 'Khác', 5000, 1]]]);
  const [row] = sb.run(
    `SELECT DATE_FORMAT(created_at, '%Y-%m') AS mo, DAYOFWEEK(created_at) - 1 AS d, HOUR(created_at) AS h,
            GREATEST(total, 50000) AS g, IF(total > 0, 'y', 'n') AS yn,
            (SELECT GROUP_CONCAT(CONCAT(i.qty, '× ', i.name) ORDER BY i.id SEPARATOR ', ') FROM order_items i WHERE i.order_id = o.id) AS summary
       FROM orders o WHERE created_at >= ? AND created_at < DATE_ADD(?, INTERVAL 1 DAY) FOR UPDATE`, ['2026-12-01', '2026-12-01']) as Record<string, unknown>[];
  assert.deepEqual({ ...row }, { mo: '2026-12', d: 2, h: 10, g: 50000, yn: 'y', summary: '2× Trà, 1× Khác' });
  // tên so sánh không phân biệt hoa thường (như utf8mb4_unicode_ci)
  assert.equal((sb.run('SELECT id FROM customers WHERE name = ?', ['an']) as unknown[]).length, 1);
  // upsert
  sb.run("INSERT INTO settings (k, v) VALUES ('bank', '1') ON DUPLICATE KEY UPDATE v = VALUES(v)");
  sb.run("INSERT INTO settings (k, v) VALUES ('bank', '2') ON DUPLICATE KEY UPDATE v = VALUES(v)");
  assert.equal((sb.run("SELECT v FROM settings WHERE k = 'bank'") as { v: string }[])[0].v, '2');
  // khoá ngoại: xoá đơn kéo theo món trong đơn; xoá khách → đơn giữ lại, customer_id = NULL
  sb.run('DELETE FROM customers WHERE id = 1');
  assert.equal((sb.run('SELECT customer_id FROM orders') as { customer_id: unknown }[])[0].customer_id, null);
  sb.run('DELETE FROM orders WHERE id = 1');
  assert.equal((sb.run('SELECT COUNT(*) AS n FROM order_items') as { n: number }[])[0].n, 0);
  // mã lỗi MySQL mà code đang bắt
  sb.run("INSERT INTO ingredients (name) VALUES ('Sua')");
  assert.throws(() => sb.run("INSERT INTO ingredients (name) VALUES ('sua')"), { code: 'ER_DUP_ENTRY' });
  sb.close();
});

test('lưu rồi nạp lại dữ liệu giữ nguyên, kể cả BLOB', () => {
  const sb = empty();
  sb.run("INSERT INTO restore_points (created_by, size, data) VALUES ('x', 3, ?)", [Buffer.from([1, 2, 3])]);
  sb.run("INSERT INTO ingredients (name, min_qty) VALUES ('Sữa', 2)");
  const snap = sb.dump();
  sb.close();
  const again = Sandbox.open(snap, () => assert.fail('không được seed lại'));
  const [rp] = again.run('SELECT data FROM restore_points') as { data: Buffer }[];
  assert.deepEqual([...rp.data], [1, 2, 3]);
  const [ing] = again.run('SELECT min_qty FROM ingredients') as { min_qty: number }[];
  assert.equal(ing.min_qty, 2);
  assert.equal(again.changed, false);
  again.close();
});

test('transaction lỗi thì trả lại như cũ', () => {
  const sb = empty();
  sb.begin();
  sb.run("INSERT INTO customers (name) VALUES ('B')");
  sb.rollback();
  assert.equal((sb.run('SELECT COUNT(*) AS n FROM customers') as { n: number }[])[0].n, 0);
  sb.close();
});

test('schema SQLite có đủ cột như db/schema.sql', () => {
  const mysql = readFileSync(join(process.cwd(), 'db', 'schema.sql'), 'utf8');
  const sb = empty();
  for (const m of mysql.matchAll(/CREATE TABLE IF NOT EXISTS (\w+) \(([\s\S]*?)\n\)/g)) {
    const [, table, body] = m;
    if (table === 'sessions' || table === 'rate_limits') continue;
    assert.ok((SANDBOX_TABLES as readonly string[]).includes(table), `thiếu bảng ${table} trong lib/guest/schema.ts`);
    const want = body.split('\n').map((l) => /^\s*([a-z_]+)\s+[A-Z]/.exec(l)?.[1])
      .filter((c): c is string => !!c && !['INDEX', 'KEY', 'CONSTRAINT', 'PRIMARY', 'UNIQUE'].includes(c.toUpperCase()));
    const have = (sb.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
    assert.deepEqual(have.sort(), want.sort(), `cột bảng ${table} lệch với db/schema.sql`);
  }
  sb.close();
});

test('mọi route API đều có trong lib/guest/routes.ts', () => {
  const table = readFileSync(join(process.cwd(), 'lib', 'guest', 'routes.ts'), 'utf8');
  const skip = ['auth/login', 'auth/logout', 'auth/password', 'webhooks/sepay', 'guest'];
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : f === 'route.ts' ? [p] : [];
  });
  for (const file of walk(join(process.cwd(), 'app', 'api'))) {
    const rel = file.slice(join(process.cwd(), 'app', 'api').length + 1).replace(/\\/g, '/').replace(/\/route\.ts$/, '');
    if (skip.includes(rel)) continue;
    assert.ok(table.includes(`'@/app/api/${rel}/route'`), `thêm app/api/${rel} vào lib/guest/routes.ts`);
  }
});
