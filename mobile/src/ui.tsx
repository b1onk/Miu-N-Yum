import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView,
  StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/* ---------- Màu sắc (giống bản web) ---------- */
export const C = {
  navy: '#173b32', green: '#237a57', mint: '#e8f5ed', cream: '#fbfaf5', line: '#e5e9e3',
  muted: '#68766e', red: '#b94b42', redBg: '#fff1ef', gold: '#956a12', goldBg: '#fff0c7',
  text: '#1d2d26', white: '#ffffff', input: '#d9e0d9',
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
  secondary: { box: { backgroundColor: C.mint }, color: C.navy },
  ghost: { box: { backgroundColor: C.white, borderWidth: 1, borderColor: C.line }, color: C.navy },
  danger: { box: { backgroundColor: C.redBg }, color: C.red },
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
      <TextInput placeholderTextColor="#9aa59f" style={[s.input, props.multiline && { minHeight: 64, textAlignVertical: 'top' }, style]} {...props} />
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

export function Empty({ icon, title, hint }: { icon: string; title: string; hint?: string }) {
  return (
    <View style={s.empty}>
      <Text style={{ fontSize: 30, marginBottom: 8 }}>{icon}</Text>
      <Text style={{ fontWeight: '700', color: C.text }}>{title}</Text>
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
    <Pressable onPress={onPress} style={[s.chip, active && { backgroundColor: C.navy, borderColor: C.navy }]}>
      <Text style={[s.chipText, active && { color: C.white }]}>{label}</Text>
    </Pressable>
  );
}

export function Checkbox({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <Pressable onPress={() => onChange(!checked)} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', marginVertical: 8 }}
      accessibilityRole="checkbox" accessibilityState={{ checked }}>
      <View style={[s.check, checked && { backgroundColor: C.green, borderColor: C.green }]}>
        {checked && <Text style={{ color: C.white, fontWeight: '800', fontSize: 13 }}>✓</Text>}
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
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 14 }} keyboardShouldPersistTaps="handled"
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
        <Text style={{ color: current ? C.text : '#9aa59f', flex: 1 }} numberOfLines={1}>{current?.label ?? placeholder ?? 'Chọn…'}</Text>
        <Text style={{ color: C.muted }}>▾</Text>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={s.modalBack} onPress={() => setOpen(false)}>
          <View style={[s.sheet, { paddingBottom: 12 + insets.bottom }]}>
            {!!label && <Text style={[s.h2, { marginBottom: 8 }]}>{label}</Text>}
            <FlatList data={options} keyExtractor={(o) => o.value} style={{ maxHeight: 420 }}
              renderItem={({ item }) => (
                <Pressable style={[s.option, item.value === value && { backgroundColor: C.mint }]}
                  onPress={() => { onChange(item.value); setOpen(false); }}>
                  <Text style={{ color: C.text, fontWeight: item.value === value ? '700' : '400' }}>{item.label}</Text>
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
          <Text style={{ color: C.white, fontWeight: '600' }}>{toast}</Text>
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
    <Text key={i} style={[s.td, i === 0 ? { flex: 1.4 } : { flex: 1 }, numeric.includes(i) && { textAlign: 'right' }, bold && { fontWeight: '800' }]}>{v}</Text>
  );
  return (
    <View style={s.table}>
      <View style={[s.tr, { backgroundColor: '#f4f6f2' }]}>{head.map((h, i) => (
        <Text key={i} style={[s.th, i === 0 ? { flex: 1.4 } : { flex: 1 }, numeric.includes(i) && { textAlign: 'right' }]}>{h}</Text>
      ))}</View>
      {rows.map((r, j) => <View key={j} style={s.tr}>{r.map((v, i) => cell(v, i))}</View>)}
      {foot && <View style={[s.tr, { backgroundColor: '#f4f6f2', borderBottomWidth: 0 }]}>{foot.map((v, i) => cell(v, i, true))}</View>}
    </View>
  );
}

export const s = StyleSheet.create({
  btn: { borderRadius: 11, paddingVertical: 12, paddingHorizontal: 15, alignItems: 'center', justifyContent: 'center' },
  btnSmall: { paddingVertical: 8, paddingHorizontal: 10 },
  btnText: { fontWeight: '700', fontSize: 15 },
  panel: { backgroundColor: C.white, borderWidth: 1, borderColor: C.line, borderRadius: 18, padding: 16 },
  h2: { fontSize: 18, fontWeight: '800', color: C.text },
  sub: { color: C.muted, fontSize: 13, lineHeight: 19, marginTop: 4, marginBottom: 8 },
  hint: { fontSize: 12, color: C.muted, lineHeight: 17, marginTop: 4 },
  field: { marginVertical: 7, gap: 6 },
  label: { fontSize: 13, fontWeight: '700', color: C.text },
  input: { borderWidth: 1, borderColor: C.input, borderRadius: 11, paddingHorizontal: 13, paddingVertical: 11, backgroundColor: C.white, fontSize: 15, color: C.text },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stat: { flexGrow: 1, flexBasis: '45%', backgroundColor: C.white, borderWidth: 1, borderColor: C.line, borderRadius: 16, padding: 14 },
  statLabel: { color: C.muted, fontSize: 12 },
  statValue: { fontSize: 22, fontWeight: '800', marginTop: 6, color: C.text },
  statNote: { color: C.muted, fontSize: 11, marginTop: 4 },
  empty: { alignItems: 'center', padding: 24, borderWidth: 1, borderStyle: 'dashed', borderColor: C.line, borderRadius: 14 },
  errorBox: { backgroundColor: C.redBg, borderRadius: 11, padding: 12 },
  badge: { fontSize: 10, fontWeight: '800', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 99, overflow: 'hidden' },
  chip: { borderWidth: 1, borderColor: C.line, backgroundColor: C.white, borderRadius: 99, paddingHorizontal: 12, paddingVertical: 7 },
  chipText: { fontSize: 13, fontWeight: '700', color: C.navy },
  check: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: C.input, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  totalBox: { backgroundColor: C.mint, borderRadius: 13, padding: 14, marginVertical: 12, gap: 4 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between' },
  totalMuted: { color: C.muted, fontSize: 13 },
  totalFinal: { fontWeight: '800', fontSize: 17, color: C.navy },
  progress: { height: 6, backgroundColor: '#edf0eb', borderRadius: 99, overflow: 'hidden', marginTop: 10, marginBottom: 6 },
  card: { borderWidth: 1, borderColor: C.line, borderRadius: 15, padding: 14, backgroundColor: C.white },
  name: { fontWeight: '800', fontSize: 15, color: C.text },
  meta: { color: C.muted, fontSize: 12, marginTop: 4, lineHeight: 18 },
  money: { fontSize: 18, fontWeight: '800', color: C.text },
  modalBack: { flex: 1, backgroundColor: 'rgba(15,30,25,.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.white, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16 },
  option: { paddingVertical: 13, paddingHorizontal: 10, borderRadius: 10 },
  modal: { backgroundColor: C.white, borderRadius: 18, padding: 18 },
  toast: { position: 'absolute', left: 16, right: 16, backgroundColor: C.navy, borderRadius: 13, padding: 14, elevation: 6, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 10 },
  table: { borderWidth: 1, borderColor: C.line, borderRadius: 12, overflow: 'hidden' },
  tr: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: C.line, paddingHorizontal: 10, paddingVertical: 9, gap: 6 },
  th: { fontSize: 11, fontWeight: '800', color: C.muted, textTransform: 'uppercase' },
  td: { fontSize: 13, color: C.text },
});
