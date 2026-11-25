'use client';

import { useState } from 'react';
import type { MenuItem } from '@/lib/types';
import { hasSizes } from '@/lib/sizes';
import { Icon } from '@/components/icons';
import { Empty, FilterChips, MoreMenu, api, money, useApi, useIsOwner, useOpenParams, useUi } from '@/components/ui';
import { FeedbackHistoryModal, Stars } from '@/components/feedback';
import { RecipeModal } from '@/components/recipe';

export default function MenuPage() {
  const { data, error, reload } = useApi<MenuItem[]>('/api/menu');
  const { notify, confirm, form } = useUi();
  const isOwner = useIsOwner();
  const [filter, setFilter] = useState<'all' | 'norecipe'>('all');
  const [search, setSearch] = useState('');
  const [recipeFor, setRecipeFor] = useState<MenuItem | null>(null);
  const [fbFor, setFbFor] = useState<MenuItem | null>(null);
  const menu = data ?? [];

  const run = async (fn: () => Promise<string>) => {
    try {
      notify(await fn());
      await reload();
    } catch (e) {
      notify((e as Error).message, 'err');
    }
  };

  const add = async () => {
    const v = await form({
      title: 'Thêm món', confirmText: 'Thêm món',
      fields: [
        { name: 'name', label: 'Tên món', placeholder: 'Ví dụ: Pate cá hồi', required: true },
        { name: 'price', label: 'Giá món / size vừa (đ)', type: 'number', min: 0, step: 1, placeholder: 'Ví dụ: 25000', required: true },
        { name: 'price_small', label: 'Giá size nhỏ (để trống nếu không có)', type: 'number', min: 1, step: 1 },
        { name: 'price_large', label: 'Giá size to (để trống nếu không có)', type: 'number', min: 1, step: 1 },
      ],
    });
    if (!v) return;
    run(async () => {
      await api('/api/menu', { method: 'POST', json: v });
      return 'Đã thêm món vào thực đơn.';
    });
  };
  useOpenParams((p) => {
    if (p.get('filter') === 'norecipe') setFilter('norecipe');
    if (p.has('add')) add();
  });
  const edit = async (m: MenuItem) => {
    const v = await form({
      title: 'Sửa món', confirmText: 'Lưu',
      fields: [
        { name: 'name', label: 'Tên món', value: m.name, required: true },
        { name: 'price', label: 'Giá món / size vừa (đ)', type: 'number', min: 0, step: 1, value: m.price, required: true },
        { name: 'price_small', label: 'Giá size nhỏ (để trống nếu không có)', type: 'number', min: 1, step: 1, value: m.price_small ?? undefined },
        { name: 'price_large', label: 'Giá size to (để trống nếu không có)', type: 'number', min: 1, step: 1, value: m.price_large ?? undefined },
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
  const list = menu.filter((m) => (filter === 'all' || !m.recipe_count) && m.name.toLocaleLowerCase('vi').includes(q));

  return (
    <>
      <div className="toolbar">
        <input className="search" type="search" placeholder="Tìm món…" aria-label="Tìm món" value={search} onChange={(e) => setSearch(e.target.value)} />
        <FilterChips label="Lọc món" value={filter} onChange={setFilter} options={[
          { key: 'all', label: 'Tất cả', count: menu.length },
          { key: 'norecipe', label: 'Chưa định lượng', count: menu.filter((m) => !m.recipe_count).length },
        ]} />
        {isOwner && <button className="btn secondary push" onClick={add}><Icon name="plus" size={16} strokeWidth={2.6} />Thêm món</button>}
      </div>
      {error && <div className="error-box">{error}</div>}
      {!data ? !error && <Empty title="Đang tải…" /> : !list.length ? (
        <Empty coat="moi" pose="eat" title={menu.length ? 'Không có món nào khớp' : 'Thực đơn đang trống'}
          hint={menu.length ? (filter === 'norecipe' && !q ? 'Món nào cũng có định lượng rồi.' : 'Thử tìm bằng tên khác.') : 'Thêm món đầu tiên cho boss.'} />
      ) : (
        <div className="cards">
          {list.map((m) => {
            const margin = m.price ? Math.round(((m.price - (m.unit_cost ?? 0)) / m.price) * 100) : 0;
            return (
              <article key={m.id} className="card">
                <div className="order-top">
                  <div className="customer-name">{m.name} <Stars value={m.avg_rating} count={m.feedback_count} /></div>
                  <div className="money">{money(m.price)}</div>
                </div>
                {hasSizes(m) && <div className="customer-meta">{[m.price_small != null && `Nhỏ ${money(m.price_small)}`, `Vừa ${money(m.price)}`, m.price_large != null && `To ${money(m.price_large)}`].filter(Boolean).join(' · ')}</div>}
                <div className="customer-meta">
                  {m.recipe_count ? <>Giá vốn {money(m.unit_cost)} · <b style={{ color: m.price && (m.unit_cost ?? 0) / m.price > 0.45 ? 'var(--red)' : 'var(--brand-text)' }}>lãi {margin}%</b></> : 'Chưa có định lượng nên chưa tính được lãi'}
                </div>
                <div className="card-foot">
                  {isOwner && <button className={'btn small ' + (m.recipe_count ? 'ghost' : 'secondary')} onClick={() => setRecipeFor(m)}>{m.recipe_count ? 'Sửa định lượng' : 'Thêm định lượng'}</button>}
                  <MoreMenu label={`Thao tác với ${m.name}`} items={[
                    { label: 'Sửa tên, giá', icon: 'pencil', owner: true, onClick: () => edit(m) },
                    { label: 'Feedback', icon: 'chat', onClick: () => setFbFor(m) },
                    { label: 'Xoá món', icon: 'x', danger: true, owner: true, onClick: () => remove(m) },
                  ]} />
                </div>
              </article>
            );
          })}
        </div>
      )}
      {recipeFor && <RecipeModal item={recipeFor} onClose={() => setRecipeFor(null)} onSaved={reload} />}
      {fbFor && (
        <FeedbackHistoryModal title={`Feedback · ${fbFor.name}`} query={`menuItemId=${fbFor.id}`}
          addFor={{ menuItemId: fbFor.id, itemName: fbFor.name }} onClose={() => setFbFor(null)} onChanged={reload} />
      )}
    </>
  );
}
