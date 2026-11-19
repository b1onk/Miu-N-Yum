// Bản sao kiểu dữ liệu từ ../lib/types.ts (dùng chung hợp đồng API với web).
// Khi đổi API ở backend, nhớ cập nhật cả file này.
export const THRESHOLD = 500_000; // 500.000đ = 1 lượt đổi quà

export interface Customer { id: number; name: string; balance: number; pending: number; created_at: string }
export interface MenuItem { id: number; name: string; price: number }
export interface OrderItem { name: string; price: number; qty: number; menu_item_id?: number | null }
export interface Order {
  id: number; customer_name: string; phone: string; address: string;
  items_total: number; custom_amount: number; custom_note: string; total: number;
  customer_id: number | null; points_added: number; created_at: string; items: OrderItem[];
}
export interface Ingredient { id: number; name: string; unit: string; total_qty: number; total_cost: number }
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
export interface Earned { customerName: string; created: boolean; pending: number; amount: number }
export interface User { username: string; name: string }
