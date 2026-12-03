import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, Animated, BackHandler, Easing, Linking, Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as Print from 'expo-print';
import type { ExpoSpeechRecognitionOptions } from 'expo-speech-recognition';

// Nhận giọng nói bằng bộ nhận của điện thoại (Google trên Android, Apple trên iOS): WebView không có
// SpeechRecognition như trình duyệt. Bản app build trước khi thêm thư viện này không có phần native
// → nạp có kiểm tra, thiếu thì web tự báo không dùng được (cập nhật OTA không làm app cũ bị lỗi).
let Speech: typeof import('expo-speech-recognition').ExpoSpeechRecognitionModule | null = null;
try { Speech = require('expo-speech-recognition').ExpoSpeechRecognitionModule; } catch { Speech = null; }

// App mobile = bản web MiuNyum chạy trong WebView, nên giao diện và chức năng luôn giống hệt web.
// Mặc định mở bản web đã deploy trên Netlify → dùng được ở bất kỳ mạng nào (Wi-Fi, 4G), không cần máy tính.
// Muốn thử với web chạy local thì đặt EXPO_PUBLIC_WEB_URL trong mobile/.env (xem .env.example).
const DEFAULT_WEB_URL = 'https://miunyum.netlify.app';
const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL || process.env.EXPO_PUBLIC_API_URL || DEFAULT_WEB_URL).replace(/\/+$/, '');
// Kiểu của react-native-webview dùng P = undefined → TS 6 coi props là never; ép về P = object
const WebViewC = WebView as unknown as typeof WebView<object>;

const ORIGIN = WEB_URL.match(/^https?:\/\/[^/]+/i)?.[0].toLowerCase() ?? WEB_URL;

// Màu nền mặc định của web (themeColor trong app/layout.tsx) – dùng trước khi trang báo màu thật
const LIGHT = '#fbf8ea';
const DARK = '#1b1714';

/**
 * SpeechRecognition giả cho trang web, cùng cách dùng với của trình duyệt (start/stop/abort, onresult…),
 * nên phần ghi đơn bằng giọng nói của web chạy y nguyên. Lệnh gửi sang app, app nhận giọng nói bằng
 * bộ nhận của điện thoại rồi gửi kết quả lại qua window.__miuSpeechEvent.
 * Mỗi phiên có số riêng: sự kiện muộn của phiên cũ (đã huỷ) bị bỏ qua, không phá phiên mới.
 */
const SPEECH_SHIM = !Speech ? '' : `
  var active = null, seq = 0;
  function Rec() {
    this.lang = 'vi-VN'; this.continuous = false; this.interimResults = false; this.maxAlternatives = 1;
    this.contextualStrings = null;
    this.onstart = this.onspeechstart = this.onresult = this.onerror = this.onend = null;
    this._results = []; this._id = 0;
  }
  Rec.prototype._finish = function (err) {
    var self = this;
    if (active === self) active = null;
    setTimeout(function () { if (err && self.onerror) self.onerror({ error: err }); if (self.onend) self.onend(); }, 0);
  };
  Rec.prototype.start = function () {
    if (active && active !== this) active._finish('aborted');
    active = this; this._results = []; this._id = ++seq;
    post({ type: 'speech', cmd: 'start', id: this._id, lang: this.lang, continuous: !!this.continuous, interim: !!this.interimResults,
      alts: this.maxAlternatives || 1, hints: (this.contextualStrings || []).slice(0, 100) });
  };
  Rec.prototype.stop = function () { if (active === this) post({ type: 'speech', cmd: 'stop', id: this._id }); };
  Rec.prototype.abort = function () { if (active === this) { post({ type: 'speech', cmd: 'abort', id: this._id }); this._finish('aborted'); } };
  window.__miuSpeechEvent = function (ev) {
    var r = active;
    if (!r || ev.id !== r._id) return;
    if (ev.type === 'start') { if (r.onstart) r.onstart(); }
    else if (ev.type === 'speechstart') { if (r.onspeechstart) r.onspeechstart(); }
    else if (ev.type === 'result') {
      var item = ev.alts.map(function (a) { return { transcript: a.transcript, confidence: a.confidence > 0 ? a.confidence : 0 }; });
      item.isFinal = !!ev.isFinal;
      var last = r._results[r._results.length - 1];
      if (last && !last.isFinal) r._results[r._results.length - 1] = item; else r._results.push(item);
      if (r.onresult) r.onresult({ results: r._results, resultIndex: r._results.length - 1 });
    }
    else if (ev.type === 'error') { if (r.onerror) r.onerror({ error: ev.error }); }
    else if (ev.type === 'end') { active = null; if (r.onend) r.onend(); }
  };
  window.SpeechRecognition = window.webkitSpeechRecognition = Rec;
  window.__miuNativeSpeech = true;
`;

