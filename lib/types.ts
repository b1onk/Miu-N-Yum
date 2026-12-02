// Kiểu dữ liệu dùng chung giữa API và giao diện
import type { OrderStatus } from './order-status';
import type { Size } from './sizes';

export const THRESHOLD = 500_000; // 500.000đ = 1 lượt đổi quà

export interface Customer { id: number; name: string; balance: number; pending: number; created_at: string; avg_rating?: number | null; feedback_count?: number }
export interface MenuItem { id: number; name: string; price: number; price_small?: number | null; price_large?: number | null; avg_rating?: number | null; feedback_count?: number; unit_cost?: number; recipe_count?: number }
export interface OrderItem { id: number; name: string; price: number; qty: number; size?: Size; menu_item_id?: number | null }
export interface Order {
  id: number; customer_name: string; phone: string; address: string;
  items_total: number; custom_amount: number; custom_note: string; ship_fee: number; discount: number; total: number;
  status: OrderStatus; paid_at: string | null; paid_method: '' | 'cash' | 'bank'; paid_amount: number;
  customer_id: number | null; points_added: number; created_at: string; items: OrderItem[];
  /** Khuyến mãi đã áp. promo_amount nằm trong discount; miễn ship thì ship_fee đã về 0. */
  promo_id: number | null; promo_name: string; promo_kind: '' | 'percent' | 'amount' | 'free_ship'; promo_amount: number;
  feedback?: { menu_item_id: number | null; item_name: string; rating: number; comment: string }[];
}
export interface Ingredient { id: number; name: string; unit: string; total_qty: number; total_cost: number;
  min_qty: number | null; counted_at: string | null; stock: number; daily_use: number; days_left: number | null; level: 'ok' | 'low' | 'out';
}
export interface StockImport {
  id: number; ingredient_id: number; ingredient_name: string; unit: string;
  quantity: number; unit_price: number; total: number; supplier: string; note: string; imported_at: string;
}
export interface ImportSummary {
  from: string; to: string; total_cost: number; count: number;
  by_ingredient: { ingredient_id: number; name: string; unit: string; quantity: number; total: number }[];
  imports: StockImport[];
}
export interface RevenueReport {
  from: string; to: string;
  revenue: number; orders: number; avg_order: number; import_cost: number; profit: number;
  daily: { date: string; orders: number; revenue: number; import_cost: number; profit: number }[];
  top_items: { name: string; qty: number; revenue: number }[];
  custom_revenue: number;
}

/* ---------- Feedback, định lượng, phân tích ---------- */
export interface Feedback {
  id: number; order_id: number | null; customer_id: number | null; customer_name: string;
  menu_item_id: number | null; item_name: string; rating: number; comment: string; created_at: string;
}
export interface FeedbackSummary { count: number; avg: number | null }
export interface RecipeLine { ingredient_id: number; name: string; unit: string; quantity: number; unit_cost: number; cost: number }

