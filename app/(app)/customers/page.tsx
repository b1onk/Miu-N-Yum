'use client';

import { useState } from 'react';
import { THRESHOLD, type Customer } from '@/lib/types';
import { Cat } from '@/components/cats';
import { Icon } from '@/components/icons';
import { Empty, FilterChips, MoreMenu, api, money, useApi, useOpenParams, useUi } from '@/components/ui';
import { FeedbackHistoryModal, Stars } from '@/components/feedback';

const COATS = ['cam', 'den', 'ca', 'moi'] as const;
export default function CustomersPage() {
  const { data, error, reload } = useApi<Customer[]>('/api/customers');
  const { notify, confirm, form } = useUi();
  const [filter, setFilter] = useState<'all' | 'ready'>('all');
  const [search, setSearch] = useState('');
  const [fbFor, setFbFor] = useState<Customer | null>(null);
  const customers = data ?? [];

  const run = async (fn: () => Promise<string | void>, kind: 'ok' | 'love' = 'ok') => {
    try {
      const msg = await fn();
      if (msg) notify(msg, kind);
      await reload();
    } catch (e) {
      notify((e as Error).message, 'err');
    }
  };

  const add = async () => {
    const v = await form({
      title: 'Thêm khách hàng', confirmText: 'Thêm khách',
      fields: [
        { name: 'name', label: 'Tên khách hàng', placeholder: 'Ví dụ: Nguyễn An', required: true },
        { name: 'initial', label: 'Tiền tích luỹ ban đầu (đ)', type: 'number', min: 0, step: 1, value: 0 },
      ],
    });
    if (!v) return;
    run(async () => {
      const c = await api<Customer>('/api/customers', { method: 'POST', json: { name: v.name, initialAmount: v.initial || 0 } });
      return c.pending ? `Khách đủ điều kiện đổi ${c.pending} lượt quà.` : 'Đã thêm khách hàng.';
    });
  };
  useOpenParams((p) => {
    if (p.get('filter') === 'ready') setFilter('ready');
    if (p.has('add')) add();
  });
  const addMoney = async (c: Customer) => {
    const v = await form({
      title: 'Cộng tiền mua thêm',
      text: `Khách: ${c.name}`,
      confirmText: 'Cộng tiền',
      fields: [{ name: 'amount', label: 'Số tiền (đ)', type: 'number', min: 1, step: 1, required: true }],
    });
    if (!v) return;
    run(async () => {
      const r = await api<Customer>(`/api/customers/${c.id}`, { method: 'PATCH', json: { action: 'addMoney', amount: v.amount } });
      return r.pending ? `Khách đủ điều kiện đổi ${r.pending} lượt quà.` : 'Đã cộng tiền mua hàng.';
    });
  };

  const redeem = async (c: Customer) => {
    if (!(await confirm({
      title: 'Xác nhận đổi quà',
      text: `Xác nhận khách ${c.name} đã nhận ${c.pending} lượt quà? Tiền dư sẽ được giữ lại để tích tiếp.`,
      confirmText: 'Xác nhận đổi quà', cancelText: 'Để sau',
    }))) return;
    run(async () => {
      await api(`/api/customers/${c.id}`, { method: 'PATCH', json: { action: 'redeem' } });
      return `Đã xác nhận đổi ${c.pending} lượt quà. Tiền dư được giữ nguyên.`;
    }, 'love');
  };

  const rename = async (c: Customer) => {
    const v = await form({ title: 'Sửa tên khách hàng', confirmText: 'Lưu', fields: [{ name: 'name', label: 'Tên khách', value: c.name, required: true }] });
    if (!v) return;
    run(async () => {
      await api(`/api/customers/${c.id}`, { method: 'PATCH', json: { action: 'rename', name: v.name } });
      return 'Đã cập nhật tên khách.';
    });
  };

  const remove = async (c: Customer) => {
    if (!(await confirm({ title: 'Xoá khách hàng', text: `Bạn có chắc muốn xoá khách ${c.name}?`, confirmText: 'Xoá', danger: true }))) return;
    run(async () => {
      await api(`/api/customers/${c.id}`, { method: 'DELETE' });
      return 'Đã xoá khách hàng.';
    });
  };

  const q = search.trim().toLocaleLowerCase('vi');
  const readyCount = customers.filter((c) => c.pending > 0).length;
  const gifts = customers.reduce((s, c) => s + c.pending, 0);
  const filtered = customers
    .filter((c) => (filter === 'all' || c.pending > 0) && c.name.toLocaleLowerCase('vi').includes(q))
    // Khách chờ đổi quà lên đầu
    .sort((a, b) => Number(b.pending > 0) - Number(a.pending > 0));

  return (
    <>
      <div className="toolbar">
        <input className="search" type="search" placeholder="Tìm tên khách…" aria-label="Tìm tên khách" value={search} onChange={(e) => setSearch(e.target.value)} />
        <FilterChips label="Lọc khách" value={filter} onChange={setFilter} options={[
          { key: 'all', label: 'Tất cả', count: customers.length },
          { key: 'ready', label: 'Chờ đổi quà', count: readyCount },
        ]} />
        <span className="toolbar-note">{gifts > 0 ? `${gifts} lượt quà đang chờ` : `${money(THRESHOLD)} = 1 lượt quà`}</span>
        <button className="btn secondary" onClick={add}><Icon name="plus" size={16} strokeWidth={2.6} />Thêm khách</button>
      </div>

      {error && <div className="error-box">{error}</div>}
      {!data ? !error && <Empty title="Đang tải…" /> : !filtered.length ? (
        <Empty coat="den" pose="wave" title={customers.length ? 'Không có khách nào khớp' : 'Chưa có khách hàng nào'}
          hint={customers.length ? (filter === 'ready' && !q ? 'Chưa ai đủ điểm đổi quà.' : 'Thử tìm bằng tên khác.') : 'Thêm khách để bắt đầu tích điểm.'} />
      ) : (
        <div className="cards">
          {filtered.map((c) => {
            const ready = c.pending > 0;
            const percent = Math.min(100, (c.balance / THRESHOLD) * 100);
            return (
              <article key={c.id} className={'card customer-card' + (ready ? ' ready' : '')}>
                <div className="customer-top">
                  <Cat coat={COATS[c.id % 4]} pose="head" mood={ready ? 'love' : 'happy'} size={48} />
                  <div>
                    <div className="customer-name">{c.name} <Stars value={c.avg_rating} count={c.feedback_count} /></div>
                    <div className="customer-meta">{ready ? <b className="gift">{c.pending} lượt quà chờ đổi</b> : `Còn ${money(THRESHOLD - c.balance)} để được quà`}</div>
                  </div>
                </div>
                <div className="progress paw"><span style={{ width: `${percent}%` }} /></div>
                <div className="progress-row"><span>{money(c.balance)} / {money(THRESHOLD)}</span><span>{Math.floor(percent)}%</span></div>
                <div className="card-foot">
                  {ready && <button className="btn primary small" onClick={() => redeem(c)}><Icon name="gift" size={15} />Đổi quà</button>}
                  <button className="btn secondary small" onClick={() => addMoney(c)}>Cộng tiền</button>
                  <MoreMenu label={`Thao tác với ${c.name}`} items={[
                    { label: 'Feedback', icon: 'chat', onClick: () => setFbFor(c) },
                    { label: 'Sửa tên', icon: 'pencil', onClick: () => rename(c) },
                    { label: 'Xoá khách', icon: 'x', danger: true, owner: true, onClick: () => remove(c) },
                  ]} />
                </div>
              </article>
            );
          })}
        </div>
      )}
      {fbFor && (
        <FeedbackHistoryModal title={`Feedback · ${fbFor.name}`}
          query={`customerId=${fbFor.id}&customer=${encodeURIComponent(fbFor.name)}`}
          addFor={{ customerId: fbFor.id, customerName: fbFor.name }} onClose={() => setFbFor(null)} onChanged={reload} />
      )}
    </>
  );
}