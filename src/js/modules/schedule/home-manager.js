// The manager's card on the home screen: the one next thing the schedule needs, with a button that does it.
// Whatever else is waiting stands under it as short lines; when nothing is waiting there is no card.
import * as ui from '../../ui/index.js';
import { openAuto } from './auto.js';
import { S, buildData, getTypes, isPub, maxOf, needOf, weekDoc } from './data.js';
import { weekStatus } from './knows.js';
import { navThen } from './parts.js';
import { openPersonal } from './personal.js';
import { firstName, interval, upcoming } from './time.js';
import { openPublish } from './week-actions.js';

const { h } = ui;
const URGENT = 8, SOON = 11, CALM = 44; // where the card stands: right under the hero, first of the cards, or with the quiet ones

// what a week still lacks, from now on: the empty places, and how many people are in it
function look(ctx, ws) {
  const D = buildData(ctx, ws), holes = [];
  let need = 0, put = 0;
  for (const d of D.days) for (const st of D.types) {
    if (!upcoming(d, st)) continue;
    const n = needOf(st, d), have = (D.cell[d + '|' + st.id] || []).length;
    need += n; put += have;
    if (have < n) holes.push({ d, st, n: n - have });
  }
  return { ws, need, put, holes, missing: holes.reduce((s, x) => s + x.n, 0) };
}
// "לאבי, לנועה ולטל"
const toNames = l => { const n = l.slice(0, 3).map(r => 'ל' + firstName(r.e.name)), more = l.length - n.length; return more ? `${n.join(', ')} ועוד ${more}` : n.length > 1 ? `${n.slice(0, -1).join(', ')} ו${n[n.length - 1]}` : n[0]; };
const toWeek = (ctx, ws, then) => navThen(ctx, 'schedule/week/' + ws, then || (() => {}));

// A published week: who has not heard yet, or knows something that is no longer true.
function untold(ctx, ws, label) {
  const wk = weekDoc(ctx, ws);
  if (!wk || !wk.published || !wk.pub) return null; // (published before the app knew who was told)
  const now = Date.now(), wait = weekStatus(ctx, ws).waiting.filter(r => r.diff.any || r.list.some(({ a, st }) => interval(a.date, st)[1] > now));
  if (!wait.length) return null;
  const moved = wait.filter(r => r.state === 'changed'), rest = wait.length - moved.length;
  const others = !rest ? '' : wait.every(r => r.state !== 'new') ? 'יש הערה חדשה לשבוע' : rest === 1 ? 'אחד עוד לא קיבל' : `${rest} עוד לא קיבלו`;
  return { emoji: '📲', t: moved.length ? `השתנה ${toNames(moved)}` : others,
    s: moved.length ? `${rest ? others + ' · ' : ''}${label}, כדאי לעדכן` : `${label} פורסם, נשאר לשלוח`, b: moved.length ? 'לשלוח עדכון' : 'לשלוח', go: () => openPersonal(ctx, ws, { only: wait.map(r => r.e.id) }) };
}
// This week is out and has empty places: the nearest first.
function holesNow(ctx, L) {
  if (!L.missing) return null;
  const today = ui.todayISO(), day = d => (d === today ? 'היום' : d === ui.addDays(today, 1) ? 'מחר' : 'יום ' + ui.DAYS[ui.dayOfWeek(d)]);
  const f = L.holes.slice(0, 2).map(x => `${x.st.name} ${day(x.d)}`).join(', ') + (L.holes.length > 2 ? ` ועוד ${L.holes.length - 2}` : '');
  return { emoji: '🙋', t: L.missing === 1 ? 'חסר מישהו השבוע' : `חסרים ${L.missing} השבוע`, s: f, b: 'להשלים', go: () => { S.ws = L.ws; S.day = ui.dayOfWeek(L.holes[0].d); S.view = 'day'; ctx.nav('schedule'); } };
}

