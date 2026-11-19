import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { useAuth } from '../auth';
import { API_URL } from '../api';
import { Button, C, ErrorBox, Field, Panel } from '../ui';

export function LoginScreen() {
  const { login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!username.trim() || !password) return setError('Vui lòng nhập tên đăng nhập và mật khẩu.');
    setBusy(true);
    setError('');
    try {
      await login(username.trim(), password);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.cream }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 20 }} keyboardShouldPersistTaps="handled">
        <View style={{ alignItems: 'center', marginBottom: 22 }}>
          <View style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: C.navy, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: C.white, fontSize: 32 }}>✦</Text>
          </View>
          <Text style={{ marginTop: 12, fontSize: 12, letterSpacing: 2, color: C.green, fontWeight: '800' }}>MIUNYUM</Text>
          <Text style={{ fontSize: 26, fontWeight: '800', color: C.text, marginTop: 2 }}>Sổ quản lý quán</Text>
        </View>
        <Panel>
          <Field label="Tên đăng nhập" value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false}
            autoComplete="username" textContentType="username" returnKeyType="next" />
          <Field label="Mật khẩu" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password"
            textContentType="password" returnKeyType="go" onSubmitEditing={submit} />
          <ErrorBox message={error} />
          <Button title={busy ? 'Đang đăng nhập…' : 'Đăng nhập'} onPress={submit} disabled={busy} style={{ marginTop: 12 }} />
          <Text style={{ color: C.muted, fontSize: 11, textAlign: 'center', marginTop: 14 }}>Máy chủ: {API_URL}</Text>
        </Panel>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
