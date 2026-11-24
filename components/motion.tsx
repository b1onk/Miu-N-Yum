'use client';

import { useEffect } from 'react';

// Nhóm nút có một mục đang chọn; vạch chọn trượt giữa các mục (CSS: .has-ind::before trong globals.css).
const GROUPS = '.toggle,.tabs,.theme-seg,.chips,.side-nav,.bottom-nav,.pills';
const ACTIVE = ':scope > .on, :scope > [aria-pressed="true"], :scope > .btn.primary, :scope > a.active';

function place(el: HTMLElement) {
  const a = el.querySelector<HTMLElement>(ACTIVE);
  if (!a || !a.offsetWidth) {
    el.style.setProperty('--ind-o', '0');
    return;
  }
  el.style.setProperty('--ind-x', `${a.offsetLeft}px`);
  el.style.setProperty('--ind-y', `${a.offsetTop}px`);
  el.style.setProperty('--ind-w', `${a.offsetWidth}px`);
  el.style.setProperty('--ind-h', `${a.offsetHeight}px`);
  el.style.setProperty('--ind-o', '1');
  if (!el.classList.contains('has-ind')) {
    // Lần đầu: đặt đúng chỗ ngay, chỉ bật hiệu ứng trượt từ khung hình sau.
    el.classList.add('has-ind');
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('ind-anim')));
  }
}

/** Gắn một lần ở layout gốc: theo dõi DOM và đặt lại vạch chọn khi mục chọn đổi hoặc kích thước đổi. */
export function Motion() {
  useEffect(() => {
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => document.querySelectorAll<HTMLElement>(GROUPS).forEach(place));
    };
    update();
    const mo = new MutationObserver(update);
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'aria-pressed'] });
    window.addEventListener('resize', update);
    document.fonts?.ready.then(update);
    return () => {
      cancelAnimationFrame(frame);
      mo.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);
  return null;
}
