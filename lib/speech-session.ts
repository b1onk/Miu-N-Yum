// Quản lý phiên nhận giọng nói của trình duyệt (Web Speech API), tách khỏi React để test được.
//
// Những điểm dễ làm mất chữ (đã gặp):
//  - Mỗi trang chỉ chạy được 1 phiên. Bật phiên mới khi phiên cũ chưa tắt hẳn → phiên cũ tắt muộn và
//    sự kiện "kết thúc" của nó làm hỏng trạng thái phiên mới. → Phiên cũ bị tháo hết sự kiện trước khi bật phiên mới.
//  - Trình duyệt tự ngắt sau một lúc im lặng / ~1 phút. → Tự bật lại ngay, chữ đã nghe được chốt trước.
//  - Chrome Android trả kết quả cộng dồn ("gà", "gà cá", "gà cá mix"). → Chỉ giữ bản đầy đủ nhất.
//  - Bấm dừng khi câu cuối chưa chốt. → Chốt luôn phần đang nghe dở.

export interface Alt { transcript: string; confidence: number }
export interface SpeechResult { isFinal: boolean; length: number; [i: number]: Alt }
export interface Recognizer {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number;
  /** Từ gợi ý (tên món): app điện thoại dùng để nghe đúng tên món hơn; trình duyệt bỏ qua. */
  contextualStrings?: string[];
  start(): void; stop(): void; abort(): void;
  onstart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onresult: ((e: { results: ArrayLike<SpeechResult> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
export type RecognizerCtor = new () => Recognizer;

export interface SessionEvents {
  /** Chữ của phiên đang nghe (chưa chốt), cập nhật liên tục. */
  live(text: string): void;
  /** Chữ đã chốt (phiên kết thúc, bị dừng, hoặc chuyển phần). */
  commit(text: string, unclear: string[]): void;
  /** listening: micro đang mở; hearing: đang nghe thấy tiếng nói. */
  state(s: { listening: boolean; hearing: boolean }): void;
  /** code: mã lỗi gốc của trình duyệt (để chuyển sang cách ghi âm khi máy không nhận giọng nói được). */
  error(message: string, code?: string): void;
}

const ERRORS: Record<string, string> = {
  'not-allowed': 'Chưa cho phép dùng micro. Bấm biểu tượng ổ khoá cạnh địa chỉ trang → cho phép Micro, rồi thử lại.',
  'service-not-allowed': 'Trình duyệt không cho nhận giọng nói ở trang này. Hãy dùng Chrome hoặc Safari.',
  'audio-capture': 'Không tìm thấy micro, hoặc ứng dụng khác đang dùng micro.',
  network: 'Nhận giọng nói cần có mạng. Hãy kiểm tra kết nối.',
  'language-not-supported': 'Trình duyệt này chưa nhận được tiếng Việt. Hãy dùng Chrome.',
};
const LOW_CONFIDENCE = 0.55; // dưới mức này coi là nghe chưa rõ (0 = trình duyệt không báo, bỏ qua)
const low = (s: string) => s.toLocaleLowerCase('vi');
export const joinText = (a: string, b: string) => [a.trim(), b.trim()].filter(Boolean).join(' ');

/** Ghép kết quả của 1 phiên thành chữ, xử lý kiểu trả cộng dồn của Chrome Android. */
export function sessionText(results: ArrayLike<SpeechResult>, pick: (r: SpeechResult) => Alt = (r) => r[0]): { text: string; finals: number; unclear: string[] } {
  const finals: string[] = [];
  const unclear: string[] = [];
  let mid = '';
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    if (!r.isFinal) { mid += r[0].transcript; continue; }
    const t = pick(r).transcript.trim();
    if (!t) continue;
    finals.push(t);
    const c = r[0].confidence;
    if (c > 0 && c < LOW_CONFIDENCE) unclear.push(t);
  }
  const kept = finals.filter((f, k) => !(finals[k + 1] && low(finals[k + 1]).startsWith(low(f))));
  const said = kept.join(' ');
  mid = mid.trim();
  if (said && low(mid).startsWith(low(said))) mid = mid.slice(said.length); // phần đang nói cũng cộng dồn
  return { text: joinText(said, mid), finals: kept.length, unclear };
}

export class SpeechSession {
  private rec: Recognizer | null = null;
  private want = false;
  private once = false;
  private text = '';
  private unclear: string[] = [];

  constructor(private Ctor: RecognizerCtor, private on: SessionEvents, private pick?: (r: SpeechResult) => Alt, private hints?: () => string[]) {}

  get active() { return this.want || !!this.rec; }

  /** Bắt đầu nghe. once: dừng sau câu đầu tiên (nói riêng 1 ô). Đang nghe thì chốt chữ cũ trước. */
  start(once = false) {
    this.detach();
    this.want = true;
    this.once = once;
    this.open();
  }

  /** Dừng nghe; chữ đang nghe dở được chốt ngay. */
  stop() {
    this.want = false;
    this.detach();
    this.on.state({ listening: false, hearing: false });
  }

  /** Bỏ hết, không chốt gì. */
  cancel() {
    this.text = '';
    this.unclear = [];
    this.stop();
  }

  /** Chốt chữ đang có (dùng trước khi chuyển sang phần khác hoặc bấm OK). */
  flush() {
    if (this.text) this.on.commit(this.text, this.unclear);
    this.text = '';
    this.unclear = [];
    this.on.live('');
  }

  /** Tháo phiên đang chạy: chốt chữ, gỡ sự kiện để phiên cũ tắt muộn không ảnh hưởng gì nữa. */
  private detach() {
    this.flush();
    const r = this.rec;
    this.rec = null;
    if (!r) return;
    r.onstart = r.onspeechstart = r.onresult = r.onerror = r.onend = null;
    try { r.abort(); } catch { /* đã tắt */ }
  }

  private open() {
    const r = new this.Ctor();
    r.lang = 'vi-VN';
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = this.pick ? 5 : 1;
    const hints = this.hints?.();
    if (hints?.length) r.contextualStrings = hints.slice(0, 100);
    const mine = () => this.rec === r;
    r.onstart = () => { if (mine()) this.on.state({ listening: true, hearing: false }); };
    r.onspeechstart = () => { if (mine()) this.on.state({ listening: true, hearing: true }); };
    r.onresult = (e) => {
      if (!mine()) return;
      const s = sessionText(e.results, this.pick);
      this.text = s.text;
      this.unclear = s.unclear;
      this.on.live(s.text);
      if (this.once && s.finals) this.stop();
    };
    r.onerror = (e) => {
      if (!mine() || e.error === 'no-speech' || e.error === 'aborted') return; // im lặng / ồn: tự nghe lại
      this.want = false;
      this.on.error(ERRORS[e.error] ?? `Không nhận được giọng nói (${e.error}). Thử lại nhé.`, e.error);
    };
    r.onend = () => {
      if (!mine()) return;
      this.rec = null;
      this.flush();
      if (this.want) { this.open(); return; } // trình duyệt tự ngắt: nghe tiếp ngay
      this.on.state({ listening: false, hearing: false });
    };
    this.rec = r;
    this.on.state({ listening: true, hearing: false });
    try {
      r.start();
    } catch (e) {
      this.rec = null;
      this.want = false;
      this.on.state({ listening: false, hearing: false });
      this.on.error('Không bật được micro: ' + (e as Error).message);
    }
  }
}
