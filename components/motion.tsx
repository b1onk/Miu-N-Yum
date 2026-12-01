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

/** Gắn một lần ở layout gốc: đặt lại vạch chọn khi mục chọn đổi hoặc kích thước đổi.
 *  Chỉ xử lý đúng nhóm nút bị ảnh hưởng — trước đây mỗi thay đổi DOM (gõ phím, danh sách cập nhật) đều quét
 *  và đo lại mọi nhóm trên trang, gây giật trên điện thoại. */
export function Motion() {
  useEffect(() => {
    let frame = 0;
    const dirty = new Set<HTMLElement>();
    const watched = new WeakSet<HTMLElement>();
    const ro = new ResizeObserver((entries) => { entries.forEach((e) => dirty.add(e.target as HTMLElement)); flush(); });
    const watch = (g: HTMLElement) => {
      dirty.add(g);
      if (!watched.has(g)) { watched.add(g); ro.observe(g); }
    };
    function flush() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        dirty.forEach((g) => { if (g.isConnected) place(g); });
        dirty.clear();
      });
    }
    const scan = (n: Node) => {
      if (!(n instanceof Element)) return;
      if (n.matches(GROUPS)) watch(n as HTMLElement);
      if (n.firstElementChild) n.querySelectorAll<HTMLElement>(GROUPS).forEach(watch);
    };

    scan(document.body);
    flush();
    const mo = new MutationObserver((records) => {
      for (const r of records) {
        const t = r.target instanceof Element ? r.target : r.target.parentElement;
        const g = t?.closest<HTMLElement>(GROUPS);
        if (g) watch(g);
        if (r.type === 'childList') r.addedNodes.forEach(scan);
      }
      if (dirty.size) flush();
    });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'aria-pressed'] });
    document.fonts?.ready.then(() => { scan(document.body); flush(); });
    return () => {
      cancelAnimationFrame(frame);
      mo.disconnect();
      ro.disconnect();
    };
  }, []);
  return null;
}
