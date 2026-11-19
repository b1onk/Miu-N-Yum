import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { api, useApi } from '../api';
import { dateTimeVi, money, parseIntVi } from '../format';
import type { Customer, Earned, MenuItem, Order } from '../types';
import {
  Badge, Button, C, Checkbox, Chip, Empty, ErrorBox, Field, H2, Hint, Loading, Panel, Row, Screen, Select, Sub, TotalBox, s, useUi,
} from '../ui';

interface DraftLine { menuId: number; name: string; price: number; qty: number }
interface OrdersResponse { orders: Order[]; pending: { count: number; total: number } }

export function OrdersScreen() {
  const { notify, confirm } = useUi();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const orders = useApi<OrdersResponse>('/api/orders' + (q ? `?q=${encodeURIComponent(q)}` : ''));
  const menu = useApi<MenuItem[]>('/api/menu');
  const customers = useApi<Customer[]>('/api/customers');

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [lineMenu, setLineMenu] = useState('');
  const [lineQty, setLineQty] = useState('1');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [custom, setCustom] = useState('');
  const [note, setNote] = useState('');
  const [earn, setEarn] = useState(true);
  const [busy, setBusy] = useState(false);
  const [nameFocused, setNameFocused] = useState(false);

  const menuList = menu.data ?? [];
  const selectedMenu = menuList.find((m) => String(m.id) === lineMenu) ?? menuList[0];
  const itemsTotal = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
  const customAmount = parseIntVi(custom);
  const total = customAmount || itemsTotal;

  // Gợi ý khách đã lưu khi gõ tên
  const nameQ = name.trim().toLocaleLowerCase('vi');
  const suggestions = nameFocused && nameQ
    ? (customers.data ?? []).filter((c) => c.name.toLocaleLowerCase('vi').includes(nameQ) && c.name !== name).slice(0, 5)
    : [];

  const addLine = () => {
    const qty = Math.floor(Number(lineQty));
    if (!selectedMenu) return notify('Hãy chọn món.');
    if (!Number.isFinite(qty) || qty < 1) return notify('Số lượng phải từ 1 trở lên.');
    setLines((ls) => {
      const ex = ls.find((l) => l.menuId === selectedMenu.id);
      return ex
        ? ls.map((l) => (l === ex ? { ...l, qty: l.qty + qty } : l))
        : [...ls, { menuId: selectedMenu.id, name: selectedMenu.name, price: selectedMenu.price, qty }];
    });
    setLineQty('1');
  };

  const reloadAll = () => Promise.all([orders.reload(), customers.reload()]);

  const submit = async () => {
    if (!name.trim()) return notify('Hãy nhập tên khách.');
    if (!lines.length && !customAmount) return notify('Hãy chọn món hoặc nhập thành tiền custom.');
    setBusy(true);
    try {
      const r = await api<{ total: number; earned: Earned | null }>('/api/orders', {
        method: 'POST',
        json: { name, phone, address, items: lines.map((l) => ({ menuId: l.menuId, qty: l.qty })), custom: customAmount, customNote: note, earn },
      });
      let msg = 'Đã lưu đơn: ' + money(r.total);
      if (r.earned) {
        msg += r.earned.created ? ' · Đã tạo khách mới và cộng điểm' : ' · Đã cộng điểm';
        if (r.earned.pending) msg += ` · Khách đủ điều kiện đổi ${r.earned.pending} lượt quà!`;
      }
      notify(msg);
      setName(''); setPhone(''); setAddress(''); setLines([]); setCustom(''); setNote(''); setEarn(true);
      await reloadAll();
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const earnOne = async (o: Order) => {
    try {
      const r = await api<Earned>(`/api/orders/${o.id}/earn`, { method: 'POST' });
      notify((r.created ? 'Đã tạo khách mới và cộng ' : 'Đã cộng ') + money(r.amount) + ' cho ' + r.customerName);
      await reloadAll();
    } catch (err) {
      notify((err as Error).message);
    }
  };

  const earnAll = async () => {
    const p = orders.data?.pending;
    if (!p?.count) return;
    if (!(await confirm({ title: 'Tích điểm hàng loạt', text: `Cộng điểm cho ${p.count} đơn chưa tích điểm (tổng ${money(p.total)}) vào sổ khách hàng?`, confirmText: 'Tích điểm' }))) return;
    try {
      const r = await api<{ count: number }>('/api/orders/earn-all', { method: 'POST' });
      notify(`Đã tích điểm cho ${r.count} đơn.`);
      await reloadAll();
    } catch (err) {
      notify((err as Error).message);
    }
  };

  const remove = async (o: Order) => {
    if (!(await confirm({ title: 'Xoá đơn', text: `Xoá đơn của ${o.customer_name} (${money(o.total)})?`, confirmText: 'Xoá đơn', danger: true }))) return;
    let revert = false;
    if (o.points_added > 0 && o.customer_id) {
      revert = await confirm({
        title: 'Trừ lại điểm?',
        text: `Đơn này đã được cộng ${money(o.points_added)} vào sổ tích điểm. Trừ lại số tiền này khỏi khách?`,
        confirmText: 'Trừ lại điểm', cancelText: 'Giữ điểm',
      });
    }
    try {
      const r = await api<{ reverted: boolean }>(`/api/orders/${o.id}${revert ? '?revert=1' : ''}`, { method: 'DELETE' });
      notify(r.reverted ? 'Đã xoá đơn và trừ lại điểm.' : 'Đã xoá đơn.');
      await reloadAll();
    } catch (err) {
      notify((err as Error).message);
    }
  };

  const list = orders.data?.orders ?? [];
  const pending = orders.data?.pending;

  return (
    <Screen refreshing={orders.loading && !!orders.data} onRefresh={() => { reloadAll(); menu.reload(); }}>
      <Panel>
        <H2>Lưu đơn mới</H2>
        <Sub>Chọn món trong thực đơn hoặc nhập tiền custom cho món ngoài thực đơn.</Sub>
        <Field label="Tên khách" placeholder="Gõ tên hoặc chọn khách đã lưu" maxLength={100} value={name}
          onChangeText={setName} onFocus={() => setNameFocused(true)} onBlur={() => setTimeout(() => setNameFocused(false), 150)} />
        {!!suggestions.length && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 4 }}>
            {suggestions.map((c) => <Chip key={c.id} label={c.name} onPress={() => { setName(c.name); setNameFocused(false); }} />)}
          </View>
        )}
        <Field label="Số điện thoại" placeholder="09xx xxx xxx" keyboardType="phone-pad" maxLength={20} value={phone} onChangeText={setPhone} />
        <Field label="Địa chỉ" placeholder="Số nhà, đường, phường, quận..." maxLength={300} multiline value={address} onChangeText={setAddress} />

        <Select label="Món trong thực đơn" value={selectedMenu ? String(selectedMenu.id) : ''}
          placeholder={menuList.length ? 'Chọn món' : '(Thực đơn trống)'}
          options={menuList.map((m) => ({ value: String(m.id), label: `${m.name} — ${money(m.price)}` }))}
          onChange={setLineMenu} />
        <Row style={{ alignItems: 'flex-end' }}>
          <View style={{ width: 90 }}>
            <Field label="Số lượng" keyboardType="number-pad" value={lineQty} onChangeText={setLineQty} />
          </View>
          <Button kind="secondary" title="＋ Thêm món" onPress={addLine} disabled={!menuList.length} style={{ flex: 1, marginBottom: 7 }} />
        </Row>
        {lines.map((l, i) => (
          <View key={l.menuId} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderColor: C.line, gap: 8 }}>
            <Text style={{ flex: 1, color: C.text }}><Text style={{ fontWeight: '700' }}>{l.name}</Text> · {money(l.price)} × {l.qty}</Text>
            <Text style={{ fontWeight: '700', color: C.text }}>{money(l.price * l.qty)}</Text>
            <Pressable hitSlop={10} accessibilityLabel="Xoá món" onPress={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
              <Text style={{ color: C.red, fontSize: 16 }}>✕</Text>
            </Pressable>
          </View>
        ))}

        <Field label="Thành tiền custom (đ) — món ngoài thực đơn" placeholder="Để trống nếu dùng tiền món"
          keyboardType="number-pad" value={custom} onChangeText={setCustom} />
        <Hint>Nếu nhập số này, tổng đơn sẽ lấy theo tiền custom thay cho (tiền món × số lượng).</Hint>
        <Field label="Ghi chú món custom" placeholder="Ví dụ: Bánh kem theo yêu cầu" maxLength={200} value={note} onChangeText={setNote} />

        <Checkbox checked={earn} onChange={setEarn}>
          <Text style={{ fontWeight: '700', color: C.text }}>Cộng vào sổ tích điểm</Text>
          <Hint>Tự cộng tổng đơn vào khách trùng tên; nếu chưa có sẽ tự tạo khách mới.</Hint>
        </Checkbox>

        <TotalBox
          rows={[['Tiền món × số lượng', money(itemsTotal)], ['Tiền custom', customAmount ? money(customAmount) : '—']]}
          final={['Tổng đơn', money(total)]} />
        <Button title={busy ? 'Đang lưu…' : '💾 Lưu đơn'} onPress={submit} disabled={busy} />
      </Panel>

      <Panel>
        <H2>Đơn đã lưu</H2>
        <Sub>{list.length} đơn{list.length >= 200 ? ' gần nhất' : ''}</Sub>
        <Field placeholder="🔍 Tìm tên / sđt..." value={search} onChangeText={setSearch} />
        {!!pending?.count && (
          <Button kind="secondary" title={`⭐ Tích điểm ${pending.count} đơn chưa tích (${money(pending.total)})`} onPress={earnAll} style={{ marginVertical: 6 }} />
        )}
        <ErrorBox message={orders.error} />
        <View style={{ gap: 10, marginTop: 6 }}>
          {!orders.data ? <Loading /> : !list.length ? (
            <Empty icon="🧾" title={q ? 'Không tìm thấy đơn' : 'Chưa có đơn nào'} hint={q ? 'Thử tìm bằng tên hoặc sđt khác.' : 'Lưu đơn đầu tiên ở trên.'} />
          ) : list.map((o) => (
            <View key={o.id} style={s.card}>
              <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <View style={{ flex: 1 }}>
                  <Text style={s.name}>{o.customer_name}</Text>
                  <Row gap={6} style={{ flexWrap: 'wrap', marginTop: 4 }}>
                    {o.custom_amount > 0 && <Badge text="TIỀN CUSTOM" />}
                    {o.points_added > 0 && <Badge tone="ok" text="⭐ ĐÃ TÍCH ĐIỂM" />}
                  </Row>
                </View>
                <Text style={s.money}>{money(o.total)}</Text>
              </Row>
              <Text style={s.meta}>
                {o.phone ? `📞 ${o.phone}\n` : ''}{o.address ? `📍 ${o.address}\n` : ''}🕒 {dateTimeVi(o.created_at)}
              </Text>
              <View style={{ backgroundColor: '#f7f8f5', borderRadius: 10, padding: 10, marginTop: 8, gap: 2 }}>
                {o.items.map((l, i) => <Text key={i} style={{ fontSize: 13, color: C.text }}>• {l.name} × {l.qty} = {money(l.price * l.qty)}</Text>)}
                {o.custom_amount > 0 && <Text style={{ fontSize: 13, color: C.text }}>★ Custom{o.custom_note ? ` (${o.custom_note})` : ''}: {money(o.custom_amount)}</Text>}
                {o.custom_amount > 0 && o.items_total > 0 && (
                  <Text style={{ fontSize: 12, color: C.muted }}>(Tiền món {money(o.items_total)} không tính vì đã nhập custom)</Text>
                )}
              </View>
              <Row gap={6} style={{ flexWrap: 'wrap', marginTop: 10 }}>
                {!o.points_added && o.total > 0 && <Button small title="⭐ Tích điểm" onPress={() => earnOne(o)} />}
                <Button small kind="danger" title="Xoá đơn" onPress={() => remove(o)} />
              </Row>
            </View>
          ))}
        </View>
      </Panel>
    </Screen>
  );
}
