import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView,
  StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/* ---------- Màu sắc (giống bản web) ---------- */
export const C = {
  bg: '#f3f4f3', surface2: '#f7f8f7', hover: '#eef0ef', faint: '#9aa09c', lineStrong: '#cfd4d1',
  brand: '#16794f', brandSoft: '#e7f3ec', brandText: '#0f5e3c', amber: '#9a6200', amberSoft: '#fdf3dc',
  text: '#1b1f1d', muted: '#686f6b', line: '#e2e5e3', red: '#c2412d', redBg: '#fcebe7', white: '#ffffff',
  // tên cũ, các màn hình vẫn dùng
  navy: '#1b1f1d', green: '#16794f', mint: '#e7f3ec', cream: '#f3f4f3', gold: '#9a6200', goldBg: '#fdf3dc', input: '#cfd4d1',
};

/* ---------- Thành phần cơ bản ---------- */
type BtnKind = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dangerSolid';

export function Button({ title, onPress, kind = 'primary', small, disabled, style }: {
  title: string; onPress: () => void; kind?: BtnKind; small?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const k = btnKinds[kind];
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button"
      style={({ pressed }) => [s.btn, small && s.btnSmall, k.box, (pressed || disabled) && { opacity: disabled ? 0.55 : 0.8 }, style]}>
      <Text style={[s.btnText, small && { fontSize: 13 }, { color: k.color }]}>{title}</Text>
    </Pressable>
  );
}
const btnKinds: Record<BtnKind, { box: ViewStyle; color: string }> = {
  primary: { box: { backgroundColor: C.green }, color: C.white },
  secondary: { box: { backgroundColor: C.white, borderWidth: 1, borderColor: C.lineStrong }, color: C.text },
  ghost: { box: { backgroundColor: C.white, borderWidth: 1, borderColor: C.lineStrong }, color: C.text },
  danger: { box: { backgroundColor: 'transparent' }, color: C.red },
  dangerSolid: { box: { backgroundColor: C.red }, color: C.white },
};

export function Panel({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.panel, style]}>{children}</View>;
}

export function H2({ children }: { children: ReactNode }) {
  return <Text style={s.h2}>{children}</Text>;
}
export function Sub({ children }: { children: ReactNode }) {
  return <Text style={s.sub}>{children}</Text>;
}
export function Hint({ children }: { children: ReactNode }) {
  return <Text style={s.hint}>{children}</Text>;
}

export function Field({ label, style, ...props }: TextInputProps & { label?: string }) {
  return (
    <View style={s.field}>
      {!!label && <Text style={s.label}>{label}</Text>}
      <TextInput placeholderTextColor={C.faint} style={[s.input, props.multiline && { minHeight: 64, textAlignVertical: 'top' }, style]} {...props} />
    </View>
  );
}

export function Row({ children, gap = 10, style }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', gap }, style]}>{children}</View>;
}

export function Stat({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: 'pos' | 'neg' }) {
  return (
    <View style={s.stat}>
      <Text style={s.statLabel}>{label}</Text>
      <Text style={[s.statValue, tone === 'pos' && { color: C.green }, tone === 'neg' && { color: C.red }]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      {!!note && <Text style={s.statNote}>{note}</Text>}
    </View>
  );
}

export function Stats({ children }: { children: ReactNode }) {
  return <View style={s.stats}>{children}</View>;
}

export function Empty({ title, hint }: { icon?: string; title: string; hint?: string }) {
  return (
    <View style={s.empty}>
      <Text style={{ fontWeight: '500', color: C.text }}>{title}</Text>
      {!!hint && <Text style={{ fontSize: 13, marginTop: 6, color: C.muted, textAlign: 'center' }}>{hint}</Text>}
    </View>
  );
}

export function ErrorBox({ message }: { message: string }) {
  if (!message) return null;
  return <View style={s.errorBox}><Text style={{ color: C.red }}>{message}</Text></View>;
}

export function Badge({ text, tone }: { text: string; tone?: 'ok' | 'gold' }) {
  const bg = tone === 'ok' ? C.mint : tone === 'gold' ? C.goldBg : '#eef1ec';
  const color = tone === 'ok' ? C.green : tone === 'gold' ? C.gold : C.muted;
  return <Text style={[s.badge, { backgroundColor: bg, color }]}>{text}</Text>;
}

export function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, active && { backgroundColor: C.brandSoft, borderColor: C.brand }]}>
      <Text style={[s.chipText, active && { color: C.brandText, fontWeight: '600' }]}>{label}</Text>
    </Pressable>
  );
}

