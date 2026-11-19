import { useState } from 'react';
import { Text, View } from 'react-native';
import { api, useApi } from '../api';
import { money, parseIntVi } from '../format';
import type { MenuItem } from '../types';
import { Button, Empty, ErrorBox, Field, H2, Loading, Panel, Row, Screen, Sub, s, useUi } from '../ui';

export function MenuScreen() {
  const { data, error, loading, reload } = useApi<MenuItem[]>('/api/menu');
  const { notify, confirm, form } = useUi();
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [search, setSearch] = useState('');
  const menu = data ?? [];

  const run = async (fn: () => Promise<string>) => {
    try {
      notify(await fn());
      await reload();
    } catch (e) {
      notify((e as Error).message);
    }
  };

  const add = () => {
    if (!name.trim()) return notify('Hãy nhập tên món.');
    run(async () => {
      await api('/api/menu', { method: 'POST', json: { name, price: parseIntVi(price) } });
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
        { name: 'price', label: 'Giá món (đ)', type: 'number', value: m.price, required: true },
      ],
    });
    if (!v) return;
    run(async () => {
      await api(`/api/menu/${m.id}`, { method: 'PATCH', json: { name: v.name, price: parseIntVi(v.price) } });
      return 'Đã cập nhật món. Các đơn cũ giữ nguyên giá đã lưu.';
    });
  };

  const remove = async (m: MenuItem) => {
    if (!(await confirm({ title: 'Xoá món', text: `Xoá "${m.name}" khỏi thực đơn?`, confirmText: 'Xoá', danger: true }))) return;
    run(async () => {
      await api(`/api/menu/${m.id}`, { method: 'DELETE' });
      return 'Đã xoá món.';
    });
  };

  const q = search.trim().toLocaleLowerCase('vi');
  const filtered = menu.filter((m) => m.name.toLocaleLowerCase('vi').includes(q));

  return (
    <Screen refreshing={loading && !!data} onRefresh={reload}>
      <Panel>
        <H2>Thêm món</H2>
        <Sub>Đổi giá món không ảnh hưởng tới các đơn đã lưu.</Sub>
        <Field label="Tên món" placeholder="Ví dụ: Bánh flan" maxLength={100} value={name} onChangeText={setName} />
        <Field label="Giá món (đ)" placeholder="25000" keyboardType="number-pad" value={price} onChangeText={setPrice} />
        <Button title="＋ Thêm món" onPress={add} style={{ marginTop: 6 }} />
      </Panel>

      <Panel>
        <H2>Thực đơn ({menu.length} món)</H2>
        <Field placeholder="🔍 Tìm món..." value={search} onChangeText={setSearch} />
        <ErrorBox message={error} />
        <View style={{ gap: 10, marginTop: 6 }}>
          {!data ? <Loading /> : !filtered.length ? (
            <Empty icon="🍽️" title={menu.length ? 'Không tìm thấy món' : 'Thực đơn trống'} hint={menu.length ? undefined : 'Thêm món đầu tiên ở trên.'} />
          ) : filtered.map((m) => (
            <View key={m.id} style={[s.card, { flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
              <View style={{ flex: 1 }}>
                <Text style={s.name}>{m.name}</Text>
                <Text style={[s.meta, { fontSize: 14, fontWeight: '700' }]}>{money(m.price)}</Text>
              </View>
              <Row gap={6}>
                <Button small kind="ghost" title="Sửa" onPress={() => edit(m)} />
                <Button small kind="danger" title="Xoá" onPress={() => remove(m)} />
              </Row>
            </View>
          ))}
        </View>
      </Panel>
    </Screen>
  );
}
