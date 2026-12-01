'use client';
// Ô nhập địa chỉ có gợi ý: địa chỉ đơn cũ (theo SĐT khách / chữ đang gõ) + địa điểm Đà Nẵng trên bản đồ.
// Chọn gợi ý có toạ độ thì báo server nhớ lại, lúc tính đường giao khỏi phải tìm.
import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from './icons';
import { api } from './ui';

interface Suggestion { text: string; sub: string; source: 'history' | 'map'; lat?: number; lng?: number }

/** onDone: người dùng đã chốt địa chỉ (chọn gợi ý — kèm toạ độ nếu có — hoặc rời khỏi ô). */
export function AddressInput({ id, value, onChange, onDone, phone = '', placeholder, multiline, maxLength = 300, required, autoFocus }: {
  id: string; value: string; onChange: (v: string) => void; onDone?: (address: string, at?: { lat: number; lng: number }) => void; phone?: string;
  placeholder?: string; multiline?: boolean; maxLength?: number; required?: boolean; autoFocus?: boolean;
}) {
  const [items, setItems] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState<string | null>(null); // null = chưa gõ gì (giá trị có sẵn thì không tự gợi ý)
  const listId = useId();
  const abort = useRef<AbortController | null>(null);
  const cache = useRef(new Map<string, Suggestion[]>());

  useEffect(() => {
    if (query === null) return;
    const q = query.trim();
    const key = `${q}|${phone}`;
    if (!q && phone.replace(/\D/g, '').length < 6) { setItems([]); return; }
    if (cache.current.has(key)) { setItems(cache.current.get(key)!); setActive(-1); return; }
    const t = setTimeout(async () => {
      abort.current?.abort();
      const ctl = new AbortController();
      abort.current = ctl;
      setLoading(true);
      try {
        const r = await api<{ suggestions: Suggestion[] }>(
          `/api/delivery/suggest?q=${encodeURIComponent(q)}&phone=${encodeURIComponent(phone)}`, { signal: ctl.signal });
        cache.current.set(key, r.suggestions);
        setItems(r.suggestions);
        setActive(-1);
      } catch { /* gõ tiếp thì request cũ bị huỷ, hoặc mạng lỗi: cứ để người dùng tự gõ */ }
      finally { if (abort.current === ctl) setLoading(false); }
    }, q.length < 3 ? 150 : 350);
    return () => clearTimeout(t);
  }, [query, phone]);

  function pick(s: Suggestion) {
    onChange(s.text);
    setOpen(false);
    setQuery(null);
    const at = s.lat != null && s.lng != null ? { lat: s.lat, lng: s.lng } : undefined;
    if (onDone) onDone(s.text, at); // nơi nhận tự lo ghi nhớ toạ độ (vd. API báo phí ship)
    else if (at) api('/api/delivery/geocode', { method: 'POST', json: { address: s.text, ...at } }).catch(() => {});
  }

  const show = open && items.length > 0;
  const props = {
    id, value, placeholder, maxLength, required, autoFocus, autoComplete: 'off', spellCheck: false,
    role: 'combobox', 'aria-expanded': show, 'aria-controls': listId, 'aria-autocomplete': 'list' as const,
    'aria-activedescendant': show && active >= 0 ? `${listId}-${active}` : undefined,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { onChange(e.target.value); setQuery(e.target.value); setOpen(true); },
    onFocus: () => { setOpen(true); if (!value.trim() && query === null) setQuery(''); },
    onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => { setOpen(false); onDone?.(e.target.value); },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (!show) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % items.length); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a <= 0 ? items.length - 1 : a - 1)); }
      else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); pick(items[active]); }
      else if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
    },
  };

  return (
    <div className="addr-box">
      {multiline ? <textarea {...props} /> : <input {...props} />}
      {loading && open && <span className="addr-spin" aria-hidden="true" />}
      {show && (
        <ul className="addr-list" id={listId} role="listbox" aria-label="Gợi ý địa chỉ">
          {items.map((s, i) => (
            <li key={s.source + s.text} id={`${listId}-${i}`} role="option" aria-selected={i === active}
              className={i === active ? 'on' : undefined}
              onMouseDown={(e) => e.preventDefault()} onClick={() => pick(s)} onMouseEnter={() => setActive(i)}>
              <Icon name={s.source === 'history' ? 'receipt' : 'pin'} size={16} />
              <span><b>{s.text}</b><small>{s.sub}</small></span>
            </li>
          ))}
          <li className="addr-credit" aria-hidden="true">Gợi ý bản đồ: © OpenStreetMap</li>
        </ul>
      )}
    </div>
  );
}
