'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

/* Sticker mèo vẽ bằng SVG theo 4 bé trong logo quán. Chuyển động nằm ở app/miu.css (.cat-*). */

/** cam: mèo cam · den: đen trắng · ca: tam thể đội mũ cá · moi: đồi mồi cau có */
export type Coat = 'cam' | 'den' | 'ca' | 'moi';
/** peek: ló đầu + 2 tay bám mép · hide: che mắt · head: chỉ đầu */
export type Pose = 'sit' | 'wave' | 'eat' | 'sleep' | 'hide' | 'peek' | 'head';
export type Mood = 'happy' | 'sad' | 'love';

const INK = '#4a352c';
const BASE: Record<Coat, { fur: string; dark: string; paw: string }> = {
  cam: { fur: '#f7b56f', dark: '#e0903f', paw: '#fff4e4' },
  den: { fur: '#564d57', dark: '#3d363f', paw: '#fffaf3' },
  ca: { fur: '#fff6e8', dark: '#ee9f53', paw: '#fffaf3' },
  moi: { fur: '#7a5d4e', dark: '#4c3b34', paw: '#d79a5c' },
};
const VIEW: Record<Pose, string> = {
  sit: '4 2 112 118', wave: '4 2 112 118', eat: '4 2 112 118', hide: '4 2 112 118',
  sleep: '2 24 116 92', peek: '18 2 84 86', head: '18 2 84 84',
};

const EAR_L = 'M29 46 Q24 22 30 11 Q45 15 55 27Z';
const EAR_R = 'M91 46 Q96 22 90 11 Q75 15 65 27Z';

