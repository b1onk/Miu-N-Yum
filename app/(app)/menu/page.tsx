'use client';

import { useState } from 'react';
import type { MenuItem } from '@/lib/types';
import { Empty, api, money, useApi, useUi } from '@/components/ui';
import { FeedbackHistoryModal, Stars } from '@/components/feedback';
import { RecipeModal } from '@/components/recipe';

export default function MenuPage() {
  const { data, error, reload } = useApi<MenuItem[]>('/api/menu');
  const { notify, confirm, form } = useUi();
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [search, setSearch] = useState('');
  const [recipeFor, setRecipeFor] = useState<MenuItem | null>(null);
  const [fbFor, setFbFor] = useState<MenuItem | null>(null);
  const menu = data ?? [];

  const run = async (fn: () => Promise<string>) => {
    try {
      notify(await fn());
      await reload();
    } catch (e) {
      notify((e as Error).message);
    }
  };

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      await api('/api/menu', { method: 'POST', json: { name, price } });
      setName('');
      setPrice('');
      return 'Đã thêm món vào thực đơn.';
    });
  };

  const edit = async (m: MenuItem) => {
    const v = await form({
      title: 'Sửa món', confirmText: 'Lưu',
      fields: [
        { name: 'name', label: 'Tên món', value: m.name, required: true },
        { name: 'price', label: 'Giá món (đ)', type: 'number', min: 0, step: 1000, value: m.price, required: true },
      ],
    });
    if (!v) return;
    run(async () => {
      await api(`/api/menu/${m.id}`, { method: 'PATCH', json: v });
      return 'Đã cập nhật món. Đơn cũ vẫn giữ giá cũ.';
    });
  };

  const remove = async (m: MenuItem) => {
    if (!(await confirm({ title: 'Xoá món', text: `Xoá món "${m.name}" khỏi thực đơn? Đơn đã lưu không bị ảnh hưởng.`, confirmText: 'Xoá', danger: true }))) return;
    run(async () => {
      await api(`/api/menu/${m.id}`, { method: 'DELETE' });
      return 'Đã xoá món.';
    });
  };

  const q = search.trim().toLocaleLowerCase('vi');
  const list = menu.filter((m) => m.name.toLocaleLowerCase('vi').includes(q));

  return (
    <main className="layout">
      <section className="panel">
        <h2>Thêm món vào thực đơn</h2>
        <p className="sub">Nhập tên món và giá. Món trong thực đơn sẽ được chọn nhanh khi lưu đơn.</p>
        <form onSubmit={add}>
          <div className="field">
            <label htmlFor="menuName">Tên món</label>
            <input id="menuName" placeholder="Ví dụ: Cà phê sữa" maxLength={100} required value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="menuPrice">Giá món (đ)</label>
            <input id="menuPrice" type="number" min={0} step={1} placeholder="Ví dụ: 25000" required value={price} onChange={(e) => setPrice(e.target.value)} />
          </div>
          <button className="btn primary full" type="submit">Thêm món</button>
        </form>
      </section>
      <section className="panel">
        <div className="table-head">
          <div><h2>Thực đơn</h2><p className="sub" style={{ margin: '5px 0 0' }}>{menu.length} món</p></div>
          <input className="search" placeholder="Tìm món..." aria-label="Tìm món" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {error && <div className="error-box">{error}</div>}
        <div className="customer-list">
          {!data ? <Empty icon="⏳" title="Đang tải…" /> : !list.length ? (
            <Empty icon="🍽️" title={menu.length ? 'Không tìm thấy món' : 'Thực đơn đang trống'}
              hint={menu.length ? 'Thử tìm bằng tên khác.' : 'Thêm món đầu tiên ở bên trái.'} />
          ) : list.map((m) => (
            <article key={m.id} className="menu-row">
              <div>
                <div className="menu-name">{m.name} <Stars value={m.avg_rating} count={m.feedback_count} /></div>
                <div className="menu-price">
                  {money(m.price)}
                  {m.recipe_count ? (
                    <> · Giá vốn {money(m.unit_cost)} · <span style={{ color: m.price && (m.unit_cost ?? 0) / m.price > 0.45 ? 'var(--red)' : undefined }}>
                      lãi {m.price ? Math.round(((m.price - (m.unit_cost ?? 0)) / m.price) * 100) : 0}%</span></>
                  ) : <span className="muted-chip">Chưa định lượng</span>}
                </div>
              </div>
              <div className="customer-buttons" style={{ margin: 0 }}>
                <button className="btn secondary small" onClick={() => setRecipeFor(m)}>Định lượng</button>
                <button className="btn ghost small" onClick={() => setFbFor(m)}>Feedback</button>
                <button className="btn ghost small" onClick={() => edit(m)}>Sửa</button>
                <button className="btn danger small" onClick={() => remove(m)}>Xoá</button>
              </div>
            </article>
          ))}
        </div>
      </section>
      {recipeFor && <RecipeModal item={recipeFor} onClose={() => setRecipeFor(null)} onSaved={reload} />}
      {fbFor && (
        <FeedbackHistoryModal title={`Feedback · ${fbFor.name}`} query={`menuItemId=${fbFor.id}`}
          addFor={{ menuItemId: fbFor.id, itemName: fbFor.name }} onClose={() => setFbFor(null)} onChanged={reload} />
      )}
    </main>
  );
}
