// How my own swaps stand (the ones I asked for and the ones I took), on the home screen and in "mine", until put aside or the day passes.
import * as ui from '../../ui/index.js';
import { isPub, swapAhead, weekDoc } from './data.js';
import { confirmSeen, known, noteMark, standing } from './knows.js';
import { myShifts } from './mates.js';
import { hrsEl, shiftIcon, withC } from './parts.js';
import { openSwap, swapKind } from './swap-sheet.js';
import { dm, firstName } from './time.js';

const { h, icon } = ui;

// put aside: "<swap>:<status>", so the next step shows again. Kept on this phone only.
const LS = 'hg2:swaps:aside';
const aside = () => { try { return JSON.parse(localStorage.getItem(LS)) || []; } catch { return []; } };
const putAside = k => { try { localStorage.setItem(LS, JSON.stringify([...aside().filter(x => x !== k), k].slice(-40))); } catch { /* private mode: it comes back */ } };

// approved, and then the shift moved again: it is mine once more, or not mine any more
export const movedOn = (ctx, sw) => sw.status === 'approved' && (sw.fromEmp === (ctx.me() || {}).id ? !!ctx.store.get('assign', sw.assignId) : !!sw.newAssignId && !ctx.store.get('assign', sw.newAssignId));
// -> {text, kind} from where I stand, or null when there is nothing to say
export function swapWords(ctx, sw) {
  const me = ctx.me() || {}, name = id => firstName(ctx.empName(id));
  if (movedOn(ctx, sw) && [sw.fromEmp, sw.toEmp].includes(me.id)) return { text: sw.fromEmp === me.id ? 'הסידור השתנה, המשמרת שוב שלך' : 'הסידור השתנה, המשמרת כבר לא אצלך', kind: 'warn' };
  if (sw.fromEmp === me.id) return sw.status === 'open' ? { text: 'מחפשים מי יחליף', kind: 'warn' } : sw.status === 'taken' ? { text: `${name(sw.toEmp)} במקומך · מחכה לאישור`, kind: 'info' } : sw.status === 'approved' ? { text: `ההחלפה אושרה · ${name(sw.toEmp)} במקומך`, kind: 'ok' } : null;
  if (sw.toEmp === me.id) return sw.status === 'taken' ? { text: `לקחת מ${name(sw.fromEmp)} · מחכה לאישור`, kind: 'info' } : sw.status === 'approved' ? { text: 'ההחלפה אושרה · המשמרת שלך', kind: 'ok' } : null;
  return null;
}
function mySwaps(ctx) {
  const me = ctx.me() || {}, off = new Set(aside()), all = ctx.store.list('swaps');
  // moved on by one more swap: that one tells it
  const later = s => movedOn(ctx, s) && all.some(x => x.status === 'approved' && x.id !== s.id && (s.toEmp === me.id ? x.assignId === s.newAssignId : x.newAssignId === s.assignId));
  return all.filter(s => (s.fromEmp === me.id || s.toEmp === me.id) && swapWords(ctx, s) && swapAhead(ctx, s) && !later(s) && !off.has(`${s.id}:${s.status}`)
    && !(s.status === 'approved' && s.approvedBy === me.name)) // a manager who approved it knows
    .sort((a, b) => a.date.localeCompare(b.date));
}
// Is an approved swap that is showing now all that changed for me? Then its own "got it" is enough, no second card about the same thing.
export function onlySwaps(ctx, ws, diff) {
  const me = (ctx.me() || {}).id, k = known(ctx, ws, me), ok = mySwaps(ctx).filter(s => s.status === 'approved' && !movedOn(ctx, s)), note = (weekDoc(ctx, ws) || {}).note;
  const by = (list, field) => list.every(x => ok.some(s => s.date === x.date && s.shiftId === x.st.id && s[field] === me));
  return !!k && k.by === 'seen' && (!note || k.note === noteMark(note)) && diff.any && !diff.moved.length && by(diff.gone, 'fromEmp') && by(diff.added, 'toEmp');
}
// all: also what the rows of "mine" already show (my own open requests)
export function mySwapsCard(ctx, { all = true } = {}) {
  const me = ctx.me() || {}, list = mySwaps(ctx).filter(s => all || s.status === 'approved' || s.toEmp === me.id);
  if (!list.length) return null;
  const done = sw => {
    const ws = ui.weekStart(sw.date);
    if (sw.status === 'approved' && isPub(ctx, ws) && onlySwaps(ctx, ws, standing(ctx, ws, me, myShifts(ctx, ws)).diff)) confirmSeen(ctx, ws);
    putAside(`${sw.id}:${sw.status}`); ctx.store.touch('swaps');
  };
  return h('div', { class: 'card m-schedule mn-swaps' }, h('div', { class: 'card-head' }, h('h3', 'ההחלפות שלי')),
    list.map(sw => {
      const st = swapKind(ctx, sw), w = swapWords(ctx, sw);
      return withC(h('div', { class: 'mn-sw-row' },
        h('button', { class: 'mn-sw-main', onClick: () => openSwap(ctx, sw.id) },
          h('span', { class: 'mn-sw-when' }, shiftIcon(st), `יום ${ui.DAYS[ui.dayOfWeek(sw.date)]} ${dm(sw.date)} · `, hrsEl(st)), h('span', { class: 'mn-st ' + w.kind }, w.text)),
        sw.status === 'approved' ? h('button', { class: 'btn ghost sm mn-tap', onClick: () => done(sw) }, 'הבנתי')
          : h('button', { class: 'icon-btn mn-tap', 'aria-label': 'להסתיר', onClick: () => done(sw) }, icon('x'))), st.color);
    }));
}
