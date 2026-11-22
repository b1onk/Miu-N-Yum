import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as Print from 'expo-print';

// App mobile = bản web MiuNyum chạy trong WebView, nên giao diện và chức năng luôn giống hệt web.
// Mặc định mở bản web đã deploy trên Netlify → dùng được ở bất kỳ mạng nào (Wi-Fi, 4G), không cần máy tính.
// Muốn thử với web chạy local thì đặt EXPO_PUBLIC_WEB_URL trong mobile/.env (xem .env.example).
const DEFAULT_WEB_URL = 'https://miunyum.netlify.app';
const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL || process.env.EXPO_PUBLIC_API_URL || DEFAULT_WEB_URL).replace(/\/+$/, '');
// Kiểu của react-native-webview dùng P = undefined → TS 6 coi props là never; ép về P = object
const WebViewC = WebView as unknown as typeof WebView<object>;

const ORIGIN = WEB_URL.match(/^https?:\/\/[^/]+/i)?.[0].toLowerCase() ?? WEB_URL;

// Màu nền mặc định của web (themeColor trong app/layout.tsx) – dùng trước khi trang báo màu thật
const LIGHT = '#f6f5f1';
const DARK = '#151513';

/**
 * Chạy bên trong trang web. WebView không tự làm được 3 việc mà trình duyệt làm:
 *  - tải file (<a download>: Xuất Excel, Xuất JSON) → tải bằng fetch rồi gửi base64 sang app để lưu / chia sẻ
 *  - window.print() (In / PDF) → gửi HTML của trang sang app để in bằng hộp thoại in của hệ điều hành
 *  - báo màu nền + chế độ sáng/tối để app tô vùng tai thỏ / thanh điều hướng cho khớp
 */
const BRIDGE = `(function () {
  if (window.__miuApp) return;
  window.__miuApp = true;
  var post = function (m) { window.ReactNativeWebView.postMessage(JSON.stringify(m)); };

  window.print = function () {
    var doc = document.documentElement.cloneNode(true);
    doc.querySelectorAll('script, noscript').forEach(function (n) { n.remove(); });
    var head = doc.querySelector('head');
    if (head) {
      var base = document.createElement('base');
      base.href = location.origin + '/';
      head.insertBefore(base, head.firstChild);
    }
    post({ type: 'print', html: '<!doctype html>' + doc.outerHTML });
  };

  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[download]') : null;
    if (!a || e.defaultPrevented) return;
    e.preventDefault();
    fetch(a.href, { credentials: 'same-origin' }).then(function (r) {
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (d) { throw new Error(d.error || ('Lỗi tải file (' + r.status + ')')); });
      var cd = r.headers.get('content-disposition') || '';
      var m = /filename\\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd);
      var name = m ? decodeURIComponent(m[1]) : (a.getAttribute('download') || a.pathname.split('/').pop() || 'tai-xuong');
      var mime = (r.headers.get('content-type') || 'application/octet-stream').split(';')[0];
      return r.blob().then(function (b) {
        return new Promise(function (res, rej) {
          var fr = new FileReader();
          fr.onload = function () { res(fr.result); };
          fr.onerror = rej;
          fr.readAsDataURL(b);
        });
      }).then(function (url) { post({ type: 'download', name: name, mime: mime, base64: String(url).split(',')[1] || '' }); });
    }).catch(function (err) { post({ type: 'error', message: String((err && err.message) || err) }); });
  }, true);

  var last = '';
  function report() {
    if (!document.body) return;
    var top = getComputedStyle(document.body).backgroundColor;
    var nav = document.querySelector('.bottom-nav');
    var ns = nav && getComputedStyle(nav);
    var bottom = ns && ns.display !== 'none' ? ns.backgroundColor : top;
    var msg = JSON.stringify({ type: 'theme', dark: document.documentElement.dataset.theme === 'dark', top: top, bottom: bottom });
    if (msg !== last) { last = msg; window.ReactNativeWebView.postMessage(msg); }
  }
  new MutationObserver(report).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  document.addEventListener('DOMContentLoaded', report);
  window.addEventListener('load', report);
  setInterval(report, 1000);
  report();
})(); true;`;

type BridgeMessage =
  | { type: 'theme'; dark: boolean; top: string; bottom: string }
  | { type: 'download'; name: string; mime: string; base64: string }
  | { type: 'print'; html: string }
  | { type: 'error'; message: string };

export default function App() {
  return (
    <SafeAreaProvider>
      <Shell />
    </SafeAreaProvider>
  );
}

function isInternal(url: string) {
  const u = url.toLowerCase();
  return u.startsWith(ORIGIN + '/') || u === ORIGIN || u.startsWith('about:') || u.startsWith('blob:') || u.startsWith('data:');
}

