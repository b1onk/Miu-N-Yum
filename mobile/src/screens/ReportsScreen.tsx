import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { API_URL, useApi } from '../api';
import { DateRange } from '../DateRange';
import { dateVi, money, monthStartIso, todayIso } from '../format';
import type { RevenueReport } from '../types';
import { Button, C, Checkbox, Empty, ErrorBox, H2, Loading, Panel, Row, Screen, Stat, Stats, Sub, Table } from '../ui';

export function ReportsScreen() {
  const [from, setFrom] = useState(monthStartIso);
  const [to, setTo] = useState(todayIso);
  const [hideEmpty, setHideEmpty] = useState(true);
  const { data: r, error, loading, reload } = useApi<RevenueReport>(`/api/reports/revenue?from=${from}&to=${to}`);

  const daily = r ? (hideEmpty ? r.daily.filter((d) => d.orders || d.import_cost) : r.daily) : [];
  const maxRev = r ? Math.max(1, ...r.daily.map((d) => d.revenue)) : 1;
  const margin = r && r.revenue ? Math.round((r.profit / r.revenue) * 100) : 0;

  return (
    <Screen refreshing={loading && !!r} onRefresh={reload}>
      <Panel>
        <DateRange from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
        {/* Xuất Excel cần đăng nhập web (cookie) → mở trang báo cáo trên trình duyệt */}
        <Button kind="ghost" title="⬇ Xuất Excel trên web" style={{ marginTop: 6 }}
          onPress={() => Linking.openURL(`${API_URL}/reports`)} />
      </Panel>

      <ErrorBox message={error} />
      {!r ? <Loading /> : (
        <View style={{ gap: 14, opacity: loading ? 0.6 : 1 }}>
          <Stats>
            <Stat label="Doanh thu" value={money(r.revenue)} note={`TB ${money(r.avg_order)} / đơn`} />
            <Stat label="Số đơn" value={String(r.orders)} note={`${dateVi(from)} – ${dateVi(to)}`} />
            <Stat label="Tiền nhập kho" value={money(r.import_cost)} note="Chi phí nguyên liệu" />
            <Stat label="Lãi gộp" value={money(r.profit)} note={`Biên ${margin}% doanh thu`} tone={r.profit >= 0 ? 'pos' : 'neg'} />
          </Stats>

          <Panel>
            <H2>Doanh thu theo ngày</H2>
            {r.daily.length <= 120 && (
              <>
                <View style={{ height: 120, flexDirection: 'row', alignItems: 'flex-end', gap: 2, marginTop: 12 }}>
                  {r.daily.map((d) => (
                    <View key={d.date} style={{ flex: 1, height: `${Math.max(1, (d.revenue / maxRev) * 100)}%`,
                      backgroundColor: d.revenue ? C.green : C.line, borderTopLeftRadius: 3, borderTopRightRadius: 3 }} />
                  ))}
                </View>
                <Row style={{ justifyContent: 'space-between', marginTop: 6 }}>
                  <Text style={{ fontSize: 11, color: C.muted }}>{dateVi(from)}</Text>
                  <Text style={{ fontSize: 11, color: C.muted }}>Cao nhất: {money(maxRev === 1 ? 0 : maxRev)}</Text>
                  <Text style={{ fontSize: 11, color: C.muted }}>{dateVi(to)}</Text>
                </Row>
              </>
            )}
            <Checkbox checked={hideEmpty} onChange={setHideEmpty}>
              <Text style={{ fontSize: 13, color: C.text }}>Ẩn ngày không có số liệu</Text>
            </Checkbox>
            {!daily.length ? <Empty icon="📊" title="Không có số liệu trong kỳ này" /> : (
              <Table head={['Ngày', 'Đơn', 'Doanh thu', 'Lãi gộp']} numeric={[1, 2, 3]}
                rows={daily.map((d) => [dateVi(d.date).slice(0, 5), d.orders, money(d.revenue), money(d.profit)])}
                foot={['Tổng', r.orders, money(r.revenue), money(r.profit)]} />
            )}
          </Panel>

          <Panel>
            <H2>Món bán chạy</H2>
            <Sub>Doanh thu món chỉ tính đơn không nhập tiền custom.</Sub>
            {!r.top_items.length ? <Empty icon="🍰" title="Chưa có món nào được bán" /> : (
              <Table head={['Món', 'SL', 'Doanh thu']} numeric={[1, 2]}
                rows={r.top_items.map((t) => [t.name, t.qty, money(t.revenue)])} />
            )}
            {r.custom_revenue > 0 && (
              <Text style={{ fontSize: 13, color: C.muted, marginTop: 10 }}>
                Doanh thu từ đơn tiền custom: <Text style={{ fontWeight: '800', color: C.text }}>{money(r.custom_revenue)}</Text>
              </Text>
            )}
          </Panel>
        </View>
      )}
    </Screen>
  );
}
