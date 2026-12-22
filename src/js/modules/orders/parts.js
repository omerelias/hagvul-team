// Small pieces several screens of this module draw: amounts, signs of products and suppliers, one toast at a time.
import * as ui from '../../ui/index.js';
import { guessEmoji, unitFor } from './text.js';
import { isOrderDay, daysUntilOrder, dayWord, minsToCutoff, nextOrderLabel, fmtDur } from './days.js';
const { h, fmtQty } = ui;

let lastToast = null;
export const qtyEl = (q, unit) => [h('span', { class: 'num' }, fmtQty(q)), unit ? ' ' + unitFor(q, unit) : ''];
export const plusQ = (q, unit) => h('b', { class: 'qa-q' }, h('span', { class: 'num' }, '+' + fmtQty(q)), unit ? ' ' + unitFor(q, unit) : '');

// a product keeps the emoji it was given; without one it gets a plain box
export function prodSign(emoji, name) {
  const e = emoji || guessEmoji(name);
  return h('span', { class: 'mo-pic', 'aria-hidden': 'true' }, e && e !== '📦' ? e : ui.icon('package'));
}
export const supSign = sup => h('span', { class: 'mo-sign' }, ui.glyph((sup && sup.emoji) || 'truck'));
export const chevron = () => ui.icon('left', 'mo-chev');

export function toastOnce(msg, opts) {
  if (lastToast && lastToast.isConnected) lastToast.remove();
  ui.toast(msg, opts);
  const w = document.querySelector('.toasts');
  lastToast = w ? w.lastElementChild : null;
}

export function waIcon() {
  const s = h('span', { class: 'wa-ic', 'aria-hidden': 'true' });
  s.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z"/></svg>';
  return s;
}

// when this supplier takes orders, in one line: today / closed for today / the next order day
export function supWhen(sup) {
  if (!sup) return null;
  const line = (...x) => h('div', { class: 'mo-when' }, x);
  if (isOrderDay(sup)) {
    const m = minsToCutoff(sup);
    if (m == null) return line(h('b', 'מזמינים היום'));
    if (m > 0) return line(h('b', `מזמינים היום עד ${sup.cutoff}`), timeLeft(m));
    const nx = daysUntilOrder(sup, 1);
    return line(`היום נסגר ב-${sup.cutoff}${nx != null ? ` · הבא: ${dayWord(nx)}` : ''}`);
  }
  const n = nextOrderLabel(sup);
  if (n) return line(`יום הזמנה: ${n}${sup.cutoff ? ' עד ' + sup.cutoff : ''}`);
  return sup.cutoff ? line(`עד ${sup.cutoff}`) : null;
}
// how long is left, once it is worth hurrying
export const timeLeft = min => min <= 180 && [' · ', h('span', { class: min <= 60 ? 'mo-bad' : 'mo-warn' }, `עוד ${fmtDur(min)}`)];
