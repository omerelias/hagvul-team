// "שלי": when do I work and with whom. And the card that asks "got it?", at home and at the top here.
import * as ui from '../../ui/index.js';
import { openCalendar } from './calendar.js';
import { S, getTypes, isPub, liveSwap, swapAhead, weekDoc } from './data.js';
import { confirmSeen, hoursOf, known, standing } from './knows.js';
import { myShifts, weeksAhead, withWhom } from './mates.js';
import { mySwapsCard, onlySwaps, swapWords } from './my-swaps.js';
import { andList, hrsEl, shiftIcon, withC } from './parts.js';
import { openShiftSheet } from './shift-sheets.js';
import { askSwap, openSwap } from './swap-sheet.js';
import { inThatShift } from './swaps.js';
import { dm, fmtH, interval, plural, rangeLabel, upcoming, weekDays, weekLabel } from './time.js';

const { h, icon, toast, section, pill } = ui;
const dayName = d => ui.DAYS[ui.dayOfWeek(d)];
const ahead = ({ a, st }) => interval(a.date, st)[1] > Date.now();

// ---------- "got it" ----------
let thanks = null; // the few seconds after pressing: {ws, h: how tall the card was, until}

// Was any of it changed by somebody else? (a manager who moves their own shift doesn't have to be told)
function byOthers(ctx, ws, diff) {
  const me = ctx.me(), by = (col, id) => (ctx.store.list(col, { includeDeleted: true }).find(x => x.id === id) || {})._by;
  return [...diff.added, ...diff.gone].some(x => by('assign', `${x.date}_${x.st.id}_${me.id}`) !== me.name) || diff.moved.some(x => by('shiftTypes', x.st.id) !== me.name);
}
// the published week that waits for this person's "got it" (or only this one): a change first, then the nearest
function weekToConfirm(ctx, only) {
  const me = ctx.me(); if (!me) return null;
  const all = weeksAhead(ctx).filter(ws => !only || ws === only).map(ws => ({ ws, r: standing(ctx, ws, me, myShifts(ctx, ws)) })).filter(({ ws, r }) => {
    if (ctx.isManager()) return r.state === 'changed' && byOthers(ctx, ws, r.diff) && !onlySwaps(ctx, ws, r.diff);
    return r.state === 'changed' ? !onlySwaps(ctx, ws, r.diff) : ['new', 'note', 'told', 'group'].includes(r.state) && r.list.some(ahead);
  });
  return all.find(x => x.r.state === 'changed') || all[0] || null;
}
const when = ws => ({ 'השבוע': 'השבוע', 'שבוע הבא': 'בשבוע הבא' }[weekLabel(ws)] || `בשבוע ${dm(ws)}-${dm(ui.addDays(ws, 6))}`);
const brief = (date, st) => [`${dayName(date)} `, h('span', { class: 'num' }, dm(date)), ' · ', hrsEl(st), h('span', { class: 'muted' }, ` ${st.name}`)];

