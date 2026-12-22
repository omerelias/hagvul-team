// What the person feels after a tap: toasts, a little bounce, a burst of stars. And text boxes that grow.
import * as ui from '../../ui/index.js';

const { h } = ui;

// one toast at a time: a new one replaces the last, so an old "ביטול" never sits next to a new button
let lastToast = null;
export function clearToasts() {
  if (lastToast && lastToast.isConnected) lastToast.remove();
  // also an older "added to the list" toast from the order module: the newest action is the one that counts
  document.querySelectorAll('.toasts .toast').forEach(t => { if (t.querySelector('.toast-act')) t.remove(); });
}
export function toast(msg, opts) {
  clearToasts();
  ui.toast(msg, opts);
  const w = document.querySelector('.toasts');
  lastToast = w ? w.lastElementChild : null;
}

export function pop(el) { el.classList.remove('bd-pop'); void el.offsetWidth; el.classList.add('bd-pop'); }
export function burst(x, y, n = 18) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const wrap = h('div', { class: 'm-board bd-burst', 'aria-hidden': 'true', style: { left: x + 'px', top: y + 'px' } });
  const em = ['🌟', '✨', '🥐', '⭐', '🥖', '💛'];
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * 2 * i) / n + Math.random() * .5, d = 60 + Math.random() * 90;
    const sp = h('span', { style: { animationDelay: (Math.random() * 80) + 'ms' } }, em[i % em.length]);
    sp.style.setProperty('--dx', Math.cos(a) * d + 'px');
    sp.style.setProperty('--dy', (Math.sin(a) * d - 40) + 'px');
    sp.style.setProperty('--r', (Math.random() * 360 - 180) + 'deg');
    wrap.appendChild(sp);
  }
  document.body.appendChild(wrap);
  setTimeout(() => wrap.remove(), 1300);
}
export function grow(ta) { ta.style.height = 'auto'; const want = ta.scrollHeight + 2; ta.style.height = Math.min(want, 280) + 'px'; ta.style.overflowY = want > 280 ? 'auto' : 'hidden'; }
