'use client';

import { useState } from 'react';
import type { ImportSummary, Ingredient } from '@/lib/types';
import { DateRange } from '@/components/DateRange';
import { Empty, useMounted, api, dateVi, money, monthStartIso, numberVi, todayIso, useApi, useUi } from '@/components/ui';

const UNITS = ['kg', 'g', 'lít', 'ml', 'cái', 'hộp', 'gói', 'chai', 'thùng', 'bao'];

// Trang mặc định lọc theo ngày hôm nay; HTML prerender mang ngày lúc build nên chỉ vẽ ở trình duyệt
export default function InventoryPageGate() {
  return useMounted() ? <InventoryPage /> : <Empty icon="⏳" title="Đang tải…" />;
}

function InventoryPage() {
  const { notify, confirm, form } = useUi();
  const [from, setFrom] = useState(monthStartIso);
  const [to, setTo] = useState(todayIso);
  const [filterIng, setFilterIng] = useState('');
  const summary = useApi<ImportSummary>(`/api/imports?from=${from}&to=${to}${filterIng ? `&ingredientId=${filterIng}` : ''}`);
  const ingredients = useApi<Ingredient[]>('/api/ingredients');

  // Form phiếu nhập
  const [ingId, setIngId] = useState('new');
  const [newName, setNewName] = useState('');
  const [unit, setUnit] = useState('kg');
  const [qty, setQty] = useState('');
  const [mode, setMode] = useState<'unit' | 'total'>('unit');
  const [unitPrice, setUnitPrice] = useState('');
  const [totalInput, setTotalInput] = useState('');
  const [date, setDate] = useState(todayIso);
  const [supplier, setSupplier] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const ingList = ingredients.data ?? [];
  const selected = ingList.find((i) => String(i.id) === ingId);
  const q = Number(qty) || 0;
  const lineTotal = mode === 'unit' ? Math.round(q * (Number(unitPrice) || 0)) : Math.floor(Number(totalInput) || 0);
  const derivedUnitPrice = mode === 'total' && q > 0 ? Math.round(lineTotal / q) : 0;

  const reloadAll = () => Promise.all([summary.reload(), ingredients.reload()]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(q > 0)) return notify('Số lượng phải lớn hơn 0.');
    if (!(lineTotal > 0)) return notify(mode === 'unit' ? 'Hãy nhập đơn giá.' : 'Hãy nhập thành tiền.');
    setBusy(true);
    try {
      await api('/api/imports', {
        method: 'POST',
        json: {
          ...(selected ? { ingredientId: selected.id } : { ingredientName: newName, unit }),
          quantity: q,
          ...(mode === 'unit' ? { unitPrice } : { total: totalInput }),
          date, supplier, note,
        },
      });
      notify(`Đã nhập kho: ${money(lineTotal)}`);
      setQty(''); setUnitPrice(''); setTotalInput(''); setNote(''); setNewName('');
      await reloadAll();
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const removeImport = async (id: number, label: string) => {
    if (!(await confirm({ title: 'Xoá phiếu nhập', text: `Xoá phiếu nhập "${label}"?`, confirmText: 'Xoá', danger: true }))) return;
    try {
      await api(`/api/imports/${id}`, { method: 'DELETE' });
      notify('Đã xoá phiếu nhập.');
      await reloadAll();
    } catch (err) {
      notify((err as Error).message);
    }
  };

  const editIngredient = async (i: Ingredient) => {
    const v = await form({
      title: 'Sửa nguyên liệu', confirmText: 'Lưu',
      fields: [
        { name: 'name', label: 'Tên nguyên liệu', value: i.name, required: true },
        { name: 'unit', label: 'Đơn vị', value: i.unit, required: true },
      ],
    });
    if (!v) return;
    try {
      await api(`/api/ingredients/${i.id}`, { method: 'PATCH', json: v });
      notify('Đã cập nhật nguyên liệu.');
      await reloadAll();
    } catch (err) {
      notify((err as Error).message);
    }
  };

  const removeIngredient = async (i: Ingredient) => {
    if (!(await confirm({ title: 'Xoá nguyên liệu', text: `Xoá "${i.name}"?`, confirmText: 'Xoá', danger: true }))) return;
    try {
      await api(`/api/ingredients/${i.id}`, { method: 'DELETE' });
      notify('Đã xoá nguyên liệu.');
      await reloadAll();
    } catch (err) {
      notify((err as Error).message);
    }
  };

  const s = summary.data;
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

  return (
    <>
      <section className="stats">
        <div className="stat"><div><div className="stat-label">Tổng tiền nhập kho</div><div className="stat-note">{dateVi(from)} – {dateVi(to)}</div></div><div className="stat-value">{money(s?.total_cost)}</div></div>
        <div className="stat"><div><div className="stat-label">Số phiếu nhập</div><div className="stat-note">{s?.by_ingredient.length ?? 0} loại nguyên liệu</div></div><div className="stat-value">{s?.count ?? 0}</div></div>
        <div className="stat"><div><div className="stat-label">Trung bình / ngày</div><div className="stat-note">Trong {days} ngày</div></div><div className="stat-value">{money(s ? Math.round(s.total_cost / days) : 0)}</div></div>
      </section>

      <main className="layout wide">
        <div className="stack">
          <section className="panel">
            <h2>Phiếu nhập kho</h2>
            <p className="sub">Ghi lại mỗi lần mua nguyên liệu. Thành tiền tự tính = số lượng × đơn giá.</p>
            <form onSubmit={submit}>
              <div className="field">
                <label htmlFor="ing">Nguyên liệu</label>
                <select id="ing" value={ingId} onChange={(e) => setIngId(e.target.value)}>
                  <option value="new">＋ Nguyên liệu mới…</option>
                  {ingList.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}
                </select>
              </div>
              {!selected && (
                <div className="row2">
                  <div className="field">
                    <label htmlFor="newName">Tên nguyên liệu mới</label>
                    <input id="newName" placeholder="Ví dụ: Bột mì" maxLength={100} required value={newName} onChange={(e) => setNewName(e.target.value)} />
                  </div>
                  <div className="field">
                    <label htmlFor="unit">Đơn vị</label>
                    <input id="unit" list="units" maxLength={20} required value={unit} onChange={(e) => setUnit(e.target.value)} />
                    <datalist id="units">{UNITS.map((u) => <option key={u} value={u} />)}</datalist>
                  </div>
                </div>
              )}
              <div className="row2">
                <div className="field">
                  <label htmlFor="qty">Số lượng ({selected?.unit ?? unit})</label>
                  <input id="qty" type="number" min={0.001} step="any" required value={qty} onChange={(e) => setQty(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="date">Ngày nhập</label>
                  <input id="date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
                </div>
              </div>
              <div className="field">
                <div className="toggle" role="tablist">
                  <button type="button" className={mode === 'unit' ? 'on' : ''} onClick={() => setMode('unit')}>Nhập đơn giá</button>
                  <button type="button" className={mode === 'total' ? 'on' : ''} onClick={() => setMode('total')}>Nhập thành tiền</button>
                </div>
                {mode === 'unit' ? (
                  <input aria-label="Đơn giá" type="number" min={1} step={1} placeholder={`Đơn giá (đ / ${selected?.unit ?? unit})`} value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} />
                ) : (
                  <input aria-label="Thành tiền" type="number" min={1} step={1} placeholder="Tổng tiền đã trả (đ)" value={totalInput} onChange={(e) => setTotalInput(e.target.value)} />
                )}
              </div>
              <div className="row2">
                <div className="field">
                  <label htmlFor="supplier">Nhà cung cấp</label>
                  <input id="supplier" maxLength={150} placeholder="Không bắt buộc" value={supplier} onChange={(e) => setSupplier(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="note">Ghi chú</label>
                  <input id="note" maxLength={300} placeholder="Không bắt buộc" value={note} onChange={(e) => setNote(e.target.value)} />
                </div>
              </div>
              <div className="total-box">
                <div className="total-row"><span>Số lượng</span><span>{numberVi(q)} {selected?.unit ?? unit}</span></div>
                <div className="total-row"><span>Đơn giá</span><span>{money(mode === 'unit' ? Number(unitPrice) || 0 : derivedUnitPrice)}</span></div>
                <div className="total-final"><span>Thành tiền</span><span>{money(lineTotal)}</span></div>
              </div>
              <button className="btn primary full" disabled={busy}>📦 {busy ? 'Đang lưu…' : 'Lưu phiếu nhập'}</button>
            </form>
          </section>

          <section className="panel">
            <h2>Nguyên liệu</h2>
            <p className="sub">Tổng đã nhập từ trước tới nay.</p>
            {!ingList.length ? <Empty icon="🥚" title="Chưa có nguyên liệu" hint="Tạo khi lưu phiếu nhập đầu tiên." /> : (
              <div className="customer-list">
                {ingList.map((i) => (
                  <div className="menu-row" key={i.id}>
                    <div>
                      <div className="menu-name">{i.name}</div>
                      <div className="customer-meta">{numberVi(i.total_qty)} {i.unit} · {money(i.total_cost)}</div>
                    </div>
                    <div className="customer-buttons" style={{ margin: 0 }}>
                      <button className="btn ghost small" onClick={() => editIngredient(i)}>Sửa</button>
                      <button className="btn danger small" onClick={() => removeIngredient(i)}>Xoá</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <section className="panel">
          <div className="section-title"><h2>Tiền nhập kho theo kỳ</h2></div>
          <DateRange from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
          <div className="filters" style={{ margin: '10px 0 16px' }}>
            <label>Nguyên liệu
              <select value={filterIng} onChange={(e) => setFilterIng(e.target.value)}>
                <option value="">Tất cả</option>
                {ingList.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
            </label>
          </div>
          {summary.error && <div className="error-box">{summary.error}</div>}

          <h3 style={{ fontSize: 15, margin: '6px 0 10px' }}>Tổng theo nguyên liệu</h3>
          {!s ? <Empty icon="⏳" title="Đang tải…" /> : !s.by_ingredient.length ? (
            <Empty icon="📦" title="Không có phiếu nhập trong kỳ này" />
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>Nguyên liệu</th><th className="num">Số lượng</th><th className="num">Thành tiền</th><th className="num">Tỷ trọng</th></tr></thead>
                <tbody>
                  {s.by_ingredient.map((g) => (
                    <tr key={g.ingredient_id}>
                      <td>{g.name}</td>
                      <td className="num">{numberVi(g.quantity)} {g.unit}</td>
                      <td className="num">{money(g.total)}</td>
                      <td className="num muted">{s.total_cost ? Math.round((g.total / s.total_cost) * 100) : 0}%</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><td>Tổng cộng</td><td /><td className="num">{money(s.total_cost)}</td><td className="num">100%</td></tr></tfoot>
              </table>
            </div>
          )}

          {!!s?.imports.length && (
            <>
              <h3 style={{ fontSize: 15, margin: '22px 0 10px' }}>Chi tiết phiếu nhập</h3>
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>Ngày</th><th>Nguyên liệu</th><th className="num">SL</th><th className="num">Đơn giá</th><th className="num">Thành tiền</th><th>NCC / ghi chú</th><th /></tr></thead>
                  <tbody>
                    {s.imports.map((x) => (
                      <tr key={x.id}>
                        <td>{dateVi(x.imported_at)}</td>
                        <td>{x.ingredient_name}</td>
                        <td className="num">{numberVi(x.quantity)} {x.unit}</td>
                        <td className="num">{money(x.unit_price)}</td>
                        <td className="num"><b>{money(x.total)}</b></td>
                        <td className="muted">{[x.supplier, x.note].filter(Boolean).join(' · ') || '—'}</td>
                        <td><button className="btn danger small" onClick={() => removeImport(x.id, `${x.ingredient_name} ${dateVi(x.imported_at)}`)}>Xoá</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </main>
    </>
  );
}
