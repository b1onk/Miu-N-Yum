/* Bảng route API chạy được trong tài khoản trải nghiệm (app/api/guest gọi thẳng handler của route).
 * Thêm route mới trong app/api thì thêm vào đây — lib/guest/routes.test.ts báo lỗi nếu thiếu.
 * Không có: đăng nhập/đăng xuất/đổi mật khẩu (xử lý riêng) và webhook ngân hàng. */
import * as r_ai_ask from '@/app/api/ai/ask/route';
import * as r_ai_status from '@/app/api/ai/status/route';
import * as r_ai_transcribe from '@/app/api/ai/transcribe/route';
import * as r_audit from '@/app/api/audit/route';
import * as r_auth_me from '@/app/api/auth/me/route';
import * as r_backup_points from '@/app/api/backup/points/route';
import * as r_backup from '@/app/api/backup/route';
import * as r_customers_id from '@/app/api/customers/[id]/route';
import * as r_customers from '@/app/api/customers/route';
import * as r_delivery_geocode from '@/app/api/delivery/geocode/route';
import * as r_delivery_optimize from '@/app/api/delivery/optimize/route';
import * as r_delivery_quote from '@/app/api/delivery/quote/route';
import * as r_delivery from '@/app/api/delivery/route';
import * as r_delivery_suggest from '@/app/api/delivery/suggest/route';
import * as r_feedback_id from '@/app/api/feedback/[id]/route';
import * as r_feedback from '@/app/api/feedback/route';
import * as r_imports_id from '@/app/api/imports/[id]/route';
import * as r_imports from '@/app/api/imports/route';
import * as r_ingredients_id from '@/app/api/ingredients/[id]/route';
import * as r_ingredients_id_stock from '@/app/api/ingredients/[id]/stock/route';
import * as r_ingredients from '@/app/api/ingredients/route';
import * as r_menu_id_recipe from '@/app/api/menu/[id]/recipe/route';
import * as r_menu_id from '@/app/api/menu/[id]/route';
import * as r_menu from '@/app/api/menu/route';
import * as r_orders_id_earn from '@/app/api/orders/[id]/earn/route';
import * as r_orders_id_pay from '@/app/api/orders/[id]/pay/route';
import * as r_orders_id from '@/app/api/orders/[id]/route';
import * as r_orders_earn_all from '@/app/api/orders/earn-all/route';
import * as r_orders from '@/app/api/orders/route';
import * as r_promotions_id from '@/app/api/promotions/[id]/route';
import * as r_promotions from '@/app/api/promotions/route';
import * as r_reports_advice from '@/app/api/reports/advice/route';
import * as r_reports_analytics from '@/app/api/reports/analytics/route';
import * as r_reports_forecast from '@/app/api/reports/forecast/route';
import * as r_reports_revenue_export from '@/app/api/reports/revenue/export/route';
import * as r_reports_revenue from '@/app/api/reports/revenue/route';
import * as r_settings_bank from '@/app/api/settings/bank/route';
import * as r_settings_shop from '@/app/api/settings/shop/route';
import * as r_transfers from '@/app/api/transfers/route';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- mỗi route có kiểu params riêng
type Handler = (req: Request, ctx: { params: Promise<any> }) => Promise<Response>;
type RouteModule = Partial<Record<'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', Handler>>;

export const GUEST_ROUTES: [pattern: string, mod: RouteModule][] = [
  ['/api/ai/ask', r_ai_ask],
  ['/api/ai/status', r_ai_status],
  ['/api/ai/transcribe', r_ai_transcribe],
  ['/api/audit', r_audit],
  ['/api/auth/me', r_auth_me],
  ['/api/backup/points', r_backup_points],
  ['/api/backup', r_backup],
  ['/api/customers/:id', r_customers_id],
  ['/api/customers', r_customers],
  ['/api/delivery/geocode', r_delivery_geocode],
  ['/api/delivery/optimize', r_delivery_optimize],
  ['/api/delivery/quote', r_delivery_quote],
  ['/api/delivery', r_delivery],
  ['/api/delivery/suggest', r_delivery_suggest],
  ['/api/feedback/:id', r_feedback_id],
  ['/api/feedback', r_feedback],
  ['/api/imports/:id', r_imports_id],
  ['/api/imports', r_imports],
  ['/api/ingredients/:id', r_ingredients_id],
  ['/api/ingredients/:id/stock', r_ingredients_id_stock],
  ['/api/ingredients', r_ingredients],
  ['/api/menu/:id/recipe', r_menu_id_recipe],
  ['/api/menu/:id', r_menu_id],
  ['/api/menu', r_menu],
  ['/api/orders/:id/earn', r_orders_id_earn],
  ['/api/orders/:id/pay', r_orders_id_pay],
  ['/api/orders/:id', r_orders_id],
  ['/api/orders/earn-all', r_orders_earn_all],
  ['/api/orders', r_orders],
  ['/api/promotions/:id', r_promotions_id],
  ['/api/promotions', r_promotions],
  ['/api/reports/advice', r_reports_advice],
  ['/api/reports/analytics', r_reports_analytics],
  ['/api/reports/forecast', r_reports_forecast],
  ['/api/reports/revenue/export', r_reports_revenue_export],
  ['/api/reports/revenue', r_reports_revenue],
  ['/api/settings/bank', r_settings_bank],
  ['/api/settings/shop', r_settings_shop],
  ['/api/transfers', r_transfers],
];

/** Route cố ý không mở cho khách trải nghiệm, kèm lời nhắn. */
export const GUEST_BLOCKED: Record<string, string> = {
  '/api/auth/password': 'Tài khoản trải nghiệm không đổi được mật khẩu.',
  '/api/webhooks/sepay': 'Không dùng được trong tài khoản trải nghiệm.',
};

// Đường dẫn cố định xét trước đường dẫn có tham số: /api/orders/earn-all không bị hiểu là /api/orders/:id
const ORDERED = [...GUEST_ROUTES].sort((x, y) => x[0].split(':').length - y[0].split(':').length);

/** Tìm handler cho đường dẫn, vd. /api/orders/12/pay → (module, { id: '12' }). */
export function matchRoute(pathname: string): { mod: RouteModule; params: Record<string, string> } | null {
  const parts = pathname.replace(/\/+$/, '').split('/');
  for (const [pattern, mod] of ORDERED) {
    const pp = pattern.split('/');
    if (pp.length !== parts.length) continue;
    const params: Record<string, string> = {};
    const ok = pp.every((p, i) => {
      if (!p.startsWith(':')) return p === parts[i];
      if (!parts[i]) return false;
      try { params[p.slice(1)] = decodeURIComponent(parts[i]); } catch { return false; }
      return true;
    });
    if (ok) return { mod, params };
  }
  return null;
}
