'use client';

import { useState } from 'react';
import type { ImportSummary, Ingredient } from '@/lib/types';
import { DateRange } from '@/components/DateRange';
import { CountUp } from '@/components/cats';
import { Icon } from '@/components/icons';
import { Empty, Modal, MoreMenu, useMounted, useOpenParams, api, dateVi, money, monthStartIso, numberVi, todayIso, useApi, useUi } from '@/components/ui';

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
  const [adding, setAdding] = useState(false);
  const [tab, setTab] = useState<'imports' | 'stock'>('stock');
  useOpenParams((p) => { if (p.has('add')) setAdding(true); });

  const ingList = ingredients.data ?? [];
  const selected = ingList.find((i) => String(i.id) === ingId);
  const q = Number(qty) || 0;
  const lineTotal = mode === 'unit' ? Math.round(q * (Number(unitPrice) || 0)) : Math.floor(Number(totalInput) || 0);
  const derivedUnitPrice = mode === 'total' && q > 0 ? Math.round(lineTotal / q) : 0;

  const openImport = (id: string) => { setIngId(id); setAdding(true); };

  const countStock = async (i: Ingredient) => {
    const v = await form({
      title: `Kiểm kho: ${i.name}`, confirmText: 'Lưu số thực tế',
      text: 'Nhập số lượng đang có thật. Tồn kho sẽ tính tiếp từ con số này.',
      fields: [{ name: 'quantity', label: `Còn lại (${i.unit})`, type: 'number', min: 0, step: 'any', required: true, placeholder: `Sổ đang tính: ${numberVi(Math.max(0, i.stock))}` }],
    });
    if (!v) return;
    try {
      await api(`/api/ingredients/${i.id}/stock`, { method: 'POST', json: v });
      notify(`Đã kiểm kho ${i.name}.`, 'love');
      await ingredients.reload();
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const reloadAll = () => Promise.all([summary.reload(), ingredients.reload()]);

  const submit = async (e: React.FormEvent, close: () => void) => {
    e.preventDefault();
    if (!(q > 0)) return notify('Số lượng phải lớn hơn 0.', 'err');
    if (!(lineTotal > 0)) return notify(mode === 'unit' ? 'Hãy nhập đơn giá.' : 'Hãy nhập thành tiền.', 'err');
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
      notify(`Đã nhập kho: ${money(lineTotal)}`, 'love');
      close();
      setQty(''); setUnitPrice(''); setTotalInput(''); setNote(''); setNewName('');
      await reloadAll();
    } catch (err) {
      notify((err as Error).message, 'err');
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
      notify((err as Error).message, 'err');
    }
  };

  const editIngredient = async (i: Ingredient) => {
    const v = await form({
      title: 'Sửa nguyên liệu', confirmText: 'Lưu',
      fields: [
        { name: 'name', label: 'Tên nguyên liệu', value: i.name, required: true },
        { name: 'unit', label: 'Đơn vị', value: i.unit, required: true },
        { name: 'min_qty', label: 'Báo sắp hết khi còn từ (để trống nếu không cần)', type: 'number', min: 0, step: 'any', value: i.min_qty ?? '' },
      ],
    });
    if (!v) return;
    try {
      await api(`/api/ingredients/${i.id}`, { method: 'PATCH', json: v });
      notify('Đã cập nhật nguyên liệu.');
      await reloadAll();
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const removeIngredient = async (i: Ingredient) => {
    if (!(await confirm({ title: 'Xoá nguyên liệu', text: `Xoá "${i.name}"?`, confirmText: 'Xoá', danger: true }))) return;
    try {
      await api(`/api/ingredients/${i.id}`, { method: 'DELETE' });
      notify('Đã xoá nguyên liệu.');
      await reloadAll();
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const RANK = { out: 0, low: 1, ok: 2 };
  const stockList = [...ingList].sort((a, b) => RANK[a.level] - RANK[b.level]);
  const lowCount = ingList.filter((i) => i.level !== 'ok').length;
  const s = summary.data;
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

  return (
    <>
      <div className="toolbar">
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'stock'} className={tab === 'stock' ? 'on' : ''} onClick={() => setTab('stock')}>Tồn kho{lowCount > 0 && <span className="pill-n">{lowCount}</span>}</button>
          <button role="tab" aria-selected={tab === 'imports'} className={tab === 'imports' ? 'on' : ''} onClick={() => setTab('imports')}>Phiếu nhập</button>
        </div>
        <button className="btn secondary push" onClick={() => openImport('new')}><Icon name="plus" size={16} strokeWidth={2.6} />Nhập hàng</button>
      </div>

      {tab === 'imports' && (
        <div key="imports" className="tab-in">
          <section className="panel filter-panel">
          <DateRange from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
          <div className="filters" style={{ margin: '10px 0 16px' }}>
            <label>Nguyên liệu
              <select value={filterIng} onChange={(e) => setFilterIng(e.target.value)}>
                <option value="">Tất cả</option>
                {ingList.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
            </label>
          </div>
          </section>
          <section className="stats">
            <div className="stat"><div className="stat-label">Tổng tiền nhập</div><div className="stat-value"><CountUp value={s?.total_cost ?? 0} format={money} /></div><div className="stat-note">{dateVi(from)} – {dateVi(to)}</div></div>
            <div className="stat"><div className="stat-label">Số phiếu nhập</div><div className="stat-value"><CountUp value={s?.count ?? 0} /></div><div className="stat-note">{s?.by_ingredient.length ?? 0} loại nguyên liệu</div></div>
            <div className="stat"><div className="stat-label">Trung bình / ngày</div><div className="stat-value"><CountUp value={s ? Math.round(s.total_cost / days) : 0} format={money} /></div><div className="stat-note">Trong {days} ngày</div></div>
          </section>
          <section className="panel">
          {summary.error && <div className="error-box">{summary.error}</div>}

          <h3 className="h3">Tổng theo nguyên liệu</h3>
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
              <h3 className="h3">Chi tiết phiếu nhập</h3>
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
                        <td><MoreMenu label={`Thao tác với phiếu ${x.ingredient_name} ${dateVi(x.imported_at)}`} items={[
                          { label: 'Xoá phiếu', icon: 'x', danger: true, owner: true, onClick: () => removeImport(x.id, `${x.ingredient_name} ${dateVi(x.imported_at)}`) },
                        ]} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          </section>
        </div>
      )}

      {tab === 'stock' && (
        <div key="stock" className="tab-in">
          {ingredients.error && <div className="error-box">{ingredients.error}</div>}
          {!ingredients.data ? !ingredients.error && <Empty title="Đang tải…" /> : !ingList.length ? <Empty coat="ca" pose="sit" title="Chưa có nguyên liệu" hint="Nguyên liệu được tạo khi bạn nhập hàng lần đầu." /> : (
            <div className="cards">
              {stockList.map((i) => (
                <article className={'card stock-card ' + i.level} key={i.id}>
                  <div className="order-top">
                    <div>
                      <div className="customer-name">{i.name}</div>
                      <div className="customer-meta">{i.counted_at ? `Kiểm kho ${dateVi(i.counted_at)}` : 'Chưa kiểm kho, số ước tính'}</div>
                    </div>
                    {i.level !== 'ok' && <span className={'badge' + (i.level === 'out' ? ' bad' : '')}>{i.level === 'out' ? 'Hết hàng' : 'Sắp hết'}</span>}
                  </div>
                  <div className="stock-n">{!i.counted_at && '≈ '}{numberVi(Math.max(0, i.stock))} <small>{i.unit}</small></div>
                  <div className="customer-meta">
                    {i.daily_use > 0 ? <>Dùng khoảng {numberVi(Math.round(i.daily_use * 100) / 100)} {i.unit}/ngày{i.days_left !== null && ` · đủ ${i.days_left} ngày`}</> : 'Chưa có món nào dùng trong 14 ngày'}
                    <br />{i.min_qty !== null ? `Báo khi còn từ ${numberVi(i.min_qty)} ${i.unit} trở xuống` : 'Chưa đặt mức báo sắp hết'}
                  </div>
                  <div className="card-foot">
                  <button type="button" className="btn secondary small" onClick={() => countStock(i)}>Kiểm kho</button>
                  <button type="button" className="btn ghost small" onClick={() => openImport(String(i.id))}><Icon name="plus" size={14} />Nhập hàng</button>
                  <MoreMenu label={`Thao tác với ${i.name}`} items={[
                    { label: 'Sửa, đặt mức báo', icon: 'pencil', owner: true, onClick: () => editIngredient(i) },
                    { label: 'Xoá', icon: 'x', danger: true, owner: true, onClick: () => removeIngredient(i) },
                  ]} />
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {adding && (
        <Modal title="Phiếu nhập kho" sub="Thành tiền tự tính bằng số lượng × đơn giá." onClose={() => setAdding(false)}>{(close) => (
            <form onSubmit={(e) => submit(e, close)} className="sheet-form">
              <div className="field">
                <label htmlFor="ing">Nguyên liệu</label>
                <select id="ing" value={ingId} onChange={(e) => setIngId(e.target.value)}>
                  <option value="new">+ Nguyên liệu mới…</option>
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
              <button className="btn primary full" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu phiếu nhập'}</button>
            </form>
        )}</Modal>
      )}
    </>
  );
}