export interface PeriodTotals {
  from: string; to: string;
  revenue: number; orders: number; avg_order: number; items_sold: number;
  import_cost: number; cogs: number; gross_profit: number; cash_profit: number;
  customers: number; returning_customers: number;
  feedback_count: number; avg_rating: number | null;
}
export interface DishStat {
  name: string; menu_item_id: number | null;
  qty: number; revenue: number; orders: number; customers: number; share: number;
  prev_qty: number; growth: number | null; // % so với kỳ trước cùng độ dài
  avg_rating: number | null; feedback_count: number;
  unit_cost: number; price: number; margin: number | null; has_recipe: boolean;
  favorite_score: number;
}
export interface IngredientUsage {
  ingredient_id: number; name: string; unit: string;
  used: number; imported: number; unit_cost: number; used_cost: number;
}
export interface Analytics {
  current: PeriodTotals; previous: PeriodTotals;
  /** Doanh thu kỳ trước tính trọn ngày cuối; `previous` thì cắt theo giờ hiện tại khi kỳ này kết thúc hôm nay. */
  previous_full_revenue: number;
  monthly: { month: string; revenue: number; import_cost: number; cogs: number; orders: number }[];
  weekday: { day: number; revenue: number; orders: number }[]; // 0 = Chủ nhật
  hours: { hour: number; revenue: number; orders: number }[];
  dishes: DishStat[];
  favorite: DishStat | null;
  trending: DishStat[]; declining: DishStat[];
  feedback: { distribution: number[]; recent: Feedback[]; by_dish: { name: string; avg: number; count: number }[] };
  usage: IngredientUsage[];
  /** Số liệu chuyên sâu, chỉ trang Báo cáo mới tính (opts.deep). */
  deep?: DeepAnalytics;
  missing_tables: boolean;
}
export interface DeepAnalytics {
  orders: {
    items_total: number; custom_amount: number; ship_fee: number; discount: number;
    discount_orders: number; delivery_orders: number; pickup_orders: number;
    cancelled: number; cancelled_value: number;
    paid_cash: number; paid_bank: number; unpaid_orders: number; unpaid_value: number;
    /** Phân bố giá trị đơn theo khoảng tiền */
    buckets: { label: string; orders: number; revenue: number }[];
  };
  customers: {
    new_customers: number; new_revenue: number; returning_revenue: number;
    one_time: number; /** Khách kỳ trước có mua nhưng kỳ này chưa quay lại */ lost: number;
    top: { name: string; orders: number; revenue: number; last_at: string; is_new: boolean }[];
  };
  /** Cặp món hay được mua cùng một đơn */
  pairs: { a: string; b: string; orders: number }[];
}

export type AdviceLevel = 'good' | 'info' | 'warn' | 'bad';
export interface Advice { level: AdviceLevel; topic: string; title: string; detail: string; action: string }
export interface AdvicePeriod {
  key: 'week' | 'month' | 'quarter'; label: string;
  current: PeriodTotals; previous: PeriodTotals;
  days_elapsed: number; days_total: number; projected_revenue: number;
  growth: number | null; score: number; advice: Advice[];
}
export interface AdviceReport { generated_at: string; periods: AdvicePeriod[]; top_actions: Advice[] }

/* ---------- Dự báo thống kê ---------- */
export interface ForecastPoint { date: string; revenue: number; low: number; high: number; orders: number }
export interface ForecastTotal { revenue: number; low: number; high: number; orders: number }
export interface ForecastProjection { actual: number; forecast: number; total: number; low: number; high: number; days_left: number; to: string }
export interface Forecast {
  ready: boolean; reason: string; generated_at: string; today: string; method: string;
  history_days: number; active_days: number;
  history: { date: string; revenue: number; orders: number }[];
  today_actual: { revenue: number; orders: number };
  daily: ForecastPoint[]; next7: ForecastTotal | null; next30: ForecastTotal | null;
  month: ForecastProjection | null; quarter: ForecastProjection | null;
  accuracy: { model_error: number; naive_error: number | null; days: number; actual_total: number; predicted_total: number } | null;
  dishes: { name: string; menu_item_id: number | null; last7: number; avg4w: number; next7: number; direction: 'up' | 'down' | 'flat' }[];
  ingredients: { ingredient_id: number; name: string; unit: string; need7: number; est_stock: number; suggest_buy: number; est_cost: number }[];
}

/* ---------- Trợ lý AI ---------- */
export interface AiSource { n: number; id: string; title: string }
export interface AiAnswer {
  answer: string; sources: AiSource[]; out_of_scope: boolean;
  grounded: boolean; warnings: string[]; model: string;
  usage?: { prompt: number; completion: number; total: number }; cached?: boolean; direct?: boolean;
  /** Chỉ có ở tài khoản trải nghiệm: hạn mức token còn lại sau câu này. */
  quota?: { limit: number; used: number; left: number };
}

/** owner: chủ quán (toàn quyền) · staff: nhân viên (bán hàng, không xoá / sao lưu / sửa giá). */
export type Role = 'owner' | 'staff';
