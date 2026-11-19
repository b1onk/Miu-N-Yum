import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { isIsoDate, isoOf, todayIso } from './format';
import { Chip, Field, Row } from './ui';

function shift(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return isoOf(d);
}

function presets(): { label: string; from: string; to: string }[] {
  const today = todayIso();
  const d = new Date();
  const lmEnd = isoOf(new Date(d.getFullYear(), d.getMonth(), 0));
  return [
    { label: 'Hôm nay', from: today, to: today },
    { label: '7 ngày', from: shift(-6), to: today },
    { label: 'Tháng này', from: today.slice(0, 8) + '01', to: today },
    { label: 'Tháng trước', from: lmEnd.slice(0, 8) + '01', to: lmEnd },
    { label: 'Năm nay', from: today.slice(0, 4) + '-01-01', to: today },
  ];
}

/** Ô chọn khoảng ngày: nút nhanh + gõ tay YYYY-MM-DD. */
export function DateRange({ from, to, onChange }: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  const [f, setF] = useState(from);
  const [t, setT] = useState(to);
  useEffect(() => { setF(from); setT(to); }, [from, to]);

  const commit = (nf: string, nt: string) => {
    if (isIsoDate(nf) && isIsoDate(nt)) onChange(nf <= nt ? nf : nt, nf <= nt ? nt : nf);
  };

  return (
    <View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 4 }}>
        {presets().map((p) => (
          <Chip key={p.label} label={p.label} active={p.from === from && p.to === to} onPress={() => onChange(p.from, p.to)} />
        ))}
      </View>
      <Row>
        <View style={{ flex: 1 }}>
          <Field label="Từ ngày" value={f} placeholder="YYYY-MM-DD" maxLength={10} keyboardType="numbers-and-punctuation"
            onChangeText={setF} onEndEditing={() => commit(f, t)} />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Đến ngày" value={t} placeholder="YYYY-MM-DD" maxLength={10} keyboardType="numbers-and-punctuation"
            onChangeText={setT} onEndEditing={() => commit(f, t)} />
        </View>
      </Row>
    </View>
  );
}