export function Cat({ coat = 'cam', pose = 'sit', mood = 'happy', size = 96, className = '', sticker = true }: {
  coat?: Coat; pose?: Pose; mood?: Mood; size?: number; className?: string; sticker?: boolean;
}) {
  const id = useId().replace(/[^\w-]/g, '');
  const c = BASE[coat];
  const [, , vw, vh] = VIEW[pose].split(' ').map(Number);
  const asleep = pose === 'sleep';
  const body = pose === 'sit' || pose === 'wave' || pose === 'eat' || pose === 'hide';

  // Vẽ 2 lớp: viền trắng kiểu sticker ở dưới, mèo ở trên
  const shell = (under: boolean) => {
    const s = under
      ? { fill: '#fff', stroke: '#fff', strokeWidth: 9, strokeLinejoin: 'round' as const }
      : { fill: c.fur, stroke: INK, strokeWidth: 2.2, strokeLinejoin: 'round' as const };
    const tail = (d: string) => under
      ? <path d={d} fill="none" stroke="#fff" strokeWidth={20} strokeLinecap="round" />
      : <><path d={d} fill="none" stroke={INK} strokeWidth={13} strokeLinecap="round" /><path d={d} fill="none" stroke={c.dark} strokeWidth={8.8} strokeLinecap="round" /></>;
    return (
      <>
        {body && <g transform={pose === 'wave' ? 'matrix(-1 0 0 1 120 0)' : undefined}><g className="cat-tail">{tail('M80 106 Q104 106 102 84')}</g></g>}
        {body && (
          <g className="cat-body">
            <ellipse cx="60" cy="94" rx="26" ry="21" {...s} />
            {!under && <ellipse cx="60" cy="97" rx="14" ry="13" fill={c.paw} opacity=".9" />}
          </g>
        )}
        {asleep && (
          <g className="cat-body">
            <path d="M22 104 Q18 62 68 60 Q110 60 110 96 Q110 106 98 106 L34 106 Q24 106 22 104Z" {...s} />
            {!under && <path d="M76 61 q4 9 1 16 M88 64 q4 8 1 15" stroke={c.dark} strokeWidth="4" fill="none" strokeLinecap="round" />}
            {tail('M104 100 Q84 110 60 102')}
          </g>
        )}
        <g transform={asleep ? 'translate(-8 40) scale(.78)' : undefined}>
          <g className="cat-head">
            <path className="cat-ear l" d={EAR_L} {...s} fill={under ? '#fff' : coat === 'ca' ? '#ee9f53' : c.fur} />
            <path className="cat-ear r" d={EAR_R} {...s} fill={under ? '#fff' : coat === 'ca' ? '#564d57' : c.fur} />
            {!under && <><path d="M33 36 Q30 24 33 18 Q41 21 46 27Z" fill="#f4a9a0" /><path d="M87 36 Q90 24 87 18 Q79 21 74 27Z" fill="#f4a9a0" /></>}
            <ellipse cx="60" cy="53" rx="36" ry="30" {...s} />
            {coat === 'ca' && (
              <path d="M23 56 Q19 11 60 9 Q101 11 97 56 Q88 34 60 33 Q32 34 23 56Z" {...s} fill={under ? '#fff' : '#8fb8e0'} />
            )}
            {!under && <Face coat={coat} pose={pose} mood={mood} clip={id} />}
          </g>
        </g>
        {body && pose !== 'eat' && pose !== 'hide' && <Paw x={49} y={112} under={under} fill={c.paw} />}
        {(pose === 'sit') && <Paw x={71} y={112} under={under} fill={c.paw} />}
        {pose === 'wave' && (
          <g className="cat-wave">
            <path d="M79 97 Q97 94 101 76" fill="none" stroke={under ? '#fff' : INK} strokeWidth={under ? 22 : 15} strokeLinecap="round" />
            {!under && <><path d="M79 97 Q97 94 101 76" fill="none" stroke={c.fur} strokeWidth="10.6" strokeLinecap="round" /><circle cx="101" cy="75" r="4.4" fill={c.paw} /></>}
          </g>
        )}
        {pose === 'hide' && (
          <g className="cat-hide" strokeLinecap="round" fill="none">
            {['M38 98 Q30 76 46 55', 'M82 98 Q90 76 74 55'].map((d) => (
              <g key={d}>
                <path d={d} stroke={under ? '#fff' : INK} strokeWidth={under ? 28 : 20} />
                {!under && <path d={d} stroke={c.fur} strokeWidth="15.6" />}
              </g>
            ))}
            {/* ngón chân để nhìn ra bàn tay che mắt */}
            {!under && <path d="M43 47 v6 M49 47 v6 M71 47 v6 M77 47 v6" stroke={coat === 'den' || coat === 'moi' ? '#fff3e2' : INK} strokeWidth="2" />}
          </g>
        )}
        {pose === 'peek' && <><Paw x={38} y={80} under={under} fill={c.paw} r={8} /><Paw x={82} y={80} under={under} fill={c.paw} r={8} /></>}
        {pose === 'eat' && (
          <>
            <path d="M34 90 H86 L81 111 Q60 119 39 111Z" {...s} fill={under ? '#fff' : '#fffaf0'} />
            {!under && (
              <>
                <ellipse cx="60" cy="90" rx="26" ry="5" fill="#f3b27a" stroke={INK} strokeWidth="2.2" />
                <path d="M49 103 q8 -7 16 0 l5 -4 v8 l-5 -4 q-8 7 -16 0Z" fill="#8fb08a" />
              </>
            )}
            <Paw x={35} y={96} under={under} fill={c.paw} /><Paw x={85} y={96} under={under} fill={c.paw} />
          </>
        )}
      </>
    );
  };

  return (
    <svg className={`cat cat-${pose} ${className}`} viewBox={VIEW[pose]} width={size} height={Math.round((size * vh) / vw)} aria-hidden="true" focusable="false">
      <defs><clipPath id={id}><ellipse cx="60" cy="53" rx="35" ry="29" /></clipPath></defs>
      {sticker && <g className="cat-under">{shell(true)}</g>}
      <g>{shell(false)}</g>
      {asleep && <g className="cat-zzz" fill="none" stroke="#8d7867" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M74 48h9l-9 10h9" /><path d="M90 34h7l-7 8h7" /></g>}
      {mood === 'love' && <path className="cat-heart" d="M94 20c-3-6-11-3-9 3 1 4 6 6 9 9 3-3 8-5 9-9 2-6-6-9-9-3z" fill="#e97b7b" />}
    </svg>
  );
}

function Paw({ x, y, under, fill, r = 8 }: { x: number; y: number; under: boolean; fill: string; r?: number }) {
  return <ellipse cx={x} cy={y} rx={r} ry={r * 0.8} fill={under ? '#fff' : fill} stroke={under ? '#fff' : INK} strokeWidth={under ? 9 : 2.2} />;
}

function Face({ coat, pose, mood, clip }: { coat: Coat; pose: Pose; mood: Mood; clip: string }) {
  const closed = pose === 'sleep' || mood === 'love';
  const eye = INK;
  return (
    <>
      <g clipPath={`url(#${clip})`}>
        {coat === 'cam' && <path d="M60 22v13M49 24l3 10M71 24l-3 10M24 52h9M25 60h8M96 52h-9M95 60h-8" stroke="#e0903f" strokeWidth="4" strokeLinecap="round" />}
        {coat === 'cam' && <ellipse cx="60" cy="69" rx="17" ry="13" fill="#fff4e4" />}
        {coat === 'den' && <path d="M60 24 Q55 46 42 62 Q42 84 60 84 Q78 84 78 62 Q65 46 60 24Z" fill="#fffaf3" />}
        {coat === 'ca' && <><circle cx="27" cy="50" r="15" fill="#ee9f53" /><circle cx="94" cy="48" r="14" fill="#564d57" /></>}
        {coat === 'moi' && <><ellipse cx="36" cy="38" rx="15" ry="14" fill="#c98a4e" /><ellipse cx="86" cy="62" rx="12" ry="13" fill="#4c3b34" /><ellipse cx="63" cy="71" rx="15" ry="12" fill="#d79a5c" /></>}
      </g>
      {coat === 'ca' && (
        <g>
          <path d="M23 56 Q19 11 60 9 Q101 11 97 56 Q88 34 60 33 Q32 34 23 56Z" fill="#8fb8e0" stroke={INK} strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M52 10 Q60 -1 70 11Z" fill="#6d9bca" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
          <circle cx="44" cy="23" r="5" fill="#fff" stroke={INK} strokeWidth="1.8" /><circle cx="45" cy="24" r="2" fill={INK} />
          <circle cx="76" cy="23" r="5" fill="#fff" stroke={INK} strokeWidth="1.8" /><circle cx="75" cy="24" r="2" fill={INK} />
          <path d="M55 24 q5 4 10 0" fill="none" stroke={INK} strokeWidth="1.8" strokeLinecap="round" />
        </g>
      )}
      <ellipse cx="34" cy="64" rx="6" ry="3.6" fill="#f29a92" opacity=".6" />
      <ellipse cx="86" cy="64" rx="6" ry="3.6" fill="#f29a92" opacity=".6" />
      {closed ? (
        <path d="M39 55 q6 -6 12 0 M69 55 q6 -6 12 0" fill="none" stroke={coat === 'den' || coat === 'moi' ? '#fff3e2' : eye} strokeWidth="2.6" strokeLinecap="round" />
      ) : (
        <g className="cat-eyes">
          {[45, 75].map((x) => (
            <g key={x}>
              <ellipse cx={x} cy="54" rx="6.6" ry="7.4" fill={coat === 'den' || coat === 'moi' ? '#f0cf8a' : eye} />
              <ellipse cx={x} cy="54" rx="4.6" ry="6" fill={eye} />
              <circle cx={x + 2} cy="51.4" r="2.1" fill="#fff" />
            </g>
          ))}
        </g>
      )}
      {(coat === 'moi' || mood === 'sad') && !closed && (
        <path d={mood === 'sad' ? 'M37 45 l9 -4 M83 45 l-9 -4' : 'M37 43 l12 4 M83 43 l-12 4'} stroke={INK} strokeWidth="3" strokeLinecap="round" />
      )}
      <path d="M57 62.5 h6 l-3 3.4z" fill="#e58379" stroke="#e58379" strokeWidth="1.4" strokeLinejoin="round" />
      <path d={mood === 'sad' ? 'M54 73 q6 -5 12 0' : 'M60 66 q-1 5 -7 4 M60 66 q1 5 7 4'} fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round" />
      <path d="M27 69 l-9 2 M28 74 l-8 5 M93 69 l9 2 M92 74 l8 5" stroke={INK} strokeWidth="1.3" strokeLinecap="round" opacity=".55" />
    </>
  );
}

/* ---------- Mèo bấm được ---------- */
const MEOWS = ['Meo~', 'Boss nghe đây!', 'Pate đâu rồi sen?', 'Gãi cằm thêm đi', 'Grừ… grừ…', 'Hôm nay bán đắt nha!', 'Cá! Cá! Cá!'];

/** Mèo nhảy lên và kêu khi bấm. */
export function PetCat({ coat, pose, size, className = '' }: { coat: Coat; pose?: Pose; size?: number; className?: string }) {
  const [say, setSay] = useState('');
  const [hop, setHop] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const pet = (e: React.MouseEvent<HTMLButtonElement>) => {
    setSay(MEOWS[Math.floor(Math.random() * MEOWS.length)]);
    setHop((n) => n + 1);
    const r = e.currentTarget.getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + r.height / 3, 6);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSay(''), 1600);
  };
  return (
    <button type="button" className={'pet ' + className} onClick={pet} aria-label="Vuốt ve mèo">
      {say && <span className="pet-say" role="status">{say}</span>}
      <span key={hop} className={'pet-in' + (hop ? ' hop' : '')}><Cat coat={coat} pose={pose} size={size} mood={say && pose !== 'sleep' ? 'love' : 'happy'} /></span>
    </button>
  );
}