/**
 * Chạy bên trong trang web. WebView không tự làm được 4 việc mà trình duyệt làm:
 *  - tải file (<a download>: Xuất Excel, Xuất JSON) → tải bằng fetch rồi gửi base64 sang app để lưu / chia sẻ
 *  - window.print() (In / PDF) → gửi HTML của trang sang app để in bằng hộp thoại in của hệ điều hành
 *  - phím Back Android: đóng hộp thoại đang mở trước, không có mới lùi trang (__miuBack)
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

  window.__miuBack = function () {
    if (document.querySelector('.modal-back, .pop-menu, .tx-panel, .ai-float')) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    } else post({ type: 'back' });
  };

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
${SPEECH_SHIM}
})(); true;`;

type BridgeMessage =
  | { type: 'theme'; dark: boolean; top: string; bottom: string }
  | { type: 'download'; name: string; mime: string; base64: string }
  | { type: 'print'; html: string }
  | { type: 'back' }
  | { type: 'error'; message: string }
  | SpeechCmd;

type SpeechCmd =
  | { type: 'speech'; cmd: 'start'; id: number; lang: string; continuous: boolean; interim: boolean; alts: number; hints: string[] }
  | { type: 'speech'; cmd: 'stop' | 'abort'; id: number };
type StartCmd = Extract<SpeechCmd, { cmd: 'start' }>;

// Mã lỗi của điện thoại → mã lỗi của trình duyệt mà web đã biết xử lý
const SPEECH_ERROR: Record<string, string> = {
  'speech-timeout': 'no-speech', interrupted: 'aborted', client: 'aborted',
  busy: 'network', 'too-many-requests': 'network', unknown: 'aborted',
};

/** Nhận giọng nói bằng điện thoại cho trang web. Điện thoại chỉ chạy 1 phiên: bật phiên mới thì huỷ phiên cũ,
 *  đợi nó tắt hẳn rồi mới bật, sự kiện gửi kèm số phiên để web bỏ qua sự kiện muộn của phiên cũ. */
