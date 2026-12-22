// Small pieces several screens of this module draw: amounts, avatars, supplier pills, one toast at a time.
import * as ui from '../../ui/index.js';
import { unitFor } from './text.js';
import { isOrderDay, daysUntilOrder, dayWord, minsToCutoff, nextOrderLabel, fmtDur } from './days.js';
const { h, fmtQty } = ui;

let lastToast = null;
export const qtyEl = (q, unit) => [h('span', { class: 'num' }, fmtQty(q)), unit ? ' ' + unitFor(q, unit) : ''];
export const plusQ = (q, unit) => h('b', { class: 'qa-q' }, h('span', { class: 'num' }, '+' + fmtQty(q)), unit ? ' ' + unitFor(q, unit) : '');

export function personAvatar(ctx, name, id, cls = 'sm') {
  const e = id ? ctx.store.get('employees', id) : null;
  const a = ui.avatar(name || (e && e.name) || '?', (e && e.color) || ui.colorFor(name || ''));
  a.classList.add(cls);
  a.title = name || '';
  return a;
}
export function emojiDot(e, cls = '') { return h('span', { class: 'mo-emo ' + cls, 'aria-hidden': 'true' }, e || '🚚'); }

export function toastOnce(msg, opts) {
  if (lastToast && lastToast.isConnected) lastToast.remove();
  ui.toast(msg, opts);
  const w = document.querySelector('.toasts');
  lastToast = w ? w.lastElementChild : null;
}

export function waIcon() {
  const s = h('span', { class: 'wa-ic', 'aria-hidden': 'true' });
  s.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z"/></svg>';
  return s;
}

// pills for a supplier: today / cutoff countdown / next order day
export function supPills(sup) {
  const out = [];
  if (!sup) return out;
  if (isOrderDay(sup)) {
    const m = minsToCutoff(sup);
    if (m == null || m > 0) out.push(ui.pill('📅 יום הזמנה היום', 'gold'));
    if (m != null) {
      if (m > 0) out.push(ui.pill(`⏰ עד ${sup.cutoff} · עוד ${fmtDur(m)}`, m <= 60 ? 'bad' : m <= 180 ? 'warn' : 'info'));
      else {
        // today's window is over: what matters now is the next order day
        const nx = daysUntilOrder(sup, 1);
        out.push(ui.pill(`📅 היום נסגר ב-${sup.cutoff}${nx != null ? ` · הבא: ${dayWord(nx)}` : ''}`, ''));
      }
    }
  } else {
    const n = nextOrderLabel(sup);
    if (n) out.push(ui.pill(`📅 יום הזמנה: ${n}${sup.cutoff ? ' עד ' + sup.cutoff : ''}`, ''));
    else if (sup.cutoff) out.push(ui.pill(`⏰ עד ${sup.cutoff}`, ''));
  }
  return out;
}
