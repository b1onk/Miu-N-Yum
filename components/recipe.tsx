'use client';

import { useEffect, useState } from 'react';
import type { Ingredient, MenuItem, RecipeLine } from '@/lib/types';
import { Empty, api, money, numberVi, useApi, useUi } from './ui';

interface Row { key: number; ingredientId: string; quantity: string }
let seq = 0;

/** Định lượng 1 phần của món: nguyên liệu + lượng dùng → giá vốn, % lãi. */
export function RecipeModal({ item, onClose, onSaved }: { item: MenuItem; onClose: () => void; onSaved: () => void }) {
  const { notify } = useUi();
  const ingredients = useApi<Ingredient[]>('/api/ingredients');
  const recipe = useApi<{ lines: RecipeLine[]; unit_cost: number }>(`/api/menu/${item.id}/recipe`);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (recipe.data && rows === null) {
      setRows(recipe.data.lines.length
        ? recipe.data.lines.map((l) => ({ key: ++seq, ingredientId: String(l.ingredient_id), quantity: String(l.quantity) }))
        : [{ key: ++seq, ingredientId: '', quantity: '' }]);
    }
  }, [recipe.data, rows]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const ings = ingredients.data ?? [];
  const unitCost = (id: string) => {
    const i = ings.find((x) => String(x.id) === id);
    return i && i.total_qty > 0 ? i.total_cost / i.total_qty : 0;
  };
  const list = rows ?? [];
  const lineCost = (r: Row) => (Number(r.quantity) || 0) * unitCost(r.ingredientId);
  const total = Math.round(list.reduce((s, r) => s + lineCost(r), 0));
  const margin = item.price ? Math.round(((item.price - total) / item.price) * 100) : null;
  const set = (k: number, patch: Partial<Row>) => setRows((rs) => rs!.map((r) => (r.key === k ? { ...r, ...patch } : r)));

  const save = async () => {
    const lines = list.filter((r) => r.ingredientId && Number(r.quantity) > 0)
      .map((r) => ({ ingredientId: Number(r.ingredientId), quantity: Number(r.quantity) }));
    if (list.some((r) => r.ingredientId && !(Number(r.quantity) > 0))) return notify('Lượng nguyên liệu phải lớn hơn 0.');
    setBusy(true);
    try {
      await api(`/api/menu/${item.id}/recipe`, { method: 'PUT', json: { lines } });
      notify(lines.length ? 'Đã lưu định lượng món.' : 'Đã xoá định lượng món.');
      onSaved();
      onClose();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide" role="dialog" aria-modal="true" aria-label={`Định lượng ${item.name}`}>
        <h2>Định lượng 1 phần · {item.name}</h2>
        <p>Nhập lượng nguyên liệu cho <b>1 phần</b> (theo đơn vị của nguyên liệu trong kho). Giá vốn tính theo giá nhập bình quân.</p>
        {(recipe.error || ingredients.error) && <div className="error-box" style={{ marginTop: 12 }}>{recipe.error || ingredients.error}</div>}
        {!rows || !ingredients.data ? <Empty title="Đang tải…" /> : !ings.length ? (
          <Empty title="Kho chưa có nguyên liệu" hint="Vào trang Nhập kho để thêm nguyên liệu trước." />
        ) : (
          <>
            <div className="recipe-rows">
              <div className="recipe-row head"><span>Nguyên liệu</span><span>Lượng / phần</span><span className="num">Chi phí</span><span /></div>
              {list.map((r) => {
                const ing = ings.find((x) => String(x.id) === r.ingredientId);
                return (
                  <div className="recipe-row" key={r.key}>
                    <select className="input" aria-label="Nguyên liệu" value={r.ingredientId} onChange={(e) => set(r.key, { ingredientId: e.target.value })}>
                      <option value="">— Chọn —</option>
                      {ings.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}
                    </select>
                    <div className="qty-unit">
                      <input className="input" type="number" min={0} step="any" inputMode="decimal" aria-label="Lượng" placeholder="0"
                        value={r.quantity} onChange={(e) => set(r.key, { quantity: e.target.value })} />
                      <span>{ing?.unit ?? ''}</span>
                    </div>
                    <span className="num">{money(lineCost(r))}</span>
                    <button type="button" className="fb-del" aria-label="Bỏ dòng" onClick={() => setRows((rs) => rs!.filter((x) => x.key !== r.key))}>✕</button>
                  </div>
                );
              })}
            </div>
            <button type="button" className="btn ghost small" style={{ marginTop: 8 }}
              onClick={() => setRows((rs) => [...rs!, { key: ++seq, ingredientId: '', quantity: '' }])}>+ Thêm nguyên liệu</button>
            <div className="total-box">
              <div className="total-row"><span>Giá bán</span><span>{money(item.price)}</span></div>
              <div className="total-row"><span>Giá vốn 1 phần</span><span>{money(total)}</span></div>
              <div className="total-final"><span>Lãi gộp / phần</span>
                <span style={{ color: margin !== null && margin < 55 ? 'var(--red)' : undefined }}>
                  {money(item.price - total)}{margin !== null && <small> ({numberVi(margin)}%)</small>}
                </span>
              </div>
              {margin !== null && total > 0 && (
                <div className="hint" style={{ marginTop: 6 }}>
                  {total / item.price > 0.35 ? `Giá vốn đang ${Math.round((total / item.price) * 100)}% giá bán (nên ≤ 35%). Giá gợi ý: ${money(Math.ceil(total / 0.35 / 1000) * 1000)}.` : 'Giá vốn trong mức tốt (≤ 35% giá bán).'}
                </div>
              )}
            </div>
          </>
        )}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>Huỷ</button>
          <button type="button" className="btn primary" disabled={busy || !rows} onClick={save}>{busy ? 'Đang lưu…' : 'Lưu định lượng'}</button>
        </div>
      </div>
    </div>
  );
}