export function Checkbox({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <Pressable onPress={() => onChange(!checked)} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', marginVertical: 8 }}
      accessibilityRole="checkbox" accessibilityState={{ checked }}>
      <View style={[s.check, checked && { backgroundColor: C.green, borderColor: C.green }]}>
        {checked && <Text style={{ color: C.white, fontWeight: '600', fontSize: 13 }}>✓</Text>}
      </View>
      <View style={{ flex: 1 }}>{children}</View>
    </Pressable>
  );
}

export function TotalBox({ rows, final }: { rows: [string, string][]; final: [string, string] }) {
  return (
    <View style={s.totalBox}>
      {rows.map(([a, b]) => (
        <View key={a} style={s.totalRow}><Text style={s.totalMuted}>{a}</Text><Text style={s.totalMuted}>{b}</Text></View>
      ))}
      <View style={[s.totalRow, { marginTop: 6 }]}>
        <Text style={s.totalFinal}>{final[0]}</Text><Text style={s.totalFinal}>{final[1]}</Text>
      </View>
    </View>
  );
}

export function Progress({ percent }: { percent: number }) {
  return (
    <View style={s.progress}><View style={{ width: `${Math.max(0, Math.min(100, percent))}%`, height: '100%', backgroundColor: C.green }} /></View>
  );
}

/** Màn hình cuộn, kéo xuống để tải lại. */
export function Screen({ children, refreshing, onRefresh }: { children: ReactNode; refreshing?: boolean; onRefresh?: () => void }) {
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: 12, paddingBottom: 40, gap: 12 }} keyboardShouldPersistTaps="handled"
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={C.green} /> : undefined}>
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function Loading() {
  return <View style={{ padding: 30 }}><ActivityIndicator color={C.green} /></View>;
}

/* ---------- Ô chọn (thay cho <select>) ---------- */
export interface Option { value: string; label: string }

