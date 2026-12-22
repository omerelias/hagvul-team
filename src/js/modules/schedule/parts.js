// Small pieces of screen that several schedule files share.
import * as ui from '../../ui/index.js';
import { PALETTE } from './data.js';
import { crosses, rangeLabel, weekLabel } from './time.js';

const { h, avatar } = ui;

export function hrsEl(st) {
  return h('span', { class: 'num sch-hrs' }, `${st.start}–${st.end}`, crosses(st) ? h('sup', { title: 'למחרת' }, '+1') : null);
}
export const withC = (el, color) => { el.style.setProperty('--c', color || PALETTE[0]); return el; };
export const smAvatar = (name, color) => { const a = avatar(name, color); a.classList.add('sm'); return a; };

// a sheet closes itself on a route change (the phone's back button), so navigate first and open it once the new screen is up
export function navThen(ctx, path, fn) {
  if (location.hash === '#/' + path) { fn(); return; }
  window.addEventListener('hashchange', () => setTimeout(fn, 0), { once: true });
  ctx.nav(path);
}
export const appLink = path => location.origin + location.pathname + '#/' + path;

export function weekNav(ws, label, onPrev, onNext, onToday, extra) {
  const cur = ui.weekStart();
  return h('div', { class: 'sch-wk' },
    h('button', { class: 'sch-arrow', 'aria-label': 'שבוע קודם', onClick: onPrev }, '›'),
    h('div', { class: 'sch-wk-mid' },
      h('div', { class: 'sch-wk-range' }, label || rangeLabel(ws)),
      h('div', { class: 'sch-wk-sub' }, weekLabel(ws) ? h('span', null, weekLabel(ws)) : null, extra || null,
        ws !== cur && onToday ? h('button', { class: 'chip sch-today-chip', onClick: onToday }, 'השבוע') : null)),
    h('button', { class: 'sch-arrow', 'aria-label': 'שבוע הבא', onClick: onNext }, '‹'));
}
