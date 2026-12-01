-- Schema MiuNyum (MySQL 8+). Chạy lại nhiều lần an toàn.

CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(50) NOT NULL UNIQUE,
  password_hash VARCHAR(100) NOT NULL,
  display_name VARCHAR(100) NOT NULL DEFAULT '',
  -- Tăng lên khi đổi mật khẩu → mọi phiên đăng nhập cũ hết hiệu lực
  token_version INT UNSIGNED NOT NULL DEFAULT 0,
  -- owner: chủ quán, toàn quyền · staff: nhân viên (không xoá, không sao lưu, không sửa giá / định lượng)
  role VARCHAR(10) NOT NULL DEFAULT 'staff',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS customers (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  balance BIGINT UNSIGNED NOT NULL DEFAULT 0,
  pending INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_customers_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS menu_items (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  -- price = giá gốc / size vừa; size nhỏ, to để NULL thì lấy giá gốc
  price BIGINT UNSIGNED NOT NULL DEFAULT 0,
  price_small BIGINT UNSIGNED NULL,
  price_large BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS orders (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  customer_name VARCHAR(100) NOT NULL,
  phone VARCHAR(20) NOT NULL DEFAULT '',
  address VARCHAR(300) NOT NULL DEFAULT '',
  items_total BIGINT UNSIGNED NOT NULL DEFAULT 0,
  custom_amount BIGINT UNSIGNED NOT NULL DEFAULT 0,
  custom_note VARCHAR(200) NOT NULL DEFAULT '',
  ship_fee BIGINT UNSIGNED NOT NULL DEFAULT 0,
  discount BIGINT UNSIGNED NOT NULL DEFAULT 0,
  -- total = (custom_amount hoặc items_total) + ship_fee − discount
  total BIGINT UNSIGNED NOT NULL DEFAULT 0,
  -- new · cooking · shipping · done · cancelled
  status VARCHAR(12) NOT NULL DEFAULT 'new',
  -- paid_at NULL = chưa trả đủ; paid_method: cash · bank
  paid_at DATETIME NULL,
  paid_method VARCHAR(10) NOT NULL DEFAULT '',
  paid_amount BIGINT UNSIGNED NOT NULL DEFAULT 0,
  customer_id INT UNSIGNED NULL,
  points_added BIGINT UNSIGNED NOT NULL DEFAULT 0,
  -- Khuyến mãi đã áp: promo_amount nằm trong discount (miễn ship thì ship_fee = 0)
  promo_id INT UNSIGNED NULL,
  promo_name VARCHAR(100) NOT NULL DEFAULT '',
  promo_kind VARCHAR(10) NOT NULL DEFAULT '',
  promo_amount BIGINT UNSIGNED NOT NULL DEFAULT 0,
  created_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_orders_created (created_at),
  CONSTRAINT fk_orders_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
  CONSTRAINT fk_orders_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS order_items (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id INT UNSIGNED NOT NULL,
  menu_item_id INT UNSIGNED NULL,
  name VARCHAR(100) NOT NULL,
  price BIGINT UNSIGNED NOT NULL,
  qty INT UNSIGNED NOT NULL,
  -- '' (không size) · nho · vua · to
  size VARCHAR(10) NOT NULL DEFAULT '',
  CONSTRAINT fk_items_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_items_menu FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ingredients (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  unit VARCHAR(20) NOT NULL DEFAULT 'kg',
  -- Tồn kho: mức báo sắp hết + lần kiểm kho gần nhất
  min_qty DECIMAL(14,3) NULL,
  counted_qty DECIMAL(14,3) NULL,
  counted_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stock_imports (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ingredient_id INT UNSIGNED NOT NULL,
  quantity DECIMAL(14,3) NOT NULL,
  unit_price BIGINT UNSIGNED NOT NULL,
  total BIGINT UNSIGNED NOT NULL,
  supplier VARCHAR(150) NOT NULL DEFAULT '',
  note VARCHAR(300) NOT NULL DEFAULT '',
  imported_at DATE NOT NULL,
  created_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_imports_date (imported_at),
  CONSTRAINT fk_imports_ingredient FOREIGN KEY (ingredient_id) REFERENCES ingredients(id) ON DELETE RESTRICT,
  CONSTRAINT fk_imports_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Tiền chuyển khoản vào tài khoản ngân hàng, nhận qua webhook SePay
CREATE TABLE IF NOT EXISTS bank_transfers (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  provider_id BIGINT UNSIGNED NOT NULL UNIQUE,
  gateway VARCHAR(50) NOT NULL DEFAULT '',
  account_number VARCHAR(30) NOT NULL DEFAULT '',
  amount BIGINT UNSIGNED NOT NULL,
  content VARCHAR(500) NOT NULL DEFAULT '',
  reference_code VARCHAR(100) NOT NULL DEFAULT '',
  transferred_at DATETIME NOT NULL,
  -- Đơn được thanh toán bằng giao dịch này
  order_id INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_transfers_time (transferred_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Feedback của khách: theo đơn và/hoặc theo từng món (menu_item_id NULL = nhận xét chung cho đơn)
CREATE TABLE IF NOT EXISTS feedback (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id INT UNSIGNED NULL,
  customer_id INT UNSIGNED NULL,
  customer_name VARCHAR(100) NOT NULL DEFAULT '',
  menu_item_id INT UNSIGNED NULL,
  item_name VARCHAR(100) NOT NULL DEFAULT '',
  rating TINYINT UNSIGNED NOT NULL,
  comment VARCHAR(500) NOT NULL DEFAULT '',
  created_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_feedback_created (created_at),
  INDEX idx_feedback_item (item_name),
  CONSTRAINT fk_feedback_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL,
  CONSTRAINT fk_feedback_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
  CONSTRAINT fk_feedback_menu FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE SET NULL,
  CONSTRAINT fk_feedback_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Định lượng khẩu phần: lượng nguyên liệu cho 1 phần của mỗi món (đơn vị theo nguyên liệu)
CREATE TABLE IF NOT EXISTS recipe_items (
  menu_item_id INT UNSIGNED NOT NULL,
  ingredient_id INT UNSIGNED NOT NULL,
  quantity DECIMAL(14,4) NOT NULL,
  PRIMARY KEY (menu_item_id, ingredient_id),
  CONSTRAINT fk_recipe_menu FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE CASCADE,
  CONSTRAINT fk_recipe_ingredient FOREIGN KEY (ingredient_id) REFERENCES ingredients(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Đếm số lần thử (đăng nhập sai, hỏi AI) dùng chung cho mọi instance serverless.
-- reset_at = thời điểm (ms epoch) cửa sổ đếm hết hạn.
CREATE TABLE IF NOT EXISTS rate_limits (
  k VARCHAR(191) NOT NULL PRIMARY KEY,
  hits INT UNSIGNED NOT NULL DEFAULT 0,
  reset_at BIGINT UNSIGNED NOT NULL,
  INDEX idx_rate_limits_reset (reset_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Phiên đăng nhập. Xoá dòng = thu hồi phiên (đăng xuất, đổi mật khẩu). expires_at = ms epoch.
CREATE TABLE IF NOT EXISTS sessions (
  id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  expires_at BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_sessions_user (user_id),
  INDEX idx_sessions_expires (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Nhật ký thao tác: ai làm gì, lúc nào, từ đâu. Giữ 1 năm. Không có khoá ngoại để xoá tài khoản vẫn còn nhật ký.
CREATE TABLE IF NOT EXISTS audit_log (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NULL,
  username VARCHAR(50) NOT NULL DEFAULT '',
  action VARCHAR(120) NOT NULL,
  detail TEXT NOT NULL,
  ip VARCHAR(64) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_audit_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Bản chụp dữ liệu tự động trước mỗi lần nhập sao lưu (JSON nén gzip), giữ 5 bản gần nhất.
CREATE TABLE IF NOT EXISTS restore_points (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  created_by VARCHAR(50) NOT NULL DEFAULT '',
  size INT UNSIGNED NOT NULL,
  data LONGBLOB NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Cài đặt của quán (JSON). k = 'bank': tài khoản nhận chuyển khoản.
CREATE TABLE IF NOT EXISTS settings (
  k VARCHAR(50) NOT NULL PRIMARY KEY,
  v TEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Khuyến mãi soạn sẵn. Tự áp vào đơn mới khi đang trong thời gian chạy (starts_at → ends_at),
-- đúng thứ trong tuần (days: bit 0 = Chủ nhật … bit 6 = Thứ 7; 0 = mọi ngày) và khung giờ trong ngày (time_from → time_to).
-- kind: percent (giảm %, max_off = giảm tối đa) · amount (giảm số tiền) · free_ship (miễn phí ship)
-- menu_ids: JSON mảng id món được giảm, rỗng = cả đơn. min_order: tiền món tối thiểu (không tính ship).
CREATE TABLE IF NOT EXISTS promotions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  kind VARCHAR(10) NOT NULL DEFAULT 'percent',
  value BIGINT UNSIGNED NOT NULL DEFAULT 0,
  max_off BIGINT UNSIGNED NULL,
  min_order BIGINT UNSIGNED NOT NULL DEFAULT 0,
  menu_ids VARCHAR(2000) NOT NULL DEFAULT '[]',
  starts_at DATETIME NULL,
  ends_at DATETIME NULL,
  days TINYINT UNSIGNED NOT NULL DEFAULT 0,
  time_from CHAR(5) NULL,
  time_to CHAR(5) NULL,
  auto_apply TINYINT(1) NOT NULL DEFAULT 1,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Cache đổi địa chỉ → toạ độ (OpenStreetMap) cho tính lộ trình giao hàng. lat NULL = đã tìm nhưng không thấy.
-- approx = 1: chỉ tìm được tới con đường (bỏ số nhà / kiệt). Địa chỉ quán lưu ở settings k = 'shop'.
-- pinned = 1: người dùng ghim tay (giữ mãi). Còn lại tự xoá khi used_at quá 180 ngày (không tìm thấy: 14 ngày), xem lib/geo.ts.
CREATE TABLE IF NOT EXISTS geocode_cache (
  q VARCHAR(255) NOT NULL PRIMARY KEY,
  lat DOUBLE NULL,
  lng DOUBLE NULL,
  label VARCHAR(300) NOT NULL DEFAULT '',
  approx TINYINT(1) NOT NULL DEFAULT 0,
  pinned TINYINT(1) NOT NULL DEFAULT 0,
  used_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_geocode_used (pinned, used_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
