// Chạy: npm test — giả lập bộ nhận giọng nói của Chrome để kiểm tra không mất / lặp chữ
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SpeechSession, sessionText, type Recognizer, type SpeechResult } from './speech-session';

/** Giả lập Chrome: mỗi trang 1 phiên; phiên mới bật thì phiên cũ bị huỷ và báo "kết thúc" muộn. */
class FakeRec implements Recognizer {
  static all: FakeRec[] = [];
  static running: FakeRec | null = null;
  lang = ''; continuous = false; interimResults = false; maxAlternatives = 1;
  onstart: (() => void) | null = null;
  onspeechstart: (() => void) | null = null;
  onresult: ((e: { results: ArrayLike<SpeechResult> }) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  results: SpeechResult[] = [];
  ended = false;
  constructor() { FakeRec.all.push(this); }
  start() {
    const old = FakeRec.running;
    if (old && old !== this) queueMicrotask(() => old.finish('aborted')); // Chrome huỷ phiên cũ, báo muộn
    FakeRec.running = this;
    queueMicrotask(() => this.onstart?.());
  }
  stop() { queueMicrotask(() => this.finish()); }
  abort() { queueMicrotask(() => this.finish('aborted')); }
  finish(err?: string) {
    if (this.ended) return;
    this.ended = true;
    if (FakeRec.running === this) FakeRec.running = null;
    if (err) this.onerror?.({ error: err });
    this.onend?.();
  }
  /** Nói: interim rồi chốt. */
  say(text: string, final = true, confidence = 0.9) {
    const r = Object.assign([{ transcript: text, confidence }], { isFinal: final }) as unknown as SpeechResult;
    const last = this.results[this.results.length - 1];
    if (last && !last.isFinal) this.results[this.results.length - 1] = r; else this.results.push(r);
    this.onresult?.({ results: this.results });
  }
}
const tick = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  FakeRec.all = []; FakeRec.running = null;
  const log = { committed: [] as string[], live: '', listening: false, hearing: false, errors: [] as string[] };
  const s = new SpeechSession(FakeRec, {
    live: (t) => { log.live = t; },
    commit: (t) => { log.committed.push(t); },
    state: (x) => { log.listening = x.listening; log.hearing = x.hearing; },
    error: (m) => { log.errors.push(m); },
  });
  return { s, log, rec: () => FakeRec.all[FakeRec.all.length - 1] };
}

test('nói liền một mạch: không mất chữ', async () => {
  const { s, log, rec } = setup();
  s.start(); await tick();
  rec().say('chị Lan ở 25 Hải', false);
  assert.equal(log.live, 'chị Lan ở 25 Hải');
  rec().say('chị Lan ở 25 Hải Phòng');
  rec().say('lấy 2 hộp gà cá mix', false);
  assert.equal(log.live, 'chị Lan ở 25 Hải Phòng lấy 2 hộp gà cá mix');
  s.stop(); // bấm dừng khi câu cuối chưa chốt → vẫn giữ
  assert.deepEqual(log.committed, ['chị Lan ở 25 Hải Phòng lấy 2 hộp gà cá mix']);
  assert.equal(log.listening, false);
});

test('trình duyệt tự ngắt giữa chừng: chốt chữ rồi nghe tiếp ngay', async () => {
  const { s, log, rec } = setup();
  s.start(); await tick();
  rec().say('chị Lan');
  rec().finish(); // Chrome tự ngắt
  assert.deepEqual(log.committed, ['chị Lan']);
  assert.equal(FakeRec.all.length, 2, 'đã bật phiên mới');
  await tick();
  rec().say('2 hộp gà cá mix');
  s.stop();
  assert.deepEqual(log.committed, ['chị Lan', '2 hộp gà cá mix']);
});

test('bật lại liên tục (mở hộp thoại 2 lần, bấm micro khi đang nghe): phiên cũ tắt muộn không phá phiên mới', async () => {
  const { s, log, rec } = setup();
  s.start();
  s.start(); // React dev chạy 2 lần / người dùng bấm lại
  await tick(); await tick();
  assert.equal(log.listening, true, 'vẫn đang nghe');
  rec().say('anh Bình 0905123456');
  await tick();
  assert.equal(log.live, 'anh Bình 0905123456');
  s.stop();
  assert.deepEqual(log.committed, ['anh Bình 0905123456']);
});

test('Chrome Android trả cộng dồn: không lặp chữ', () => {
  const R = (t: string, f = true) => Object.assign([{ transcript: t, confidence: 0.9 }], { isFinal: f }) as unknown as SpeechResult;
  assert.equal(sessionText([R('gà'), R('gà cá'), R('gà cá mix')]).text, 'gà cá mix');
  assert.equal(sessionText([R('chị Lan'), R('chị Lan ở 25'), R('chị Lan ở 25 Hải Phòng', false)]).text, 'chị Lan ở 25 Hải Phòng');
  assert.equal(sessionText([R('chị Lan'), R('ở 25 Hải Phòng')]).text, 'chị Lan ở 25 Hải Phòng'); // Chrome máy tính: từng đoạn
});

test('nói riêng 1 ô: dừng ngay sau câu đầu', async () => {
  const { s, log, rec } = setup();
  s.start(true); await tick();
  rec().say('0905 123 456');
  assert.deepEqual(log.committed, ['0905 123 456']);
  assert.equal(log.listening, false);
});

test('báo đang nghe thấy tiếng, báo lỗi micro dễ hiểu', async () => {
  const { s, log, rec } = setup();
  s.start(); await tick();
  rec().onspeechstart?.();
  assert.equal(log.hearing, true);
  rec().onerror?.({ error: 'not-allowed' });
  rec().finish();
  assert.match(log.errors[0], /cho phép Micro/);
  assert.equal(log.listening, false);
});