function useNativeSpeech(web: React.RefObject<WebView<object> | null>) {
  const s = useRef({ running: 0, busy: false, pending: null as StartCmd | null });
  const toWeb = useCallback((ev: object) => {
    // Ký tự xuống dòng Unicode U+2028/2029 làm hỏng mã JS chèn vào trang: đổi sang dạng thoát
    const json = JSON.stringify(ev).split(String.fromCharCode(0x2028)).join(String.fromCharCode(92) + 'u2028').split(String.fromCharCode(0x2029)).join(String.fromCharCode(92) + 'u2029');
    web.current?.injectJavaScript(`window.__miuSpeechEvent && window.__miuSpeechEvent(${json}); true;`);
  }, [web]);

  const begin = useCallback(async (cmd: StartCmd) => {
    if (!Speech) return;
    const perm = await Speech.requestPermissionsAsync().catch(() => ({ granted: false }));
    if (!perm.granted) { toWeb({ type: 'error', id: cmd.id, error: 'not-allowed' }); toWeb({ type: 'end', id: cmd.id }); return; }
    if (s.current.pending && s.current.pending.id !== cmd.id) return; // đã có lệnh mới hơn
    s.current.pending = null;
    s.current.running = cmd.id;
    s.current.busy = true;
    const opts: ExpoSpeechRecognitionOptions = {
      lang: cmd.lang || 'vi-VN', interimResults: cmd.interim, continuous: cmd.continuous,
      maxAlternatives: Math.max(1, Math.min(cmd.alts, 5)), contextualStrings: cmd.hints, addsPunctuation: false,
    };
    try { Speech.start(opts); } catch (e) {
      s.current.busy = false;
      toWeb({ type: 'error', id: cmd.id, error: 'service-not-allowed' });
      toWeb({ type: 'end', id: cmd.id });
      console.warn('speech start', e);
    }
  }, [toWeb]);

  useEffect(() => {
    if (!Speech) return;
    const id = () => s.current.running;
    const subs = [
      Speech.addListener('start', () => toWeb({ type: 'start', id: id() })),
      Speech.addListener('speechstart', () => toWeb({ type: 'speechstart', id: id() })),
      Speech.addListener('result', (e) => toWeb({
        type: 'result', id: id(), isFinal: e.isFinal, alts: e.results.map((r) => ({ transcript: r.transcript, confidence: r.confidence })),
      })),
      Speech.addListener('error', (e) => toWeb({ type: 'error', id: id(), error: SPEECH_ERROR[e.error] ?? e.error })),
      Speech.addListener('end', () => {
        s.current.busy = false;
        toWeb({ type: 'end', id: id() });
        const next = s.current.pending;
        if (next) begin(next);
      }),
    ];
    return () => { subs.forEach((x) => x.remove()); Speech?.abort(); };
  }, [toWeb, begin]);

  return useCallback((cmd: SpeechCmd) => {
    if (!Speech) return;
    if (cmd.cmd === 'start') {
      if (s.current.busy) { s.current.pending = cmd; Speech.abort(); } // đợi phiên cũ tắt hẳn
      else { s.current.pending = cmd; begin(cmd); }
    } else if (cmd.id === s.current.running && s.current.busy) {
      if (cmd.cmd === 'stop') Speech.stop(); else Speech.abort();
    } else if (s.current.pending?.id === cmd.id) s.current.pending = null; // huỷ trước khi kịp bật
  }, [begin]);
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Shell />
    </SafeAreaProvider>
  );
}

/** Đúng trang của app (cùng origin). Chỉ trang này được dùng cầu nối JS (tải file, in, micro…). */
function isAppPage(url: string) {
  const u = url.toLowerCase();
  return u === ORIGIN || u.startsWith(ORIGIN + '/') || u.startsWith(ORIGIN + '?') || u.startsWith(ORIGIN + '#');
}

/** Tên tệp tải về: bỏ ký tự đường dẫn/điều khiển, không cho "." hay ".." đứng đầu (ghi ra ngoài thư mục cache). */
function safeFileName(raw: string) {
  const name = String(raw).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/^[.\s]+/, '').trim().slice(0, 120);
  return name || 'tai-xuong';
}