// here: a week = inside "mine", right above the shifts of that week
export function myWeekCard(ctx, { here = null } = {}) {
  if (thanks && Date.now() < thanks.until && (!here || here === thanks.ws)) return h('div', { class: 'card m-schedule mn-week mn-thanks', style: { minHeight: thanks.h + 'px' }, role: 'status' }, icon('check'), h('b', 'תודה, רשמנו שקיבלת'));
  const w = weekToConfirm(ctx, here);
  if (!w) return null;
  const { ws, r } = w, { added, gone, moved } = r.diff, changed = r.state === 'changed', note = (weekDoc(ctx, ws) || {}).note, list = r.list.filter(ahead);
  const got = ev => {
    const now = standing(ctx, ws, ctx.me(), myShifts(ctx, ws)); // only what was really read is confirmed
    if (now.mark !== r.mark || ((weekDoc(ctx, ws) || {}).note || '') !== (note || '')) { toast('הסידור השתנה ממש עכשיו. כדאי לבדוק שוב', { kind: 'warn' }); ctx.store.touch('assign'); return; }
    thanks = { ws, h: ev.currentTarget.closest('.mn-week').offsetHeight, until: Date.now() + 1900 };
    confirmSeen(ctx, ws); ui.haptic(20);
    setTimeout(() => { for (const el of document.querySelectorAll('.mn-thanks')) el.classList.add('go'); }, 1500);
    setTimeout(() => ctx.store.touch('assign'), 1950);
  };
  const line = (tag, kind, x, was) => h('div', { class: 'mn-diff ' + kind }, h('span', { class: 'mn-diff-k' }, tag), h('span', { class: 'mn-diff-t' }, brief(x.date, x.st)), was ? h('small', { class: 'muted' }, 'היה ', hrsEl(was)) : null);
  return h('div', { class: 'card m-schedule mn-week' + (changed ? ' changed' : here ? ' slim' : '') },
    h('div', { class: 'mn-week-t' }, h('h3', changed ? 'המשמרות שלך השתנו' : r.state === 'note' ? 'יש הודעה חדשה לצוות' : 'הסידור שלך מוכן'), here ? null : h('span', { class: 'muted' }, when(ws))),
    changed ? [added.map(x => line('נוספה', 'add', x)), moved.map(x => line('שונתה', 'mov', x, x.was)), gone.map(x => line('ירדה', 'rem', x)),
      list.length ? null : h('p', { class: 'muted' }, `אין לך משמרות ${when(ws)}.`)]
      : here ? null : h('div', { class: 'mn-brief' }, list.map(({ a, st }) => h('div', null, brief(a.date, st)))),
    note && !here ? h('div', { class: 'mn-note' }, icon('note'), h('span', note)) : null,
    h('div', { class: 'mn-week-acts' }, h('button', { class: 'btn ' + (here && here !== S.ws ? 'gold' : 'primary'), onClick: got }, 'קיבלתי'),
      here ? null : h('button', { class: 'btn ghost', onClick: () => { S.ws = ws; S.view = 'mine'; ctx.nav('schedule/week/' + ws); } }, 'משהו לא מסתדר')));
}