function Shell() {
  const insets = useSafeAreaInsets();
  const web = useRef<WebView<object>>(null);
  const canGoBack = useRef(false);
  const [theme, setTheme] = useState({ dark: false, top: LIGHT, bottom: LIGHT });
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Nút Back của Android: lùi trang trong web trước, hết trang mới thoát app
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canGoBack.current && web.current) {
        web.current.goBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, []);

  const onNav = useCallback((nav: WebViewNavigation) => { canGoBack.current = nav.canGoBack; }, []);

  // Link ra ngoài (tel:, mailto:, trang khác) mở bằng app tương ứng của máy, không mở trong app
  const onShouldStart = useCallback((req: { url: string }) => {
    if (isInternal(req.url)) return true;
    Linking.openURL(req.url).catch(() => {});
    return false;
  }, []);

  const onMessage = useCallback(async (e: WebViewMessageEvent) => {
    if (!isInternal(e.nativeEvent.url)) return;
    let msg: BridgeMessage;
    try { msg = JSON.parse(e.nativeEvent.data); } catch { return; }
    try {
      if (msg.type === 'theme') {
        const ok = (c: string) => /^(#|rgba?\()/i.test(c);
        const top = ok(msg.top) ? msg.top : msg.dark ? DARK : LIGHT;
        setTheme({ dark: msg.dark, top, bottom: ok(msg.bottom) ? msg.bottom : top });
      } else if (msg.type === 'download') {
        const name = msg.name.replace(/[\\/:*?"<>|]+/g, '_');
        const file = new File(Paths.cache, name);
        if (file.exists) file.delete();
        file.create();
        file.write(msg.base64, { encoding: 'base64' });
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(file.uri, { mimeType: msg.mime, dialogTitle: name });
        } else {
          Alert.alert('Đã tải xong', `Đã lưu ${name}.`);
        }
      } else if (msg.type === 'print') {
        await Print.printAsync({ html: msg.html });
      } else if (msg.type === 'error') {
        Alert.alert('Không tải được file', msg.message);
      }
    } catch (err) {
      const text = (err as Error)?.message || String(err);
      // Người dùng tự đóng hộp thoại in / chia sẻ thì không cần báo lỗi
      if (!/cancel|dismiss|huỷ|hủy/i.test(text)) Alert.alert('Có lỗi xảy ra', text);
    }
  }, []);

  const retry = () => { setFailed(false); setAttempt((n) => n + 1); };
  const fallbackBg = theme.dark ? DARK : LIGHT;

  return (
    <View style={{ flex: 1, backgroundColor: theme.top }}>
      <StatusBar style={theme.dark ? 'light' : 'dark'} />
      <View style={{ height: insets.top }} />
      <View style={{ flex: 1, paddingLeft: insets.left, paddingRight: insets.right }}>
        {failed ? (
          <Offline dark={theme.dark} onRetry={retry} />
        ) : (
          <WebViewC
            key={attempt}
            ref={web}
            source={{ uri: WEB_URL }}
            style={{ flex: 1, backgroundColor: fallbackBg }}
            containerStyle={{ backgroundColor: fallbackBg }}
            injectedJavaScriptBeforeContentLoaded={BRIDGE}
            injectedJavaScript={BRIDGE}
            onMessage={onMessage}
            onNavigationStateChange={onNav}
            onShouldStartLoadWithRequest={onShouldStart}
            onError={() => setFailed(true)}
            onContentProcessDidTerminate={() => web.current?.reload()}
            onRenderProcessGone={() => web.current?.reload()}
            startInLoadingState
            renderLoading={() => (
              <View style={{ ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: fallbackBg }}>
                <ActivityIndicator color={theme.dark ? '#e8e6df' : '#173b32'} />
              </View>
            )}
            applicationNameForUserAgent="MiuNyumApp/1.0"
            javaScriptEnabled
            domStorageEnabled
            sharedCookiesEnabled
            setSupportMultipleWindows={false}
            allowsBackForwardNavigationGestures
            allowsInlineMediaPlayback
            bounces={false}
            overScrollMode="never"
            contentInsetAdjustmentBehavior="never"
            // Giữ cỡ chữ đúng như web, không phóng theo cỡ chữ hệ thống Android (tránh vỡ bố cục)
            textZoom={100}
            webviewDebuggingEnabled={__DEV__}
          />
        )}
      </View>
      <View style={{ height: insets.bottom, backgroundColor: failed ? theme.top : theme.bottom }} />
    </View>
  );
}

function Offline({ dark, onRetry }: { dark: boolean; onRetry: () => void }) {
  const text = dark ? '#e8e6df' : '#1b1f1d';
  const muted = dark ? '#9a9890' : '#686f6b';
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 10 }}>
      <Text style={{ fontSize: 18, fontWeight: '600', color: text }}>Không kết nối được máy chủ</Text>
      <Text style={{ fontSize: 14, color: muted, textAlign: 'center', lineHeight: 20 }}>
        Kiểm tra kết nối mạng rồi thử lại.{'\n'}
        <Text style={{ fontSize: 12 }}>{WEB_URL}</Text>
      </Text>
      <Pressable onPress={onRetry}
        style={({ pressed }) => ({ marginTop: 12, paddingVertical: 12, paddingHorizontal: 24, borderRadius: 8, backgroundColor: '#173b32', opacity: pressed ? 0.85 : 1 })}>
        <Text style={{ color: '#fff', fontWeight: '600', fontSize: 15 }}>Thử lại</Text>
      </Pressable>
    </View>
  );
}