function Shell() {
  const insets = useSafeAreaInsets();
  const systemDark = useColorScheme() === 'dark';
  const web = useRef<WebView<object>>(null);
  const canGoBack = useRef(false);
  const [theme, setTheme] = useState(() => ({ dark: systemDark, top: systemDark ? DARK : LIGHT, bottom: systemDark ? DARK : LIGHT }));
  const [ready, setReady] = useState(false); // web đã hiện, ẩn màn hình chờ
  const pageLoaded = useRef(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const speech = useNativeSpeech(web);

  // Nút Back của Android: đóng hộp thoại → lùi trang trong web → hết trang mới thoát app
  const goBack = useCallback(() => {
    if (canGoBack.current && web.current) web.current.goBack();
    else BackHandler.exitApp();
  }, []);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (pageLoaded.current && web.current) web.current.injectJavaScript(`window.__miuBack ? window.__miuBack() : window.ReactNativeWebView.postMessage('{"type":"back"}'); true;`);
      else goBack();
      return true;
    });
    return () => sub.remove();
  }, [goBack]);
  const onNav = useCallback((nav: WebViewNavigation) => { canGoBack.current = nav.canGoBack; }, []);

  // Link ra ngoài (tel:, mailto:, trang khác) mở bằng app tương ứng của máy, không mở trong app
  const onShouldStart = useCallback((req: { url: string }) => {
    if (isAppPage(req.url) || req.url === 'about:blank') return true;
    // data:/blob: do trang tự tạo không được mở thành trang trong app (trang đó sẽ dùng được cầu nối JS)
    if (/^(data|blob|javascript):/i.test(req.url)) return false;
    Linking.openURL(req.url).catch(() => {});
    return false;
  }, []);

  const onMessage = useCallback(async (e: WebViewMessageEvent) => {
    if (!isAppPage(e.nativeEvent.url)) return;
    let msg: BridgeMessage;
    try { msg = JSON.parse(e.nativeEvent.data); } catch { return; }
    try {
      if (msg.type === 'theme') {
        const ok = (c: string) => /^(#|rgba?\()/i.test(c);
        const top = ok(msg.top) ? msg.top : msg.dark ? DARK : LIGHT;
        setTheme({ dark: msg.dark, top, bottom: ok(msg.bottom) ? msg.bottom : top });
      } else if (msg.type === 'download') {
        const name = safeFileName(msg.name);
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
      } else if (msg.type === 'back') {
        goBack();
      } else if (msg.type === 'speech') {
        speech(msg);
      } else if (msg.type === 'error') {
        Alert.alert('Không tải được file', msg.message);
      }
    } catch (err) {
      const text = (err as Error)?.message || String(err);
      // Người dùng tự đóng hộp thoại in / chia sẻ thì không cần báo lỗi
      if (!/cancel|dismiss|huỷ|hủy/i.test(text)) Alert.alert('Có lỗi xảy ra', text);
    }
  }, [goBack, speech]);

  const onFail = useCallback(() => { pageLoaded.current = false; canGoBack.current = false; setFailed(true); }, []);
  const retry = useCallback(() => { setReady(false); setFailed(false); setAttempt((n) => n + 1); }, []);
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
            onError={onFail}
            onLoad={() => { pageLoaded.current = true; setReady(true); }}
            onContentProcessDidTerminate={() => web.current?.reload()}
            onRenderProcessGone={() => web.current?.reload()}
            applicationNameForUserAgent="MiuNyumApp/1.0"
            javaScriptEnabled
            domStorageEnabled
            sharedCookiesEnabled
            setSupportMultipleWindows={false}
            allowsBackForwardNavigationGestures
            allowsInlineMediaPlayback
            // Trang web ghi âm (dự phòng khi máy không tự nhận giọng nói): chỉ trang của app được dùng micro,
            // trang khác bị từ chối. Quyền micro của hệ thống vẫn hỏi người dùng.
            mediaCapturePermissionGrantType="grantIfSameHostElseDeny"
            bounces={false}
            overScrollMode="never"
            contentInsetAdjustmentBehavior="never"
            // Giữ cỡ chữ đúng như web, không phóng theo cỡ chữ hệ thống Android (tránh vỡ bố cục)
            textZoom={100}
            webviewDebuggingEnabled={__DEV__}
          />
        )}
        {!failed && <Loading key={'load' + attempt} dark={theme.dark} done={ready} />}
      </View>
      <View style={{ height: insets.bottom, backgroundColor: failed ? theme.top : theme.bottom }} />
    </View>
  );
}

/** 0 → 1 → 0 lặp lại, chạy trên luồng native nên vẫn mượt khi web đang tải. Đứng yên nếu máy bật giảm chuyển động. */
function useLoop(ms: number) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let stop = false;
    let anim: Animated.CompositeAnimation | undefined;
    AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then((reduced) => {
      if (stop || reduced) return;
      const step = (toValue: number) => Animated.timing(v, { toValue, duration: ms, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
      anim = Animated.loop(Animated.sequence([step(1), step(0)]));
      anim.start();
    });
    return () => { stop = true; anim?.stop(); };
  }, [v, ms]);
  return v;
}

const colors = (dark: boolean) => (dark
  ? { bg: DARK, text: '#f3eadd', muted: '#b0a191', button: '#4f8046' }
  : { bg: LIGHT, text: '#3a2a22', muted: '#75645a', button: '#47743f' });