// ---------- the screen ----------
function shiftRow(ctx, { a, st }) {
  const date = a.date, today = ui.todayISO(), [s, e] = interval(date, st), now = Date.now(), co = withWhom(ctx, date, a.shiftId);
  const sw = ctx.store.list('swaps').find(x => x.assignId === a.id && liveSwap(x)), words = sw && swapWords(ctx, sw);
  return withC(h('div', { class: 'mn-row' + (e <= now ? ' past' : ''), dataset: { date } },
    h('button', { class: 'mn-row-main', onClick: () => openShiftSheet(ctx, date, st) },
      h('span', { class: 'mn-e' }, shiftIcon(st)),
      h('span', { class: 'mn-row-t' },
        h('span', { class: 'mn-row-d' }, `${dayName(date)} `, h('span', { class: 'num' }, dm(date)), now >= s && now < e ? h('span', { class: 'sch-live' }, 'עכשיו') : date === today ? pill('היום', 'gold') : date === ui.addDays(today, 1) ? pill('מחר') : null),
        h('span', { class: 'mn-row-h' }, hrsEl(st), ` · ${st.name}`, a.job ? ` · ${a.job}` : ''),
        h('span', { class: 'mn-row-w' }, co ? `עם ${co}` : 'בינתיים רק השם שלך'))),
    words ? h('button', { class: 'mn-row-sw', onClick: () => openSwap(ctx, sw.id) }, h('span', { class: 'mn-st ' + words.kind }, words.text))
      : upcoming(date, st) ? h('button', { class: 'mn-row-no', onClick: () => askSwap(ctx, a) }, 'לא מסתדר לי') : null), st.color);
}
function weekBody(ctx, ws, { withNote = true } = {}) {
  const list = myShifts(ctx, ws), note = (weekDoc(ctx, ws) || {}).note, today = ui.todayISO(), over = ui.addDays(ws, 6) < today;
  const noteEl = note && withNote ? h('div', { class: 'sch-banner note' }, icon('note'), h('span', { class: 'grow' }, note)) : null;
  if (!list.length) {
    const me = (ctx.me() || {}).id, open = ctx.store.list('swaps').filter(s => s.status === 'open' && s.fromEmp !== me && ui.weekStart(s.date) === ws && swapAhead(ctx, s) && !inThatShift(ctx, s, me)).length;
    return [noteEl, h('div', { class: 'card mn-empty' }, h('div', { class: 'mn-empty-e' }, icon('calendar')), h('h3', over ? 'לא היו לך משמרות בשבוע הזה' : 'אין לך משמרות בשבוע הזה'),
      over || !open ? null : h('p', { class: 'muted' }, open === 1 ? 'יש משמרת אחת שמחפשת מחליף.' : `יש ${open} משמרות שמחפשות מחליף.`),
      open ? h('button', { class: 'btn ghost', onClick: () => ctx.nav('schedule/swaps') }, 'להחלפות') : null)];
  }
  // what is behind us is one quiet line, unless the whole week is
  const show = over ? list : list.filter(ahead), next = list.filter(x => upcoming(x.a.date, x.st));
  const was = [...new Set(list.filter(x => !show.includes(x)).map(x => dayName(x.a.date)))];
  const off = over ? [] : weekDays(ws).filter(d => d >= today && !list.some(x => x.a.date === d)).map(dayName);
  const seen = standing(ctx, ws, ctx.me(), list).state === 'seen';
  return [noteEl, h('div', { class: 'card mn-card' },
    was.length ? h('div', { class: 'mn-line' }, `כבר מאחוריך: ${andList(was)}`) : null,
    show.map(x => shiftRow(ctx, x)),
    show.length && off.length ? h('div', { class: 'mn-line' }, `${off.length === 1 ? 'יום חופשי' : 'ימים חופשיים'}: ${andList(off)}`) : null,
    h('div', { class: 'mn-foot' }, h('div', { class: 'grow' }, h('b', `${plural(list.length, 'משמרת אחת', 'משמרות')} · ${fmtH(hoursOf(list))} שעות`), seen && !over ? h('div', { class: 'mn-seen' }, icon('check'), 'אישרת שקיבלת') : null),
      next.length ? h('button', { class: 'btn ghost mn-cal-btn', onClick: () => openCalendar(ctx, next) }, icon('calendar-plus'), 'הוספה ליומן') : null))];
}
function notYet(ctx, ws) {
  const me = ctx.me() || {}, sent = (ctx.store.get('avail', `${ws}_${me.id}`) || {}).submittedAt, over = ui.addDays(ws, 6) < ui.todayISO();
  if (over) return h('div', { class: 'card mn-empty' }, h('h3', 'הסידור של השבוע הזה לא פורסם'));
  if (!ctx.isManager() && (known(ctx, ws, me.id) || {}).heard) return h('div', { class: 'card mn-empty' }, h('div', { class: 'mn-empty-e' }, icon('calendar-clock')), h('h3', 'הסידור חזר לעריכה'),
    h('p', { class: 'muted' }, 'המשמרות שקיבלת עוד עשויות להשתנות. כשהסידור יהיה סופי הוא יופיע כאן.'));
  return h('div', { class: 'card mn-empty' }, h('div', { class: 'mn-empty-e' }, icon('calendar-clock')), h('h3', 'הסידור עוד לא פורסם'),
    h('p', { class: 'muted' }, ctx.isManager() ? 'השבוע הזה עוד טיוטה. אחרי הפרסום המשמרות שלך יופיעו כאן.' : 'אחרי הפרסום המשמרות שלך יופיעו כאן.'),
    ctx.isManager() || !getTypes(ctx).length ? null : sent ? h('p', { class: 'mn-seen' }, icon('check'), 'האילוצים שלך התקבלו') : h('button', { class: 'btn primary', onClick: () => { S.availWs = ws; ctx.nav('schedule/avail'); } }, 'להגשת אילוצים'));
}
// the week that is being looked at first (S.ws), and under it whatever else is already published
export function viewMine(el, ctx) {
  const ws = S.ws || ui.weekStart(), add = (...x) => el.append(...x.flat().filter(Boolean));
  add(mySwapsCard(ctx, { all: false }), myWeekCard(ctx, { here: ws }), isPub(ctx, ws) ? weekBody(ctx, ws, { withNote: false }) : notYet(ctx, ws));
  for (const w of weeksAhead(ctx)) if (w !== ws && myShifts(ctx, w).some(ahead)) add(section(`${weekLabel(w) || 'שבוע'} · ${rangeLabel(w)}`, [myWeekCard(ctx, { here: w }), weekBody(ctx, w)]));
  if (ctx.installCard) add(ctx.installCard());
}
