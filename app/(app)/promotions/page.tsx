'use client';

import { useState } from 'react';
import type { MenuItem } from '@/lib/types';
import { PROMO_STATE_LABEL, promoSummary, scheduleSummary, type Promo } from '@/lib/promotions';
import { Icon } from '@/components/icons';
import { PromoEditor, STATE_BADGE, stateOf, usePromos } from '@/components/promos';
import { Empty, FilterChips, MoreMenu, api, money, useApi, useIsOwner, useOpenParams, useUi } from '@/components/ui';

type Filter = 'live' | 'all' | 'ended';

export default function PromotionsPage() {
  const { promos, now, error, data, reload } = usePromos();
  const menu = useApi<MenuItem[]>('/api/menu').data ?? [];
  const { notify, confirm } = useUi();
  const isOwner = useIsOwner();
  const [filter, setFilter] = useState<Filter>('live');
  const [editing, setEditing] = useState<{ promo?: Promo; copy?: boolean } | null>(null);
  useOpenParams((p) => { if (p.has('add')) setEditing({}); });

  const menuName = (id: number) => menu.find((m) => m.id === id)?.name;
  const isLive = (p: Promo) => !['ended', 'off'].includes(stateOf(p, now));
  const list = promos.filter((p) => filter === 'all' || (filter === 'live' ? isLive(p) : !isLive(p)));
  const running = promos.filter((p) => stateOf(p, now) === 'running').length;

  const run = async (fn: () => Promise<string>) => {
    try {
      notify(await fn());
      await reload();
    } catch (e) {
      notify((e as Error).message, 'err');
    }
  };
  const toggle = (p: Promo) => run(async () => {
    await api(`/api/promotions/${p.id}`, { method: 'PATCH', json: { active: !p.active } });
    return p.active ? `Đã tắt "${p.name}".` : `Đã bật "${p.name}".`;
  });
  const remove = async (p: Promo) => {
    if (!(await confirm({ title: 'Xoá khuyến mãi', text: `Xoá "${p.name}"? Đơn đã áp vẫn giữ số tiền đã giảm.`, confirmText: 'Xoá', danger: true }))) return;
    run(async () => {
      await api(`/api/promotions/${p.id}`, { method: 'DELETE' });
      return 'Đã xoá khuyến mãi.';
    });
  };

  return (
    <>
      <div className="toolbar">
        <FilterChips label="Lọc khuyến mãi" value={filter} onChange={setFilter} options={[
          { key: 'live', label: 'Đang / sắp chạy', count: promos.filter(isLive).length },
          { key: 'ended', label: 'Đã dừng', count: promos.filter((p) => !isLive(p)).length },
          { key: 'all', label: 'Tất cả', count: promos.length },
        ]} />
        {isOwner && <button className="btn secondary push" onClick={() => setEditing({})}><Icon name="plus" size={16} strokeWidth={2.6} />Tạo khuyến mãi</button>}
      </div>
      {data && <p className="hint promo-now">{running ? <>Đang có <b>{running}</b> khuyến mãi chạy, tự áp vào đơn mới.</> : 'Lúc này không có khuyến mãi nào đang chạy.'} Giờ quán: {now.slice(11, 16)}</p>}
      {error && <div className="error-box">{error}</div>}
      {!data ? !error && <Empty title="Đang tải…" /> : !list.length ? (
        <Empty coat="cam" pose="sit" title={promos.length ? 'Không có khuyến mãi nào ở đây' : 'Chưa có khuyến mãi'}
          hint={promos.length ? undefined : 'Soạn sẵn khuyến mãi, đặt giờ bắt đầu và kết thúc, app sẽ tự áp vào đơn.'}>
          {isOwner && !promos.length && <button className="btn primary" onClick={() => setEditing({})}>Tạo khuyến mãi</button>}
        </Empty>
      ) : (
        <div className="cards">
          {list.map((p) => {
            const st = stateOf(p, now);
            return (
              <article key={p.id} className={'card promo-card' + (st === 'ended' || st === 'off' ? ' dim' : '')}>
                <div className="order-top">
                  <div className="customer-name">{p.name}</div>
                  <span className={STATE_BADGE[st]}>{PROMO_STATE_LABEL[st]}</span>
                </div>
                <div className="promo-what">{promoSummary(p, menuName)}</div>
                <div className="customer-meta"><Icon name="bell" size={13} /> {scheduleSummary(p)}{!p.auto_apply && ' · chọn tay'}</div>
                <div className="customer-meta">{p.used_orders ? <>Đã dùng {p.used_orders} đơn · giảm {money(p.used_amount)}</> : 'Chưa có đơn nào dùng'}</div>
                {isOwner && <div className="card-foot">
                  {st !== 'ended' && <button className={'btn small ' + (p.active ? 'ghost' : 'secondary')} onClick={() => toggle(p)}>{p.active ? 'Tắt' : 'Bật'}</button>}
                  <button className="btn small ghost" onClick={() => setEditing({ promo: p })}><Icon name="pencil" size={14} />Sửa</button>
                  <MoreMenu label={`Thao tác với ${p.name}`} items={[
                    { label: 'Nhân bản', icon: 'plus', owner: true, onClick: () => setEditing({ promo: p, copy: true }) },
                    { label: 'Xoá', icon: 'x', danger: true, owner: true, onClick: () => remove(p) },
                  ]} />
                </div>}
              </article>
            );
          })}
        </div>
      )}
      {editing && <PromoEditor promo={editing.promo} copy={editing.copy} menu={menu} now={now} onClose={() => setEditing(null)} onSaved={reload} />}
    </>
  );
}