/** Màn hình chờ: mèo nhún và chớp mắt, mờ dần khi web hiện xong. */
function Loading({ dark, done }: { dark: boolean; done: boolean }) {
  const c = colors(dark);
  const bob = useLoop(650);
  const fade = useRef(new Animated.Value(1)).current;
  const [gone, setGone] = useState(false);
  const [blink, setBlink] = useState(false);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (done) Animated.timing(fade, { toValue: 0, duration: 260, useNativeDriver: true }).start(() => setGone(true));
  }, [done, fade]);
  useEffect(() => {
    if (done) return;
    let off: ReturnType<typeof setTimeout> | undefined;
    const on = setInterval(() => { setBlink(true); off = setTimeout(() => setBlink(false), 160); }, 2200);
    const late = setTimeout(() => setSlow(true), 8000);
    return () => { clearInterval(on); clearTimeout(off); clearTimeout(late); };
  }, [done]);

  if (gone) return null;
  const cat = { width: 150, height: 158 };
  return (
    <Animated.View pointerEvents={done ? 'none' : 'auto'} style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: c.bg, opacity: fade }]}>
      <Animated.View style={{ transform: [{ translateY: bob.interpolate({ inputRange: [0, 1], outputRange: [0, -14] }) }] }}>
        <Animated.Image source={require('./assets/cat-awake.png')} style={cat} resizeMode="contain" />
        <Animated.Image source={require('./assets/cat-blink.png')} style={[cat, styles.over, { opacity: blink ? 1 : 0 }]} resizeMode="contain" />
      </Animated.View>
      <Animated.View style={[styles.shadow, { transform: [{ scaleX: bob.interpolate({ inputRange: [0, 1], outputRange: [1, 0.78] }) }] }]} />
      <Text style={[styles.brand, { color: c.text }]}>MiuNyum</Text>
      <Text style={[styles.note, { color: c.muted }]} accessibilityLiveRegion="polite">{slow ? 'Mạng hơi chậm, boss vẫn đang đợi…' : 'Boss đang mở cửa quán…'}</Text>
    </Animated.View>
  );
}

/** Mất mạng: mèo ngủ, tự thử lại mỗi 5 giây. */
function Offline({ dark, onRetry }: { dark: boolean; onRetry: () => void }) {
  const c = colors(dark);
  const breathe = useLoop(1500);
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      const abort = new AbortController();
      const limit = setTimeout(() => abort.abort(), 4000);
      try {
        await fetch(WEB_URL + '/manifest.webmanifest', { method: 'HEAD', cache: 'no-store', signal: abort.signal });
        if (!stop) onRetry();
      } catch {
        if (!stop) timer = setTimeout(check, 5000);
      } finally {
        clearTimeout(limit);
      }
    };
    timer = setTimeout(check, 5000);
    return () => { stop = true; clearTimeout(timer); };
  }, [onRetry]);

  return (
    <View style={[styles.center, { flex: 1, padding: 32, backgroundColor: c.bg }]}>
      <Animated.Image source={require('./assets/cat-sleep.png')} resizeMode="contain"
        style={{ width: 180, height: 143, transform: [{ scaleY: breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 1.035] }) }] }} />
      <Text style={[styles.title, { color: c.text }]}>Mất kết nối rồi</Text>
      <Text style={[styles.note, { color: c.muted }]}>Boss ngủ một giấc đợi mạng. Kiểm tra Wi-Fi hoặc 4G, có mạng app sẽ tự mở lại.</Text>
      <Pressable onPress={onRetry} accessibilityRole="button"
        style={({ pressed }) => [styles.button, { backgroundColor: c.button, transform: [{ scale: pressed ? 0.95 : 1 }] }]}>
        <Text style={styles.buttonText}>Thử lại ngay</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  over: { position: 'absolute', left: 0, top: 0 },
  shadow: { width: 84, height: 10, borderRadius: 5, backgroundColor: 'rgba(58,42,34,.14)', marginTop: 4 },
  brand: { fontSize: 28, fontWeight: '800', marginTop: 18 },
  title: { fontSize: 22, fontWeight: '800', marginTop: 18, marginBottom: 6 },
  note: { fontSize: 15, lineHeight: 22, textAlign: 'center', maxWidth: 300 },
  button: { marginTop: 22, minHeight: 50, paddingHorizontal: 30, borderRadius: 25, justifyContent: 'center' },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});