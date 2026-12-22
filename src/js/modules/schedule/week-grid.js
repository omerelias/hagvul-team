// The whole week on one screen: a row for every day, the kinds of shifts across.
import * as ui from '../../ui/index.js';
import { S, needOf } from './data.js';
import { hrsEl, withC } from './parts.js';
import { openPicker, openShiftSheet } from './shift-sheets.js';
import { at, dm, firstName, hoursIn, interval, shiftEmoji, upcoming } from './time.js';

const { h } = ui;

// how many people a shift still needs; only for shifts that have not begun
export const holes = (D, d, st) => (upcoming(d, st) ? Math.max(0, needOf(st, d) - (D.cell[d + '|' + st.id] || []).length) : 0);
export const missText = n => (n === 1 ? 'חסר 1' : `חסרים ${n}`);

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
// someone who was just added (by hand or by the scheduler) pops in, one after the other
export function popIn(el, a) {
  const t = S.recent.get(a.id);
  if (!t) return el;
  if (Date.now() - t >= 2500) { S.recent.delete(a.id); return el; }
  el.classList.add('pop');
  el.style.animationDelay = Math.max(0, t - Date.now()) + 'ms';
  return el;
}

export function gridView(ctx, D, paint) {
  const names = shortNames(D), n = D.types.length, today = ui.todayISO();
  const usual = Object.fromEntries(D.types.map(st => [st.id, hoursIn(st, D.days)[0].st]));
  const grid = h('div', { class: 'wk-grid' + (n > 3 ? ' many' : '') },
    h('div', { class: 'wk-corner' }),
    D.types.map(st => withC(h('div', { class: 'wk-head' }, h('b', h('span', { class: 'wk-head-e' }, shiftEmoji(usual[st.id])), ' ', st.name), hrsEl(usual[st.id])), st.color)),
    D.days.map((d, i) => [
      h('button', {
        class: 'wk-day' + (d === today ? ' today' : '') + (d < today ? ' past' : ''), 'aria-label': `יום ${ui.DAYS[i]} ${dm(d)}, לתצוגת היום`,
        onClick: () => { S.view = 'day'; S.day = i; paint(); },
      }, h('span', ui.DAYS_SHORT[i]), h('b', { class: 'num' }, String(ui.parseISO(d).getDate()))),
      D.types.map(st => cell(ctx, D, d, st, usual[st.id], names)),
    ]));
  grid.style.setProperty('--n', n);
  if (n <= 3) return grid;
  // more kinds than fit: only the table moves sideways, the days stay where they are
  const wrap = h('div', { class: 'wk-scroll' }, grid);
  wrap.addEventListener('scroll', () => { S.gridX = wrap.scrollLeft; }, { passive: true });
  if (S.gridX != null) requestAnimationFrame(() => { wrap.scrollLeft = S.gridX; });
  return wrap;
}

function cell(ctx, D, d, st0, usual, names) {
  const mgr = ctx.isManager(), meId = (ctx.me() || {}).id, st = at(st0, d), now = Date.now();
  const list = D.cell[d + '|' + st.id] || [], ghosts = mgr ? D.ghost[d + '|' + st.id] || [] : [];
  const need = needOf(st, d), miss = mgr ? holes(D, d, st) : 0, any = list.length + ghosts.length > 0;
  const [s, e] = interval(d, st), other = (need || any) && (st.start !== usual.start || st.end !== usual.end);
  const pill = a => {
    const p = D.eById[a.empId] || { name: '?' };
    return popIn(withC(h('span', { class: 'wk-p' + (a.empId === meId ? ' me' : '') + (D.activeIds.has(a.empId) ? '' : ' gone') }, h('span', names[a.empId] || firstName(p.name)), D.swaps[a.id] ? h('i', { title: 'יש בקשת החלפה' }, '🔁') : null), p.color || ui.colorFor(p.name)), a);
  };
  const who = list.map(a => names[a.empId] || '?').join(', ');
  // one or two under one another; from three on they share lines, so that seven days still fit on one screen
  const many = list.length + ghosts.length + (miss ? 1 : 0) > 2;
  return h('button', {
    class: 'wk-cell' + (many ? ' pack' : '') + (e <= now ? ' past' : s <= now ? ' live' : '') + (!need && !any ? ' off' : '') + (mgr && need && !miss && s > now ? ' full' : ''),
    disabled: !mgr && !any, dataset: { cell: `${d}|${st.id}` },
    'aria-label': `יום ${ui.DAYS[ui.dayOfWeek(d)]}, ${st.name} ${st.start}-${st.end}: ${who || 'עוד אין משובצים'}${miss ? `, ${missText(miss)}` : ''}`,
    onClick: () => (mgr ? openPicker(ctx, d, st0) : openShiftSheet(ctx, d, st0)),
  },
  other ? h('span', { class: 'wk-other' }, hrsEl(st)) : null,
  [...list, ...ghosts].map(pill),
  miss ? h('span', { class: 'wk-hole' }, missText(miss)) : any ? null : h('span', { class: 'wk-dash', 'aria-hidden': 'true' }, '–'));
}
