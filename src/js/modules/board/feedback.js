// What the person sees after a tap: one toast at a time. And text boxes that grow.
import * as ui from '../../ui/index.js';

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

export function grow(ta) { ta.style.height = 'auto'; const want = ta.scrollHeight + 2; ta.style.height = Math.min(want, 280) + 'px'; ta.style.overflowY = want > 280 ? 'auto' : 'hidden'; }
