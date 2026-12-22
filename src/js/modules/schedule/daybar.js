// One day of the bakery as one picture: a bar from the first opening to the last closing, a coloured block for each kind of
// shift, red where nobody is there, split in two where kinds overlap. Used by the list of kinds and, live, by their form.
import * as ui from '../../ui/index.js';
import { needOf } from './data.js';
import { withC } from './parts.js';
import { at, durH, shiftEmoji, toMin } from './time.js';

const { h } = ui;

// The kind as it is on any week, without single dates and without the hours it had before: read on a week long gone.
const LONG_AGO = '2000-01-02'; // a Sunday
export const anyDay = d => ui.addDays(LONG_AGO, d);
export const usual = st => ({ ...(st.base || st), was: null });
export const usualAt = (st, d) => at(usual(st), anyDay(d));
export const needOn = (st, d) => needOf(st, anyDay(d));

const pad = n => String(n).padStart(2, '0');
export const clock = m => { const x = ((m % 1440) + 1440) % 1440; return `${pad(Math.floor(x / 60))}:${pad(x % 60)}`; };
// how long, in words: "חצי שעה", "שעה וחצי", "3 שעות"
export function longText(min) {
  const H = Math.floor(min / 60), m = Math.round(min % 60);
  if (!H) return m === 30 ? 'חצי שעה' : `${m} דקות`;
  const hrs = H === 1 ? 'שעה' : H === 2 ? 'שעתיים' : `${H} שעות`;
  return !m ? hrs : m !== 30 ? `${hrs} ו-${m} דקות` : H > 2 ? `${H} וחצי שעות` : `${hrs} וחצי`;
}

// kinds with the hours of that day -> {kinds: [{st, s, e}], from, to, parts: [{s, e, on}], gaps: [{s, e, before, after}], overs: [{a, b, min}]}
// in minutes from that day's midnight (after midnight = more than 1440)
export function layDay(list) {
  const kinds = list.map(st => ({ st, s: toMin(st.start), e: toMin(st.start) + Math.round(durH(st) * 60) })).sort((a, b) => a.s - b.s || b.e - a.e);
  if (!kinds.length) return null;
  const cuts = [...new Set(kinds.flatMap(k => [k.s, k.e]))].sort((a, b) => a - b);
  const parts = cuts.slice(1).map((e, i) => ({ s: cuts[i], e, on: kinds.filter(k => k.s <= cuts[i] && k.e >= e) }));
  const gaps = parts.filter(p => !p.on.length).map(p => ({ s: p.s, e: p.e, before: kinds.find(k => k.e === p.s).st, after: kinds.find(k => k.s === p.e).st }));
  const overs = kinds.flatMap((a, i) => kinds.slice(i + 1).map(b => ({ a: a.st, b: b.st, min: Math.min(a.e, b.e) - b.s }))).filter(o => o.min > 0);
  return { kinds, from: cuts[0], to: cuts[cuts.length - 1], parts, gaps, overs };
}
export const dayOf = (types, d) => layDay(types.filter(t => needOn(t, d)).map(t => usualAt(t, d)));

const W = 296, TICK = 37; // the bar on the narrowest phone, and the room one hour label needs
function ticks(day) {
  const len = day.to - day.from, x = m => (m - day.from) / len * W, rows = [[], []];
  const all = [...new Set(day.parts.flatMap(p => [p.s, p.e]))];
  const span = m => (m === day.from ? [0, TICK] : m === day.to ? [W - TICK, W] : [x(m) - TICK / 2, x(m) + TICK / 2]);
  const out = [];
  // the two ends first; what doesn't fit goes a line lower
  for (const m of [day.from, day.to, ...all.filter(v => v !== day.from && v !== day.to)]) {
    const [a, b] = span(m), r = rows.findIndex(row => row.every(([c, d]) => b <= c || a >= d));
    if (r < 0) continue;
    rows[r].push([a, b]);
    const edge = m === day.from ? ' first' : m === day.to ? ' last' : '';
    out.push(h('span', { class: 'num kinds-tick' + edge + (r ? ' low' : ''), style: edge ? {} : { right: (m - day.from) / len * 100 + '%' } }, clock(m)));
  }
  return out;
}
// focus = the kind being edited: the others step back a little
export function drawBar(day, { focus = '', mini = false } = {}) {
  const len = day.to - day.from, px = p => (p.e - p.s) / len * W, named = new Map();
  for (const k of day.kinds) named.set(k.st.id, day.parts.filter(p => p.on.includes(k)).sort((a, b) => px(b) / b.on.length - px(a) / a.on.length)[0]);
  const label = (st, p) => {
    if (named.get(st.id) !== p || (mini && p.on.length > 2)) return null;
    const w = px(p), slim = mini || p.on.length > 1, fits = w >= st.name.length * 7.5 + 8;
    return [(!slim && w >= 24) || (!fits && w >= 20) ? h('span', { class: 'kinds-b-e' }, shiftEmoji(st)) : null, fits ? h('b', st.name) : null];
  };
  return h('div', { class: 'kinds-bar' + (mini ? ' mini' : ''), role: 'img', 'aria-label': day.kinds.map(k => `${k.st.name} ${k.st.start}-${k.st.end}`).join(', ') },
    h('div', { class: 'kinds-line' }, day.parts.map(p => h('div', { class: 'kinds-part' + (p.on.length ? '' : ' gap'), style: { flexGrow: p.e - p.s } },
      p.on.map(k => withC(h('div', { class: 'kinds-b' + (focus && k.st.id !== focus ? ' dim' : '') }, label(k.st, p)), k.st.color))))),
    h('div', { class: 'kinds-ticks' }, ticks(day)));
}
export const gapText = g => `⚠️ ${clock(g.s)}-${clock(g.e)} בלי אף אחד`;
export const overText = o => `חפיפה של ${longText(o.min)} בין ${o.a.name} ל${o.b.name}`;
// The letters of the week, one of them open. look(d) -> {mark, on, sub, say}
export function dayRow(look, open, onPick) {
  return h('div', { class: 'kinds-days' }, ui.DAYS_SHORT.map((t, d) => {
    const x = look(d);
    return h('button', { type: 'button', class: 'kinds-day' + (x.on ? ' on' : '') + (d === open ? ' open' : ''), 'aria-pressed': d === open ? 'true' : 'false', 'aria-label': `יום ${ui.DAYS[d]}${x.say ? ', ' + x.say : ''}`, onClick: () => onPick(d) },
      h('span', t), x.sub != null ? h('b', String(x.sub)) : null, x.mark ? h('i', { class: 'kinds-dot' }) : null);
  }));
}
