'use client';

import { useRef, useState } from 'react';
import { THRESHOLD, type Customer } from '@/lib/types';
import { Empty, api, money, useApi, useUi } from '@/components/ui';
import { FeedbackHistoryModal, Stars } from '@/components/feedback';

export default function CustomersPage() {
  const { data, error, reload } = useApi<Customer[]>('/api/customers');
  const { notify, confirm, form } = useUi();
  const [name, setName] = useState('');
  const [initial, setInitial] = useState('0');
  const [search, setSearch] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const [fbFor, setFbFor] = useState<Customer | null>(null);
  const customers = data ?? [];

  const run = async (fn: () => Promise<string | void>) => {
    try {
      const msg = await fn();
      if (msg) notify(msg);
      await reload();
    } catch (e) {
      notify((e as Error).message);
    }
  };

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      const c = await api<Customer>('/api/customers', { method: 'POST', json: { name, initialAmount: initial || 0 } });
      setName('');
      setInitial('0');
      return c.pending ? `Khách đủ điều kiện đổi ${c.pending} lượt quà.` : 'Đã thêm khách hàng.';
    });
  };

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
    });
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

  const importBackup = async (file: File) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      return notify('File không hợp lệ. Hãy chọn file JSON đã xuất từ app.');
    }
    if (!(await confirm({
      title: 'Nhập bản sao lưu',
      text: 'Dữ liệu khách hàng, thực đơn và đơn hàng hiện tại trên máy chủ sẽ bị THAY THẾ bằng dữ liệu trong file. Tiếp tục?',
      confirmText: 'Nhập dữ liệu', danger: true,
    }))) return;
    run(async () => {
      const r = await api<{ customers: number; menu: number; orders: number }>('/api/backup', { method: 'POST', json: parsed });
      return `Đã nhập ${r.customers} khách, ${r.menu} món, ${r.orders} đơn.`;
    });
  };

  const q = search.trim().toLocaleLowerCase('vi');
  const filtered = customers.filter((c) => c.name.toLocaleLowerCase('vi').includes(q));
  const totalStars = customers.reduce((s, c) => s + c.pending, 0);

  return (
    <>
      <section className="stats">
        <div className="stat"><div><div className="stat-label">Tổng khách hàng</div><div className="stat-note">Lưu trên máy chủ</div></div><div className="stat-value">{customers.length}</div></div>
        <div className="stat"><div><div className="stat-label">Khách chờ đổi quà</div><div className="stat-note">Đủ điều kiện nhận quà</div></div><div className="stat-value">{customers.filter((c) => c.pending > 0).length}</div></div>
        <div className="stat"><div><div className="stat-label">Lượt quà đang chờ</div><div className="stat-note">{money(THRESHOLD)} = 1 lượt</div></div><div className="stat-value">{totalStars}</div></div>
      </section>

      <main className="layout">
        <section className="panel">
          <h2>Thêm khách hàng</h2>
          <p className="sub">Tạo hồ sơ một lần, sau đó cộng tiền mỗi lần khách mua.</p>
          <form onSubmit={add}>
            <div className="field">
              <label htmlFor="customerName">Tên khách hàng</label>
              <input id="customerName" placeholder="Ví dụ: Nguyễn An" maxLength={100} required value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="initialAmount">Tiền tích luỹ ban đầu (đ)</label>
              <input id="initialAmount" type="number" min={0} step={1} value={initial} onChange={(e) => setInitial(e.target.value)} />
            </div>
            <button className="btn primary full" type="submit">Thêm khách hàng</button>
          </form>

          <hr style={{ border: 0, borderTop: '1px solid var(--line)', margin: '20px 0' }} />
          <h2>Sao lưu dữ liệu</h2>
          <p className="sub">Xuất toàn bộ dữ liệu ra file JSON, hoặc nhập file sao lưu (kể cả file từ bản app cũ chạy trên trình duyệt).</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <a className="btn secondary" href="/api/backup" download>Xuất JSON</a>
            <button className="btn ghost" type="button" onClick={() => fileRef.current?.click()}>Nhập bản sao lưu</button>
            <input ref={fileRef} type="file" accept=".json,application/json" hidden
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importBackup(f); }} />
          </div>
        </section>

        <section className="panel">
          <div className="table-head">
            <div><h2>Danh sách khách hàng</h2><p className="sub" style={{ margin: '5px 0 0' }}>Cộng tiền mua và xác nhận đổi quà tại đây.</p></div>
            <input className="search" placeholder="Tìm tên khách..." aria-label="Tìm tên khách" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {error && <div className="error-box">{error}</div>}
          <div className="customer-list">
            {!data ? <Empty icon="⏳" title="Đang tải…" /> : !filtered.length ? (
              <Empty icon="👋" title={customers.length ? 'Không tìm thấy khách hàng' : 'Chưa có khách hàng nào'}
                hint={customers.length ? 'Thử tìm bằng tên khác.' : 'Thêm khách hàng để bắt đầu.'} />
            ) : filtered.map((c) => {
              const ready = c.pending > 0;
              const percent = Math.min(100, (c.balance / THRESHOLD) * 100);
              return (
                <article key={c.id} className={'customer' + (ready ? ' ready' : '')}>
                  <div>
                    <div className="customer-name">{c.name} <Stars value={c.avg_rating} count={c.feedback_count} /></div>
                    <div className="customer-meta">
                      {ready ? `Đang chờ đổi ${c.pending} lượt quà` : `Còn ${money(THRESHOLD - c.balance)} để đạt sao tiếp theo`}
                    </div>
                    <div className="progress"><span style={{ width: `${percent}%` }} /></div>
                    <div className="progress-row"><span>{money(c.balance)} / {money(THRESHOLD)}</span><span>{Math.floor(percent)}%</span></div>
                  </div>
                  <div className="customer-right">
                    {ready
                      ? <div className="stars">Đủ điều kiện{c.pending > 1 ? ` · ${c.pending} lượt` : ''}</div>
                      : <><div className="money">{money(c.balance)}</div><div className="customer-meta">Tiền tích luỹ</div></>}
                    <div className="customer-buttons">
                      {ready && <button className="btn primary small" onClick={() => redeem(c)}>Đổi quà</button>}
                      <button className="btn secondary small" onClick={() => addMoney(c)}>Cộng tiền</button>
                      <button className="btn ghost small" onClick={() => setFbFor(c)}>Feedback</button>
                      <button className="btn ghost small" onClick={() => rename(c)}>Sửa tên</button>
                      <button className="btn danger small" onClick={() => remove(c)}>Xoá</button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      </main>
      {fbFor && (
        <FeedbackHistoryModal title={`Feedback · ${fbFor.name}`}
          query={`customerId=${fbFor.id}&customer=${encodeURIComponent(fbFor.name)}`}
          addFor={{ customerId: fbFor.id, customerName: fbFor.name }} onClose={() => setFbFor(null)} onChanged={reload} />
      )}
    </>
  );
}
