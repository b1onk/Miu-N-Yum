import { useState } from 'react';
import { Text, View } from 'react-native';
import { api, useApi } from '../api';
import { money, parseIntVi } from '../format';
import { THRESHOLD, type Customer } from '../types';
import {
  Badge, Button, C, Empty, ErrorBox, Field, H2, Loading, Panel, Progress, Row, Screen, Stat, Stats, Sub, s, useUi,
} from '../ui';

export function CustomersScreen() {
  const { data, error, loading, reload } = useApi<Customer[]>('/api/customers');
  const { notify, confirm, form } = useUi();
  const [name, setName] = useState('');
  const [initial, setInitial] = useState('');
  const [search, setSearch] = useState('');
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

  const add = () => {
    if (!name.trim()) return notify('Hãy nhập tên khách hàng.');
    run(async () => {
      const c = await api<Customer>('/api/customers', { method: 'POST', json: { name, initialAmount: parseIntVi(initial) } });
      setName('');
      setInitial('');
      return c.pending ? `Khách đủ điều kiện đổi ${c.pending} lượt quà.` : 'Đã thêm khách hàng.';
    });
  };

  const addMoney = async (c: Customer) => {
    const v = await form({
      title: 'Cộng tiền mua thêm', text: `Khách: ${c.name}`, confirmText: 'Cộng tiền',
      fields: [{ name: 'amount', label: 'Số tiền (đ)', type: 'number', required: true }],
    });
    if (!v) return;
    run(async () => {
      const r = await api<Customer>(`/api/customers/${c.id}`, { method: 'PATCH', json: { action: 'addMoney', amount: parseIntVi(v.amount) } });
      return r.pending ? `Khách đủ điều kiện đổi ${r.pending} lượt quà.` : 'Đã cộng tiền mua hàng.';
    });
  };

  const redeem = async (c: Customer) => {
    if (!(await confirm({
      title: 'Xác nhận đổi quà',
      text: `Xác nhận khách ${c.name} đã nhận ${c.pending} lượt quà? Tiền dư sẽ được giữ lại để tích tiếp.`,
      confirmText: 'Xác nhận', cancelText: 'Để sau',
    }))) return;
    run(async () => {
      await api(`/api/customers/${c.id}`, { method: 'PATCH', json: { action: 'redeem' } });
      return `Đã xác nhận đổi ${c.pending} lượt quà.`;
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

  const q = search.trim().toLocaleLowerCase('vi');
  const filtered = customers.filter((c) => c.name.toLocaleLowerCase('vi').includes(q));
  const totalStars = customers.reduce((sum, c) => sum + c.pending, 0);

  return (
    <Screen refreshing={loading && !!data} onRefresh={reload}>
      <Stats>
        <Stat label="Tổng khách hàng" value={String(customers.length)} />
        <Stat label="Chờ đổi quà" value={String(customers.filter((c) => c.pending > 0).length)} />
        <Stat label="Lượt quà đang chờ" value={`${totalStars} ⭐`} note={`${money(THRESHOLD)} = 1 lượt`} />
      </Stats>

      <Panel>
        <H2>Thêm khách hàng</H2>
        <Sub>Tạo hồ sơ một lần, sau đó cộng tiền mỗi lần khách mua.</Sub>
        <Field label="Tên khách hàng" placeholder="Ví dụ: Nguyễn An" maxLength={100} value={name} onChangeText={setName} />
        <Field label="Tiền tích luỹ ban đầu (đ)" placeholder="0" keyboardType="number-pad" value={initial} onChangeText={setInitial} />
        <Button title="＋ Thêm khách hàng" onPress={add} style={{ marginTop: 6 }} />
      </Panel>

      <Panel>
        <H2>Danh sách khách hàng</H2>
        <Field placeholder="🔍 Tìm tên khách..." value={search} onChangeText={setSearch} />
        <ErrorBox message={error} />
        <View style={{ gap: 10, marginTop: 6 }}>
          {!data ? <Loading /> : !filtered.length ? (
            <Empty icon="👋" title={customers.length ? 'Không tìm thấy khách hàng' : 'Chưa có khách hàng nào'}
              hint={customers.length ? 'Thử tìm bằng tên khác.' : 'Thêm khách hàng để bắt đầu.'} />
          ) : filtered.map((c) => {
            const ready = c.pending > 0;
            const percent = Math.min(100, (c.balance / THRESHOLD) * 100);
            return (
              <View key={c.id} style={[s.card, ready && { borderColor: '#e5c875', backgroundColor: '#fffdf5' }]}>
                <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <Text style={[s.name, { flex: 1 }]}>{c.name}</Text>
                  {ready
                    ? <Badge tone="gold" text={`✓ ĐỦ ĐIỀU KIỆN${c.pending > 1 ? ` · ${c.pending} LƯỢT` : ''}`} />
                    : <Text style={s.money}>{money(c.balance)}</Text>}
                </Row>
                <Text style={s.meta}>
                  {ready ? `🎁 Đang chờ đổi ${c.pending} lượt quà` : `Còn ${money(THRESHOLD - c.balance)} để đạt sao tiếp theo`}
                </Text>
                <Progress percent={percent} />
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: 11, color: C.muted }}>{money(c.balance)} / {money(THRESHOLD)}</Text>
                  <Text style={{ fontSize: 11, color: C.muted }}>{Math.floor(percent)}%</Text>
                </Row>
                <Row gap={6} style={{ flexWrap: 'wrap', marginTop: 10 }}>
                  {ready && <Button small title="Đổi quà" onPress={() => redeem(c)} />}
                  <Button small kind="secondary" title="＋ Cộng tiền" onPress={() => addMoney(c)} />
                  <Button small kind="ghost" title="Sửa tên" onPress={() => rename(c)} />
                  <Button small kind="danger" title="Xoá" onPress={() => remove(c)} />
                </Row>
              </View>
            );
          })}
        </View>
      </Panel>
    </Screen>
  );
}
