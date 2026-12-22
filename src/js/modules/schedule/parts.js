// Small pieces of screen that several schedule files share.
import * as ui from '../../ui/index.js';
import { PALETTE } from './data.js';
import { crosses, firstName, rangeLabel, shiftEmoji, weekLabel } from './time.js';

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

// ---------- people in words ----------
// {id: name}: first names; two people with the same one also get a letter of the family name, or all of it
export function shortNames(D) {
  const out = {}, same = {}, inWeek = new Set(D.week.map(a => a.empId));
  const list = D.all.filter(e => D.activeIds.has(e.id) || inWeek.has(e.id));
  const letter = e => { const w = String(e.name || '').trim().split(/\s+/); return w.length > 1 ? `${w[0]} ${w[w.length - 1][0]}׳` : w[0] || '?'; };
  const group = f => { const m = {}; for (const e of list) (m[f(e)] ||= []).push(e); return m; };
  const byLetter = group(letter);
  Object.assign(same, group(e => firstName(e.name)));
  for (const e of list) out[e.id] = same[firstName(e.name)].length < 2 ? firstName(e.name) : byLetter[letter(e)].length < 2 ? letter(e) : e.name;
  return out;
}
// "יוסי, נועה ומאיה"
export const andList = l => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} ו${/^[א-ת]/.test(l[l.length - 1]) ? '' : '-'}${l[l.length - 1]}`);
// "לאבי, לנועה ולטל", or with more than `max` of them "לאבי, לנועה ועוד 3". rows = [{e}], D = buildData()
export function toNames(D, rows, max = 4) {
  const n = shortNames(D), l = rows.map(r => 'ל' + (n[r.e.id] || r.e.name));
  return l.length > max ? `${l.slice(0, max - 1).join(', ')} ועוד ${l.length - max + 1}` : andList(l);
}
// the sign of a kind of shift, as a line icon (its emoji is for WhatsApp messages)
export const shiftIcon = st => ui.glyph(shiftEmoji(st), 'sh-ic');
