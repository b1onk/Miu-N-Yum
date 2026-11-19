import { useState } from 'react';
import { Text, View } from 'react-native';
import { api, useApi } from '../api';
import { DateRange } from '../DateRange';
import { dateVi, isIsoDate, money, monthStartIso, numberVi, parseDecimalVi, parseIntVi, todayIso } from '../format';
import type { ImportSummary, Ingredient } from '../types';
import {
  Button, C, Chip, Empty, ErrorBox, Field, H2, Loading, Panel, Row, Screen, Select, Stat, Stats, Sub, Table, TotalBox, s, useUi,
} from '../ui';

const UNITS = ['kg', 'g', 'lít', 'ml', 'cái', 'hộp', 'gói', 'chai', 'thùng', 'bao'];

export function InventoryScreen() {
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
  const curUnit = selected?.unit ?? unit;
  const q = parseDecimalVi(qty);
  const lineTotal = mode === 'unit' ? Math.round(q * parseIntVi(unitPrice)) : parseIntVi(totalInput);
  const derivedUnitPrice = mode === 'total' && q > 0 ? Math.round(lineTotal / q) : 0;

  const reloadAll = () => Promise.all([summary.reload(), ingredients.reload()]);

  const submit = async () => {
    if (!selected && !newName.trim()) return notify('Hãy nhập tên nguyên liệu mới.');
    if (!(q > 0)) return notify('Số lượng phải lớn hơn 0.');
    if (!(lineTotal > 0)) return notify(mode === 'unit' ? 'Hãy nhập đơn giá.' : 'Hãy nhập thành tiền.');
    if (!isIsoDate(date)) return notify('Ngày nhập phải có dạng YYYY-MM-DD.');
    setBusy(true);
    try {
      await api('/api/imports', {
        method: 'POST',
        json: {
          ...(selected ? { ingredientId: selected.id } : { ingredientName: newName, unit }),
          quantity: q,
          ...(mode === 'unit' ? { unitPrice: parseIntVi(unitPrice) } : { total: lineTotal }),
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

  const sm = summary.data;
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

  return (
    <Screen refreshing={summary.loading && !!sm} onRefresh={reloadAll}>
      <Stats>
        <Stat label="Tổng tiền nhập kho" value={money(sm?.total_cost)} note={`${dateVi(from)} – ${dateVi(to)}`} />
        <Stat label="Số phiếu nhập" value={String(sm?.count ?? 0)} note={`${sm?.by_ingredient.length ?? 0} loại nguyên liệu`} />
        <Stat label="Trung bình / ngày" value={money(sm ? Math.round(sm.total_cost / days) : 0)} note={`Trong ${days} ngày`} />
      </Stats>

      <Panel>
        <H2>Phiếu nhập kho</H2>
        <Sub>Ghi lại mỗi lần mua nguyên liệu. Thành tiền tự tính = số lượng × đơn giá.</Sub>
        <Select label="Nguyên liệu" value={ingId} onChange={setIngId}
          options={[{ value: 'new', label: '＋ Nguyên liệu mới…' }, ...ingList.map((i) => ({ value: String(i.id), label: `${i.name} (${i.unit})` }))]} />
        {!selected && (
          <>
            <Field label="Tên nguyên liệu mới" placeholder="Ví dụ: Bột mì" maxLength={100} value={newName} onChangeText={setNewName} />
            <Field label="Đơn vị" maxLength={20} value={unit} onChangeText={setUnit} autoCapitalize="none" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {UNITS.map((u) => <Chip key={u} label={u} active={u === unit} onPress={() => setUnit(u)} />)}
            </View>
          </>
        )}
        <Row>
          <View style={{ flex: 1 }}>
            <Field label={`Số lượng (${curUnit})`} keyboardType="decimal-pad" value={qty} onChangeText={setQty} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Ngày nhập" placeholder="YYYY-MM-DD" maxLength={10} keyboardType="numbers-and-punctuation" value={date} onChangeText={setDate} />
          </View>
        </Row>
        <Row gap={6} style={{ marginTop: 6 }}>
          <Chip label="Nhập đơn giá" active={mode === 'unit'} onPress={() => setMode('unit')} />
          <Chip label="Nhập thành tiền" active={mode === 'total'} onPress={() => setMode('total')} />
        </Row>
        {mode === 'unit'
          ? <Field placeholder={`Đơn giá (đ / ${curUnit})`} keyboardType="number-pad" value={unitPrice} onChangeText={setUnitPrice} />
          : <Field placeholder="Tổng tiền đã trả (đ)" keyboardType="number-pad" value={totalInput} onChangeText={setTotalInput} />}
        <Field label="Nhà cung cấp" maxLength={150} placeholder="Không bắt buộc" value={supplier} onChangeText={setSupplier} />
        <Field label="Ghi chú" maxLength={300} placeholder="Không bắt buộc" value={note} onChangeText={setNote} />
        <TotalBox
          rows={[['Số lượng', `${numberVi(q)} ${curUnit}`], ['Đơn giá', money(mode === 'unit' ? parseIntVi(unitPrice) : derivedUnitPrice)]]}
          final={['Thành tiền', money(lineTotal)]} />
        <Button title={busy ? 'Đang lưu…' : '📦 Lưu phiếu nhập'} onPress={submit} disabled={busy} />
      </Panel>

      <Panel>
        <H2>Tiền nhập kho theo kỳ</H2>
        <DateRange from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
        <Select label="Lọc nguyên liệu" value={filterIng} onChange={setFilterIng}
          options={[{ value: '', label: 'Tất cả' }, ...ingList.map((i) => ({ value: String(i.id), label: i.name }))]} />
        <ErrorBox message={summary.error} />
        <Text style={[s.name, { marginVertical: 10 }]}>Tổng theo nguyên liệu</Text>
        {!sm ? <Loading /> : !sm.by_ingredient.length ? <Empty icon="📦" title="Không có phiếu nhập trong kỳ này" /> : (
          <Table head={['Nguyên liệu', 'Số lượng', 'Thành tiền', '%']} numeric={[1, 2, 3]}
            rows={sm.by_ingredient.map((g) => [g.name, `${numberVi(g.quantity)} ${g.unit}`, money(g.total),
              `${sm.total_cost ? Math.round((g.total / sm.total_cost) * 100) : 0}%`])}
            foot={['Tổng cộng', '', money(sm.total_cost), '100%']} />
        )}

        {!!sm?.imports.length && (
          <>
            <Text style={[s.name, { marginTop: 18, marginBottom: 10 }]}>Chi tiết phiếu nhập</Text>
            <View style={{ gap: 8 }}>
              {sm.imports.map((x) => (
                <View key={x.id} style={[s.card, { padding: 12 }]}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text style={[s.name, { flex: 1 }]}>{x.ingredient_name}</Text>
                    <Text style={[s.name]}>{money(x.total)}</Text>
                  </Row>
                  <Text style={s.meta}>
                    {dateVi(x.imported_at)} · {numberVi(x.quantity)} {x.unit} × {money(x.unit_price)}
                    {[x.supplier, x.note].filter(Boolean).length ? `\n${[x.supplier, x.note].filter(Boolean).join(' · ')}` : ''}
                  </Text>
                  <Button small kind="danger" title="Xoá" style={{ alignSelf: 'flex-start', marginTop: 8 }}
                    onPress={() => removeImport(x.id, `${x.ingredient_name} ${dateVi(x.imported_at)}`)} />
                </View>
              ))}
            </View>
          </>
        )}
      </Panel>

      <Panel>
        <H2>Nguyên liệu</H2>
        <Sub>Tổng đã nhập từ trước tới nay.</Sub>
        {!ingList.length ? <Empty icon="🥚" title="Chưa có nguyên liệu" hint="Tạo khi lưu phiếu nhập đầu tiên." /> : (
          <View style={{ gap: 8 }}>
            {ingList.map((i) => (
              <View key={i.id} style={[s.card, { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={s.name}>{i.name}</Text>
                  <Text style={[s.meta, { color: C.muted }]}>{numberVi(i.total_qty)} {i.unit} · {money(i.total_cost)}</Text>
                </View>
                <Button small kind="ghost" title="Sửa" onPress={() => editIngredient(i)} />
                <Button small kind="danger" title="Xoá" onPress={() => removeIngredient(i)} />
              </View>
            ))}
          </View>
        )}
      </Panel>
    </Screen>
  );
}