// A week on its way out: constraints, filling, what is missing, sending. Any step can be skipped.
function making(ctx, L, label, { copy }) {
  const { ws } = L, emps = ctx.employees().filter(e => maxOf(e) > 0), left = emps.filter(e => !(ctx.store.get('avail', `${ws}_${e.id}`) || {}).submittedAt);
  const isNext = ws > ui.todayISO(), auto = o => () => toWeek(ctx, ws, () => openAuto(ctx, ws, o)), publish = () => toWeek(ctx, ws, () => openPublish(ctx, ws));
  const at = L.put ? (L.missing ? 2 : 3) : isNext && left.length ? 0 : 1;
  const bars = [[isNext ? `אילוצים ${emps.length - left.length}/${emps.length}` : null], ['שיבוץ'], [L.put && L.missing ? `חסרים ${L.missing}` : 'השלמה'], ['פרסום ושליחה']];
  const like = copy && { b: 'כמו השבוע ולהשלים', go: auto({ like: true }) };
  const step = [
    { t: left.length === emps.length ? 'עוד לא הוגשו אילוצים' : left.length === 1 ? `מחכים לאילוצים של ${firstName(left[0].name)}` : `מחכים לאילוצים מ-${left.length}`, b: 'לתזכורת', go: () => { S.availFor = null; ctx.nav('schedule/avail/' + ws); }, more: [{ b: 'לשבץ כבר עכשיו', go: auto() }, like] },
    { t: isNext ? 'כל האילוצים כאן, אפשר לשבץ' : 'עוד לא שובץ אף אחד', b: '✨ לשבץ', go: auto(), more: [like] },
    { t: L.missing === 1 ? 'כמעט: חסר מקום אחד' : `חסרים ${L.missing} מקומות`, b: '✨ להשלים', go: auto(), more: [{ b: 'לשלוח ככה', go: publish }] },
    { t: 'הכול מאויש, נשאר לשלוח', b: 'פרסום ושליחה', go: publish, more: [] },
  ][at];
  return { ...step, emoji: '📅', s: label, bars: h('ol', { class: 'tm-way' }, bars.map(([t], i) => t && h('li', { class: i < at ? 'done' : i === at ? 'on' : '', 'aria-current': i === at ? 'step' : null }, t))) };
}

export function managerCard(ctx) {
  // until a first week was published, the start card of the home screen leads the way
  if (!getTypes(ctx).length || !ctx.store.list('weeks').some(w => w.published || w.publishedAt)) return null;
  const cur = ui.weekStart(), nextWs = ui.addDays(cur, 7), dow = ui.dayOfWeek(ui.todayISO());
  const now = look(ctx, cur), next = look(ctx, nextWs), todo = [];
  todo.push(untold(ctx, cur, 'השבוע'));
  if (isPub(ctx, cur)) todo.push(holesNow(ctx, now));
  else if (now.need && (now.put || dow < 3)) todo.push(making(ctx, now, 'השבוע', { copy: false }));
  todo.push(untold(ctx, nextWs, 'שבוע הבא'));
  const urgent = todo.some(Boolean);
  const people = ctx.employees().some(e => maxOf(e) > 0);
  if (!isPub(ctx, nextWs) && next.need && people) todo.push(making(ctx, next, 'שבוע הבא', { copy: ctx.store.list('assign').some(a => a.date >= cur && a.date < nextWs) }));
  else if (isPub(ctx, nextWs) && next.missing) todo.push({ emoji: '🙋', t: next.missing === 1 ? 'חסר מישהו בשבוע הבא' : `חסרים ${next.missing} בשבוע הבא`, s: 'השבוע כבר פורסם', b: 'להשלים', go: () => toWeek(ctx, nextWs) });
  const [first, ...rest] = todo.filter(Boolean);
  if (!first) return null;
  const el = h('div', { class: 'card m-schedule m-team tm-next' },
    h('div', { class: 'tm-next-top' }, h('span', { class: 'tm-next-e', 'aria-hidden': 'true' }, first.emoji), h('div', { class: 'grow' }, h('small', first.bars ? first.s : 'סידור עבודה'), h('h3', first.t), first.bars ? null : h('p', first.s))),
    first.bars,
    h('div', { class: 'tm-next-acts' }, h('button', { class: 'btn primary', onClick: first.go }, first.b), (first.more || []).filter(Boolean).map(x => h('button', { class: 'btn ghost', onClick: x.go }, x.b))),
    rest.map(x => h('button', { class: 'tm-also', onClick: x.go }, h('span', { 'aria-hidden': 'true' }, x.emoji), h('span', { class: 'grow' }, x.bars ? `${x.s}: ${x.t}` : x.t), h('span', { class: 'tm-chev', 'aria-hidden': 'true' }, '‹'))));
  // next week alone, before Wednesday, is not urgent yet unless someone already began it
  el.order = urgent ? URGENT : dow >= 3 || next.put ? SOON : CALM;
  return el;
}
