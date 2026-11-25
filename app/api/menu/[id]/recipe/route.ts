import { NextResponse } from 'next/server';
import { transaction, type RowDataPacket } from '@/lib/db';
import { ApiError, idParam, readJson, withAuth } from '@/lib/api';
import { costBook } from '@/lib/analytics';
import type { RecipeLine } from '@/lib/types';

type Ctx = { params: Promise<{ id: string }> };

async function recipeOf(menuId: number): Promise<{ lines: RecipeLine[]; unit_cost: number }> {
  const book = await costBook();
  const lines = (book.recipes.get(menuId) ?? []).map((l) => {
    const unitCost = Math.round(book.ingredientCost.get(l.ingredient_id) ?? 0);
    return { ...l, unit_cost: unitCost, cost: Math.round(l.quantity * unitCost) };
  }).sort((a, b) => b.cost - a.cost);
  return { lines, unit_cost: book.dishCost.get(menuId) ?? 0 };
}

// GET: định lượng 1 phần của món + giá vốn ước tính
export const GET = withAuth<Ctx>(async (_req, { params }) => NextResponse.json(await recipeOf(await idParam(params))));

// PUT: { lines: [{ ingredientId, quantity }] } — thay toàn bộ định lượng của món
export const PUT = withAuth<Ctx>(async (req, { params, audit }) => {
  const id = await idParam(params);
  const body = await readJson(req);
  const raw = Array.isArray(body.lines) ? (body.lines as { ingredientId?: unknown; quantity?: unknown }[]) : [];
  if (raw.length > 50) throw new ApiError(400, 'Quá nhiều nguyên liệu.');
  const lines = new Map<number, number>();
  for (const l of raw) {
    const ing = Math.floor(Number(l?.ingredientId));
    const qty = Math.round(Number(l?.quantity) * 10000) / 10000;
    if (!Number.isInteger(ing) || ing <= 0) throw new ApiError(400, 'Nguyên liệu không hợp lệ.');
    if (!Number.isFinite(qty) || qty <= 0 || qty > 1e6) throw new ApiError(400, 'Lượng nguyên liệu phải lớn hơn 0.');
    lines.set(ing, (lines.get(ing) ?? 0) + qty);
  }
  await transaction(async (conn) => {
    const [[m]] = await conn.query<RowDataPacket[]>('SELECT id FROM menu_items WHERE id = ?', [id]);
    if (!m) throw new ApiError(404, 'Không tìm thấy món.');
    if (lines.size) {
      const [found] = await conn.query<RowDataPacket[]>('SELECT id FROM ingredients WHERE id IN (?)', [[...lines.keys()]]);
      if (found.length !== lines.size) throw new ApiError(400, 'Có nguyên liệu không còn trong kho.');
    }
    const [old] = await conn.query<RowDataPacket[]>('SELECT ingredient_id, quantity FROM recipe_items WHERE menu_item_id = ?', [id]);
    audit({ before: old, after: [...lines] });
    await conn.query('DELETE FROM recipe_items WHERE menu_item_id = ?', [id]);
    if (lines.size) {
      await conn.query('INSERT INTO recipe_items (menu_item_id, ingredient_id, quantity) VALUES ?',
        [[...lines].map(([ing, q]) => [id, ing, q])]);
    }
  });
  return NextResponse.json(await recipeOf(id));
}, { owner: true });
