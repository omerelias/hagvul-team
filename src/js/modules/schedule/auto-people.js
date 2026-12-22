// "מי בסידור השבוע": how many shifts at most each person gets in this run of the automatic scheduler.
// Starts from the person's own maximum. A manager who works two shifts a week sets it once: the phone remembers it.
import * as ui from '../../ui/index.js';
import { maxOf } from './data.js';
import { smAvatar } from './parts.js';
import { firstName, fmtH, plural } from './time.js';

const { h, mount, toast } = ui;
const LS = 'hg:sch:caps', TOP = 7; // one shift a day, so never more than seven
const memory = () => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; } };
const own = e => Math.min(TOP, maxOf(e));
// remembered for managers only, and only until their maximum in the settings is changed
const start = e => { const m = e.role === 'manager' && memory()[e.id]; return m && m.was === own(e) ? m.n : own(e); };

export function peopleBox(ctx, onChange) {
  const set = {}; // empId -> what was chosen here
  const rows = new Map(), list = h('div', { class: 'tm-caps' }), keep = h('div', { class: 'tm-keep' });
  const cap = e => set[e.id] ?? start(e);
  const caps = () => Object.fromEntries(ctx.employees().map(e => [e.id, cap(e)]));

  function step(id, by) {
    const e = ctx.store.get('employees', id);
    if (!e) return;
    const n = Math.max(0, Math.min(TOP, cap(e) + by));
    if (n === cap(e)) return;
    set[id] = n; ui.haptic(6);
    if (e.role === 'manager') try { localStorage.setItem(LS, JSON.stringify({ ...memory(), [id]: { n, was: own(e) } })); } catch { /* private mode */ }
    draw(e); drawKeep(); onChange();
  }
  function make(e) {
    const r = { n: h('b', { class: 'num', 'aria-live': 'polite' }), sub: h('small'), name: h('b') };
    r.less = h('button', { 'aria-label': `פחות משמרות ל${e.name}`, onClick: () => step(e.id, -1) }, '−');
    r.more = h('button', { 'aria-label': `עוד משמרות ל${e.name}`, onClick: () => step(e.id, 1) }, '+');
    r.el = h('div', { class: 'tm-cap', dataset: { emp: e.id } }, smAvatar(e.name, e.color), h('div', { class: 'grow' }, r.name, r.sub), h('div', { class: 'tm-stp' }, r.less, r.n, r.more));
    rows.set(e.id, r);
    return r;
  }
  function draw(e) {
    const r = rows.get(e.id), n = cap(e);
    r.name.textContent = e.name; r.n.textContent = String(n); r.less.disabled = n <= 0; r.more.disabled = n >= TOP;
    r.el.classList.toggle('off', !n);
  }
  // people whose maximum was changed here: is it like that every week?
  function drawKeep() {
    const l = ctx.employees().filter(e => e.role !== 'manager' && set[e.id] != null && set[e.id] !== own(e));
    keep.hidden = !l.length;
    if (l.length) mount(keep, h('span', { class: 'grow' }, 'גם בשבועות הבאים? ', h('b', l.map(e => `${firstName(e.name)} ${set[e.id] || 'לא בסידור'}`).join(', '))),
      h('button', { class: 'btn ghost', onClick: () => {
        for (const e of l) ctx.store.update('employees', e.id, { maxShifts: set[e.id] });
        toast('נשמר, ככה יהיה גם בפעם הבאה', { kind: 'ok' }); drawKeep();
      } }, 'לזכור'));
  }
  // after every calculation: who is here, and what each one would have in the week
  function show(load) {
    const team = ctx.employees().sort((a, b) => !own(a) - !own(b)), ids = team.map(e => e.id).join();
    if (list.dataset.ids !== ids) { rows.clear(); mount(list, team.map(e => make(e).el)); list.dataset.ids = ids; }
    const by = Object.fromEntries(load.map(l => [l.e.id, l]));
    for (const e of team) { draw(e); const l = by[e.id]; rows.get(e.id).sub.textContent = !cap(e) ? 'לא השבוע' : l && l.n ? `${plural(l.n, 'משמרת אחת', 'משמרות')} · ${fmtH(l.h)} שע׳` : 'אין משמרות'; }
    drawKeep();
  }
  const el = h('div', { class: 'tm-people' }, h('div', { class: 'tm-k' }, 'מי בסידור השבוע', h('small', 'עד כמה משמרות לכל אחד')), list, keep);
  return { el, caps, show };
}