export function Select({ label, value, options, onChange, placeholder }: {
  label?: string; value: string; options: Option[]; onChange: (v: string) => void; placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  const insets = useSafeAreaInsets();
  return (
    <View style={s.field}>
      {!!label && <Text style={s.label}>{label}</Text>}
      <Pressable style={[s.input, { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}
        onPress={() => options.length && setOpen(true)}>
        <Text style={{ color: current ? C.text : C.faint, flex: 1 }} numberOfLines={1}>{current?.label ?? placeholder ?? 'Chọn…'}</Text>
        <Text style={{ color: C.muted }}>▾</Text>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={s.modalBack} onPress={() => setOpen(false)}>
          <View style={[s.sheet, { paddingBottom: 12 + insets.bottom }]}>
            {!!label && <Text style={[s.h2, { marginBottom: 8 }]}>{label}</Text>}
            <FlatList data={options} keyExtractor={(o) => o.value} style={{ maxHeight: 420 }}
              renderItem={({ item }) => (
                <Pressable style={[s.option, item.value === value && { backgroundColor: C.brandSoft }]}
                  onPress={() => { onChange(item.value); setOpen(false); }}>
                  <Text style={{ color: C.text, fontWeight: item.value === value ? '600' : '400' }}>{item.label}</Text>
                </Pressable>
              )} />
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

/* ---------- Toast + hộp thoại xác nhận / nhập liệu ---------- */
interface DialogField { name: string; label: string; type?: 'text' | 'number' | 'password'; value?: string | number; placeholder?: string; required?: boolean }
interface DialogOpts { title: string; text?: string; confirmText?: string; cancelText?: string; danger?: boolean; fields?: DialogField[] }
type DialogState = DialogOpts & { resolve: (v: Record<string, string> | null) => void };

interface UiCtx {
  notify: (msg: string) => void;
  confirm: (opts: DialogOpts) => Promise<boolean>;
  form: (opts: DialogOpts & { fields: DialogField[] }) => Promise<Record<string, string> | null>;
}
const UiContext = createContext<UiCtx | null>(null);

export function useUi(): UiCtx {
  const c = useContext(UiContext);
  if (!c) throw new Error('useUi must be used inside <UiProvider>');
  return c;
}

export function UiProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState('');
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const insets = useSafeAreaInsets();

  const notify = useCallback((msg: string) => {
    setToast(msg);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(''), 3200);
  }, []);
  const form = useCallback(
    (opts: DialogOpts) => new Promise<Record<string, string> | null>((resolve) => setDialog({ ...opts, resolve })), []);
  const confirm = useCallback(async (opts: DialogOpts) => (await form(opts)) !== null, [form]);

  return (
    <UiContext.Provider value={{ notify, confirm, form }}>
      {children}
      {!!toast && (
        <Pressable onPress={() => setToast('')} style={[s.toast, { bottom: 90 + insets.bottom }]}>
          <Text style={{ color: C.white, fontSize: 14 }}>{toast}</Text>
        </Pressable>
      )}
      {dialog && <Dialog key={dialog.title + dialog.text} state={dialog} close={() => setDialog(null)} />}
    </UiContext.Provider>
  );
}

function Dialog({ state, close }: { state: DialogState; close: () => void }) {
  const [values, setValues] = useState<Record<string, string>>(
    () => Object.fromEntries((state.fields ?? []).map((f) => [f.name, f.value == null ? '' : String(f.value)])));
  const done = (v: Record<string, string> | null) => { state.resolve(v); close(); };
  const missing = (state.fields ?? []).some((f) => f.required && !values[f.name]?.trim());

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => done(null)}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={[s.modalBack, { justifyContent: 'center', padding: 20 }]} onPress={() => done(null)}>
          <Pressable style={s.modal} onPress={() => {}}>
            <Text style={s.h2}>{state.title}</Text>
            {!!state.text && <Text style={{ color: C.muted, marginTop: 6, lineHeight: 20 }}>{state.text}</Text>}
            {state.fields?.map((f, i) => (
              <Field key={f.name} label={f.label} value={values[f.name]} placeholder={f.placeholder} autoFocus={i === 0}
                secureTextEntry={f.type === 'password'} keyboardType={f.type === 'number' ? 'number-pad' : 'default'}
                autoCapitalize={f.type === 'password' ? 'none' : 'sentences'}
                onChangeText={(t) => setValues((v) => ({ ...v, [f.name]: t }))} />
            ))}
            <Row style={{ marginTop: 16, justifyContent: 'flex-end' }}>
              <Button kind="ghost" title={state.cancelText ?? 'Huỷ'} onPress={() => done(null)} />
              <Button kind={state.danger ? 'dangerSolid' : 'primary'} title={state.confirmText ?? 'Đồng ý'} disabled={missing}
                onPress={() => done(values)} />
            </Row>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/* ---------- Bảng đơn giản ---------- */
export function Table({ head, rows, foot, numeric = [] }: {
  head: string[]; rows: (string | number)[][]; foot?: (string | number)[]; numeric?: number[];
}) {
  const cell = (v: string | number, i: number, bold?: boolean) => (
    <Text key={i} style={[s.td, i === 0 ? { flex: 1.4 } : { flex: 1 }, numeric.includes(i) && { textAlign: 'right' }, bold && { fontWeight: '600' }]}>{v}</Text>
  );
  return (
    <View style={s.table}>
      <View style={[s.tr, { backgroundColor: C.surface2 }]}>{head.map((h, i) => (
        <Text key={i} style={[s.th, i === 0 ? { flex: 1.4 } : { flex: 1 }, numeric.includes(i) && { textAlign: 'right' }]}>{h}</Text>
      ))}</View>
      {rows.map((r, j) => <View key={j} style={s.tr}>{r.map((v, i) => cell(v, i))}</View>)}
      {foot && <View style={[s.tr, { backgroundColor: C.surface2, borderBottomWidth: 0 }]}>{foot.map((v, i) => cell(v, i, true))}</View>}
    </View>
  );
}

const shadow = { shadowColor: '#14201a', shadowOpacity: 0.05, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 1 };

export const s = StyleSheet.create({
  btn: { minHeight: 44, borderRadius: 8, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  btnSmall: { minHeight: 34, paddingHorizontal: 12 },
  btnText: { fontWeight: '500', fontSize: 15 },
  panel: { backgroundColor: C.white, borderWidth: StyleSheet.hairlineWidth, borderColor: C.lineStrong, borderRadius: 12, padding: 16, ...shadow },
  h2: { fontSize: 16, fontWeight: '600', color: C.text },
  sub: { color: C.muted, fontSize: 13, lineHeight: 19, marginTop: 2, marginBottom: 8 },
  hint: { fontSize: 12, color: C.muted, lineHeight: 17, marginTop: 4 },
  field: { marginVertical: 6, gap: 6 },
  label: { fontSize: 13, fontWeight: '500', color: '#3d4440' },
  input: { minHeight: 44, borderWidth: 1, borderColor: C.lineStrong, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: C.white, fontSize: 16, color: C.text },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stat: { flexGrow: 1, flexBasis: '45%', backgroundColor: C.white, borderWidth: StyleSheet.hairlineWidth, borderColor: C.lineStrong, borderRadius: 12, padding: 12, ...shadow },
  statLabel: { color: C.muted, fontSize: 12, fontWeight: '500' },
  statValue: { fontSize: 19, fontWeight: '600', marginTop: 4, color: C.text, letterSpacing: -0.3 },
  statNote: { color: C.faint, fontSize: 11, marginTop: 2 },
  empty: { alignItems: 'center', paddingVertical: 28, paddingHorizontal: 16, borderWidth: 1, borderStyle: 'dashed', borderColor: C.lineStrong, borderRadius: 8 },
  errorBox: { backgroundColor: C.redBg, borderRadius: 8, padding: 12 },
  badge: { fontSize: 12, fontWeight: '500', paddingHorizontal: 7, paddingVertical: 1, borderRadius: 5, overflow: 'hidden' },
  chip: { borderWidth: 1, borderColor: C.lineStrong, backgroundColor: C.white, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
  chipText: { fontSize: 13, fontWeight: '500', color: C.text },
  check: { width: 20, height: 20, borderRadius: 5, borderWidth: 1.5, borderColor: C.lineStrong, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  totalBox: { borderTopWidth: 1, borderColor: C.line, paddingTop: 12, marginVertical: 12, gap: 3 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between' },
  totalMuted: { color: C.muted, fontSize: 13 },
  totalFinal: { fontWeight: '600', fontSize: 18, color: C.text },
  progress: { height: 4, backgroundColor: C.hover, borderRadius: 99, overflow: 'hidden', marginTop: 10, marginBottom: 6 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderColor: C.lineStrong, borderRadius: 10, padding: 14, backgroundColor: C.white },
  name: { fontWeight: '600', fontSize: 15, color: C.text },
  meta: { color: C.muted, fontSize: 13, marginTop: 2, lineHeight: 19 },
  money: { fontSize: 16, fontWeight: '600', color: C.text },
  modalBack: { flex: 1, backgroundColor: 'rgba(20,26,23,.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.white, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16 },
  option: { paddingVertical: 13, paddingHorizontal: 12, borderRadius: 8 },
  modal: { backgroundColor: C.white, borderRadius: 14, padding: 18 },
  toast: { position: 'absolute', left: 16, right: 16, backgroundColor: '#1f2421', borderRadius: 10, paddingVertical: 12, paddingHorizontal: 14, elevation: 6, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 12 },
  table: { borderWidth: StyleSheet.hairlineWidth, borderColor: C.lineStrong, borderRadius: 8, overflow: 'hidden' },
  tr: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.lineStrong, paddingHorizontal: 10, paddingVertical: 9, gap: 6 },
  th: { fontSize: 12, fontWeight: '500', color: C.muted },
  td: { fontSize: 13, color: C.text },
});
