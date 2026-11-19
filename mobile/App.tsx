import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from './src/api';
import { AuthProvider, useAuth } from './src/auth';
import { C, UiProvider, useUi } from './src/ui';
import { LoginScreen } from './src/screens/LoginScreen';
import { CustomersScreen } from './src/screens/CustomersScreen';
import { MenuScreen } from './src/screens/MenuScreen';
import { OrdersScreen } from './src/screens/OrdersScreen';
import { InventoryScreen } from './src/screens/InventoryScreen';
import { ReportsScreen } from './src/screens/ReportsScreen';

const TABS = [
  { key: 'customers', icon: '👥', label: 'Khách', title: 'Khách hàng', Screen: CustomersScreen },
  { key: 'menu', icon: '🍽️', label: 'Thực đơn', title: 'Thực đơn', Screen: MenuScreen },
  { key: 'orders', icon: '🧾', label: 'Đơn', title: 'Đơn hàng', Screen: OrdersScreen },
  { key: 'inventory', icon: '📦', label: 'Nhập kho', title: 'Nhập kho', Screen: InventoryScreen },
  { key: 'reports', icon: '📊', label: 'Báo cáo', title: 'Báo cáo', Screen: ReportsScreen },
] as const;

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <UiProvider>
        <AuthProvider>
          <Root />
        </AuthProvider>
      </UiProvider>
    </SafeAreaProvider>
  );
}

function Root() {
  const { user, ready } = useAuth();
  if (!ready) {
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.cream }}><ActivityIndicator color={C.green} /></View>;
  }
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.cream }} edges={['top', 'left', 'right']}>
      {user ? <Main /> : <LoginScreen />}
    </SafeAreaView>
  );
}

function Main() {
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('orders');
  const current = TABS.find((t) => t.key === tab)!;
  const insets = useSafeAreaInsets();
  const { user, logout } = useAuth();
  const { form, confirm, notify } = useUi();

  const account = async () => {
    const v = await form({
      title: `👤 ${user?.name || user?.username}`,
      text: 'Đổi mật khẩu bên dưới, hoặc bấm "Đăng xuất".',
      confirmText: 'Đổi mật khẩu', cancelText: 'Đóng',
      fields: [
        { name: 'current', label: 'Mật khẩu hiện tại', type: 'password', required: true },
        { name: 'next', label: 'Mật khẩu mới (tối thiểu 8 ký tự)', type: 'password', required: true },
        { name: 'again', label: 'Nhập lại mật khẩu mới', type: 'password', required: true },
      ],
    });
    if (!v) return;
    if (v.next !== v.again) return notify('Mật khẩu nhập lại không khớp.');
    try {
      await api('/api/auth/password', { method: 'POST', json: { current: v.current, next: v.next } });
      notify('Đã đổi mật khẩu.');
    } catch (e) {
      notify((e as Error).message);
    }
  };

  const signOut = async () => {
    if (await confirm({ title: 'Đăng xuất', text: 'Bạn muốn đăng xuất khỏi app?', confirmText: 'Đăng xuất', danger: true })) logout();
  };

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderColor: C.line }}>
        <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: C.navy, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: C.white, fontSize: 19 }}>✦</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 10, letterSpacing: 1.5, color: C.green, fontWeight: '800' }}>MIUNYUM</Text>
          <Text style={{ fontSize: 20, fontWeight: '800', color: C.text }}>{current.title}</Text>
        </View>
        <Pressable onPress={account} hitSlop={8} style={{ padding: 8, borderRadius: 99, borderWidth: 1, borderColor: C.line, backgroundColor: C.white }}>
          <Text>👤</Text>
        </Pressable>
        <Pressable onPress={signOut} hitSlop={8} style={{ paddingVertical: 8, paddingHorizontal: 10, borderRadius: 99, backgroundColor: '#fff1ef' }}>
          <Text style={{ color: C.red, fontWeight: '700', fontSize: 12 }}>Thoát</Text>
        </Pressable>
      </View>

      <View style={{ flex: 1 }}>
        <current.Screen key={current.key} />
      </View>

      <View style={{ flexDirection: 'row', borderTopWidth: 1, borderColor: C.line, backgroundColor: C.white, paddingBottom: insets.bottom }}>
        {TABS.map((t) => {
          const active = t.key === tab;
          return (
            <Pressable key={t.key} onPress={() => setTab(t.key)} style={{ flex: 1, alignItems: 'center', paddingVertical: 8 }}
              accessibilityRole="tab" accessibilityState={{ selected: active }}>
              <Text style={{ fontSize: 20, opacity: active ? 1 : 0.55 }}>{t.icon}</Text>
              <Text style={{ fontSize: 11, marginTop: 2, fontWeight: active ? '800' : '500', color: active ? C.navy : C.muted }}>{t.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
