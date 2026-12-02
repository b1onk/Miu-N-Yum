/* Bảng dữ liệu của tài khoản trải nghiệm, viết lại cho SQLite theo đúng db/schema.sql.
 * Chỉ gồm bảng dữ liệu quán + nhật ký; KHÔNG có sessions / rate_limits (luôn dùng database thật).
 * Thêm cột vào db/schema.sql thì thêm cả ở đây — lib/guest/schema.test.ts báo lỗi nếu hai bên lệch nhau.
 *
 * Khác MySQL: chữ thường/hoa so sánh bằng NOCASE (gần giống utf8mb4_unicode_ci), DECIMAL lưu REAL
 * để phép chia ra số thực, ngày giờ lưu chuỗi 'YYYY-MM-DD HH:MM:SS' như dateStrings của mysql2. */

/** Giờ mặc định của cột created_at: giờ địa phương theo DB_TIMEZONE (CURRENT_TIMESTAMP của SQLite là UTC). */
const nowDefault = (offsetMin: number) => `DEFAULT (datetime('now', '${offsetMin >= 0 ? '+' : ''}${offsetMin} minutes'))`;

export function sandboxSchema(offsetMin: number): string {
  const NOW = nowDefault(offsetMin);
  const T = 'TEXT COLLATE NOCASE';
  return `
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  username ${T} NOT NULL UNIQUE,
  password_hash TEXT NOT NULL DEFAULT '',
  display_name ${T} NOT NULL DEFAULT '',
  token_version INTEGER NOT NULL DEFAULT 0,
  role TEXT NOT NULL DEFAULT 'staff',
  created_at TEXT NOT NULL ${NOW}
);
CREATE TABLE customers (
  id INTEGER PRIMARY KEY,
  name ${T} NOT NULL,
  balance INTEGER NOT NULL DEFAULT 0,
  pending INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL ${NOW}
);
CREATE INDEX idx_customers_name ON customers (name);
CREATE TABLE menu_items (
  id INTEGER PRIMARY KEY,
  name ${T} NOT NULL,
  price INTEGER NOT NULL DEFAULT 0,
  price_small INTEGER NULL,
  price_large INTEGER NULL,
  created_at TEXT NOT NULL ${NOW}
);
CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  customer_name ${T} NOT NULL,
  phone ${T} NOT NULL DEFAULT '',
  address ${T} NOT NULL DEFAULT '',
  items_total INTEGER NOT NULL DEFAULT 0,
  custom_amount INTEGER NOT NULL DEFAULT 0,
  custom_note ${T} NOT NULL DEFAULT '',
  ship_fee INTEGER NOT NULL DEFAULT 0,
  discount INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'new',
  paid_at TEXT NULL,
  paid_method TEXT NOT NULL DEFAULT '',
  paid_amount INTEGER NOT NULL DEFAULT 0,
  customer_id INTEGER NULL REFERENCES customers(id) ON DELETE SET NULL,
  points_added INTEGER NOT NULL DEFAULT 0,
  promo_id INTEGER NULL,
  promo_name ${T} NOT NULL DEFAULT '',
  promo_kind TEXT NOT NULL DEFAULT '',
  promo_amount INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER NULL,
  created_at TEXT NOT NULL ${NOW}
);
CREATE INDEX idx_orders_created ON orders (created_at);
CREATE TABLE order_items (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id INTEGER NULL REFERENCES menu_items(id) ON DELETE SET NULL,
  name ${T} NOT NULL,
  price INTEGER NOT NULL,
  qty INTEGER NOT NULL,
  size TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_items_order ON order_items (order_id);
CREATE TABLE ingredients (
  id INTEGER PRIMARY KEY,
  name ${T} NOT NULL UNIQUE,
  unit ${T} NOT NULL DEFAULT 'kg',
  min_qty REAL NULL,
  counted_qty REAL NULL,
  counted_at TEXT NULL,
  created_at TEXT NOT NULL ${NOW}
);
CREATE TABLE stock_imports (
  id INTEGER PRIMARY KEY,
  ingredient_id INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
  quantity REAL NOT NULL,
  unit_price INTEGER NOT NULL,
  total INTEGER NOT NULL,
  supplier ${T} NOT NULL DEFAULT '',
  note ${T} NOT NULL DEFAULT '',
  imported_at TEXT NOT NULL,
  created_by INTEGER NULL,
  created_at TEXT NOT NULL ${NOW}
);
CREATE INDEX idx_imports_date ON stock_imports (imported_at);
CREATE TABLE bank_transfers (
  id INTEGER PRIMARY KEY,
  provider_id INTEGER NOT NULL UNIQUE,
  gateway TEXT NOT NULL DEFAULT '',
  account_number TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL,
  content ${T} NOT NULL DEFAULT '',
  reference_code TEXT NOT NULL DEFAULT '',
  transferred_at TEXT NOT NULL,
  order_id INTEGER NULL,
  created_at TEXT NOT NULL ${NOW}
);
CREATE TABLE feedback (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NULL REFERENCES orders(id) ON DELETE SET NULL,
  customer_id INTEGER NULL REFERENCES customers(id) ON DELETE SET NULL,
  customer_name ${T} NOT NULL DEFAULT '',
  menu_item_id INTEGER NULL REFERENCES menu_items(id) ON DELETE SET NULL,
  item_name ${T} NOT NULL DEFAULT '',
  rating INTEGER NOT NULL,
  comment ${T} NOT NULL DEFAULT '',
  created_by INTEGER NULL,
  created_at TEXT NOT NULL ${NOW}
);
CREATE INDEX idx_feedback_created ON feedback (created_at);
CREATE TABLE recipe_items (
  menu_item_id INTEGER NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  ingredient_id INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
  quantity REAL NOT NULL,
  PRIMARY KEY (menu_item_id, ingredient_id)
);
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NULL,
  username TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  detail TEXT NOT NULL,
  ip TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL ${NOW}
);
CREATE TABLE restore_points (
  id INTEGER PRIMARY KEY,
  created_by TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL,
  data BLOB NOT NULL,
  created_at TEXT NOT NULL ${NOW}
);
CREATE TABLE settings (
  k TEXT NOT NULL PRIMARY KEY,
  v TEXT NOT NULL
);
CREATE TABLE promotions (
  id INTEGER PRIMARY KEY,
  name ${T} NOT NULL,
  kind TEXT NOT NULL DEFAULT 'percent',
  value INTEGER NOT NULL DEFAULT 0,
  max_off INTEGER NULL,
  min_order INTEGER NOT NULL DEFAULT 0,
  menu_ids TEXT NOT NULL DEFAULT '[]',
  starts_at TEXT NULL,
  ends_at TEXT NULL,
  days INTEGER NOT NULL DEFAULT 0,
  time_from TEXT NULL,
  time_to TEXT NULL,
  auto_apply INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL ${NOW}
);
CREATE TABLE geocode_cache (
  q TEXT NOT NULL PRIMARY KEY,
  lat REAL NULL,
  lng REAL NULL,
  label TEXT NOT NULL DEFAULT '',
  approx INTEGER NOT NULL DEFAULT 0,
  pinned INTEGER NOT NULL DEFAULT 0,
  used_at TEXT NOT NULL ${NOW}
);
`;
}

/** Thứ tự nạp lại dữ liệu (bảng được tham chiếu đứng trước). */
export const SANDBOX_TABLES = [
  'users', 'customers', 'menu_items', 'orders', 'order_items', 'ingredients', 'stock_imports', 'bank_transfers',
  'feedback', 'recipe_items', 'audit_log', 'restore_points', 'settings', 'promotions', 'geocode_cache',
] as const;

/** Bảng chỉ có ở database thật: khách trải nghiệm không bao giờ đọc/ghi. */
export const REAL_ONLY_TABLES = ['sessions', 'rate_limits'] as const;
