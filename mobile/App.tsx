import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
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
  { key: 'orders', label: 'Đơn hàng', title: 'Đơn hàng', Screen: OrdersScreen },
  { key: 'customers', label: 'Khách', title: 'Khách hàng', Screen: CustomersScreen },
  { key: 'menu', label: 'Thực đơn', title: 'Thực đơn', Screen: MenuScreen },
  { key: 'inventory', label: 'Kho', title: 'Nhập kho', Screen: InventoryScreen },
  { key: 'reports', label: 'Báo cáo', title: 'Báo cáo', Screen: ReportsScreen },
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
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg }}><ActivityIndicator color={C.green} /></View>;
  }
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top', 'left', 'right']}>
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
      title: user?.name || user?.username || 'Tài khoản',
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
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 16, paddingRight: 10, height: 54, backgroundColor: C.white, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.lineStrong }}>
        <Text style={{ flex: 1, fontSize: 18, fontWeight: '600', color: C.text, letterSpacing: -0.2 }}>{current.title}</Text>
        <Pressable onPress={account} hitSlop={8} accessibilityLabel="Tài khoản"
          style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: C.brandSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: C.brandText, fontWeight: '600' }}>{(user?.name || user?.username || '·').trim().charAt(0).toUpperCase()}</Text>
        </Pressable>
        <Pressable onPress={signOut} hitSlop={8} style={{ paddingVertical: 8, paddingHorizontal: 8 }}>
          <Text style={{ color: C.muted, fontWeight: '500', fontSize: 14 }}>Đăng xuất</Text>
        </Pressable>
      </View>

      <View style={{ flex: 1 }}>
        <current.Screen key={current.key} />
      </View>

      <View style={{ flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.lineStrong, backgroundColor: C.white, paddingBottom: insets.bottom }}>
        {TABS.map((t) => {
          const active = t.key === tab;
          return (
            <Pressable key={t.key} onPress={() => setTab(t.key)} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', height: 52 }}
              accessibilityRole="tab" accessibilityState={{ selected: active }}>
              <View style={{ position: 'absolute', top: 0, left: '22%', right: '22%', height: 2, borderRadius: 2, backgroundColor: active ? C.brand : 'transparent' }} />
              <Text style={{ fontSize: 13, fontWeight: active ? '600' : '500', color: active ? C.brand : C.muted }}>{t.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