/* ---------- Bắn dấu chân, tim, cá ---------- */
const PAW = '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="currentColor"><ellipse cx="12" cy="16" rx="5.5" ry="4.6"/><ellipse cx="4.8" cy="11" rx="2.2" ry="2.9"/><ellipse cx="9.4" cy="6.4" rx="2.2" ry="3"/><ellipse cx="14.6" cy="6.4" rx="2.2" ry="3"/><ellipse cx="19.2" cy="11" rx="2.2" ry="2.9"/></svg>';
const HEART = '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="currentColor"><path d="M12 21C5 15 2 12 2 8a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 4-3 7-10 13z"/></svg>';
const FISH = '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="currentColor"><path d="M2 12q7-9 14-1l6-4v10l-6-4q-7 8-14-1z"/></svg>';
const BITS: [string, string][] = [[PAW, '#e0903f'], [HEART, '#e97b7b'], [FISH, '#6d9bca'], [PAW, '#6f9a63']];

/** true khi người dùng tắt hiệu ứng (Cài đặt) hoặc hệ điều hành yêu cầu giảm chuyển động. */
export function motionOff() {
  return document.documentElement.dataset.fx === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function burst(x: number, y: number, n = 18) {
  if (motionOff()) return;
  const box = document.createElement('div');
  box.className = 'burst';
  box.setAttribute('aria-hidden', 'true');
  box.style.left = x + 'px';
  box.style.top = y + 'px';
  document.body.appendChild(box);
  for (let i = 0; i < n; i++) {
    const [svg, color] = BITS[i % BITS.length];
    const el = document.createElement('i');
    el.innerHTML = svg;
    el.style.color = color;
    box.appendChild(el);
    const a = (Math.PI * 2 * i) / n + Math.random() * 0.5;
    const d = 50 + Math.random() * (n > 10 ? 130 : 50);
    const dx = Math.cos(a) * d;
    const dy = Math.sin(a) * d - 40;
    const rot = Math.random() * 240 - 120;
    el.animate([
      { transform: 'translate(0,0) scale(.2)', opacity: 1 },
      { transform: `translate(${dx}px,${dy}px) rotate(${rot}deg) scale(1)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${dx * 1.1}px,${dy + 70}px) rotate(${rot * 1.4}deg) scale(.7)`, opacity: 0 },
    ], { duration: 900 + Math.random() * 350, easing: 'cubic-bezier(.2,.8,.4,1)', fill: 'forwards' });
  }
  setTimeout(() => box.remove(), 1400);
}

/** Tiền/số chạy lên khi đổi giá trị. */
export function CountUp({ value, format = String }: { value: number; format?: (n: number) => ReactNode }) {
  const [shown, setShown] = useState(value);
  const cur = useRef(0);
  useEffect(() => {
    const from = cur.current;
    if (from === value || motionOff()) { cur.current = value; setShown(value); return; }
    const start = performance.now();
    let frame = 0;
    const tick = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - start) / 600));
      cur.current = p === 1 ? value : Math.round(from + (value - from) * (1 - Math.pow(1 - p, 3)));
      setShown(cur.current);
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    setShown(from);
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{format(shown)}</>;
}
