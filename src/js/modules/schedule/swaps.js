// Swapping shifts: someone asks, someone takes, a manager approves and the shift moves to its new owner.
// Here what happens to the data, and the tab. Whom to tell at every step: swap-sheet.js.
import * as ui from '../../ui/index.js';
import { S, assignKey, buildData, evalCand, liveSwap, swapAhead } from './data.js';
import { hrsEl, shiftIcon, withC } from './parts.js';
import { openSwap } from './swap-sheet.js';
import { at, dm, firstName } from './time.js';

const { h, icon, toast, confirmDialog, section, card, empty } = ui;

export function requestSwap(ctx, a, note) {
  const exists = ctx.store.list('swaps').find(s => s.assignId === a.id && liveSwap(s));
  if (exists) { openSwap(ctx, exists.id); return; }
  if (!ctx.store.get('assign', a.id)) { toast('המשמרת כבר לא אצלך בסידור', { kind: 'warn' }); return; }
  const sw = ctx.store.put('swaps', { assignId: a.id, date: a.date, shiftId: a.shiftId, fromEmp: a.empId, toEmp: null, status: 'open', note: note || '', createdAt: new Date().toISOString() });
  ui.haptic(15);
  openSwap(ctx, sw.id);
}
export function cancelSwap(ctx, id) {
  const s = ctx.store.get('swaps', id);
  if (!s || !liveSwap(s)) { toast('הבקשה השתנתה בינתיים'); return; }
  ctx.store.update('swaps', id, { status: 'cancelled' }); toast('הבקשה בוטלה');
}
// whoever took it changed their mind
export function giveBackSwap(ctx, id) {
  const s = ctx.store.get('swaps', id);
  if (!s || s.status !== 'taken' || s.toEmp !== (ctx.me() || {}).id) { toast('הבקשה השתנתה בינתיים'); return; }
  ctx.store.update('swaps', id, { status: 'open', toEmp: null }); toast('בסדר גמור, הבקשה חזרה לצוות');
}
export const inThatShift = (ctx, sw, empId) => !!empId && !!ctx.store.get('assign', assignKey(sw.date, sw.shiftId, empId));
export async function takeSwap(ctx, sw) {
  const me = ctx.me();
  if (!me) return;
  const D = buildData(ctx, ui.weekStart(sw.date));
  const st = D.tById[sw.shiftId];
  const fresh = ctx.store.get('swaps', sw.id);
  if (!fresh || fresh.status !== 'open') { toast(fresh && fresh.status === 'taken' ? 'מישהו כבר לקח את המשמרת הזו' : 'הבקשה הזו כבר נסגרה'); return; }
  const there = !!ctx.store.get('assign', sw.assignId);
  if (!st || !there) {
    // closing someone else's request is a manager's job, except when its shift is gone
    if (!there || ctx.isManager()) ctx.store.update('swaps', sw.id, { status: 'cancelled' });
    toast('המשמרת הזו כבר לא קיימת', { kind: 'warn' });
    return;
  }
  if (inThatShift(ctx, sw, me.id)) { toast('כבר יש לך את המשמרת הזו', { kind: 'warn' }); return; }
  const c = evalCand(D, me, sw.date, st);
  // the taker reads it about themselves ("you marked", not "he/she asked")
  const hard = c.issues.filter(i => i.k !== 'max').map(i => (i.k === 'no' ? 'סימנת "אי אפשר" במשמרת הזו' : i.k === 'day' ? i.t.replace(/^כבר ב/, 'יש לך כבר ') : i.t));
  if (hard.length && !(await confirmDialog(`שימו לב: ${hard.join(' · ')}. לקחת בכל זאת?`, { ok: 'לקחת בכל זאת' }))) return;
  const now = ctx.store.get('swaps', sw.id);
  if (!now || now.status !== 'open') { toast('מישהו הקדים אותך'); return; }
  if (ctx.isManager()) { approveSwap(ctx, now, { taker: me.id }); return; } // taken and approved in one go
  ctx.store.update('swaps', sw.id, { status: 'taken', toEmp: me.id, takenAt: new Date().toISOString() });
  ui.haptic(15);
  openSwap(ctx, sw.id);
}
// taker: a manager who takes an open request themselves. sheet: false = the sheet of this swap is already open
export async function approveSwap(ctx, { id }, { taker = null, sheet = true } = {}) {
  const cur = ctx.store.get('swaps', id); // as it is now, not as it was when the button was drawn
  const sw = cur && { ...cur, toEmp: taker || cur.toEmp };
  if (!sw || sw.status !== (taker ? 'open' : 'taken')) { toast('הבקשה השתנתה בינתיים'); return; }
  const a = ctx.store.get('assign', sw.assignId);
  if (!a || !sw.toEmp) { ctx.store.update('swaps', sw.id, { status: 'cancelled' }); toast('המשמרת כבר לא קיימת, הבקשה נסגרה', { kind: 'warn' }); return; }
  const toE = ctx.store.get('employees', sw.toEmp);
  if (!toE || toE.active === false) { rejectSwap(ctx, sw, { sheet: false }); return; }
  if (inThatShift(ctx, sw, sw.toEmp)) { ctx.store.update('swaps', sw.id, { status: 'open', toEmp: null }); toast(`${firstName(toE.name)} כבר במשמרת הזו, הבקשה חזרה להיות פתוחה`, { kind: 'warn' }); return; }
  if (!taker) {
    const D = buildData(ctx, ui.weekStart(a.date));
    const st0 = D.tById[a.shiftId];
    const issues = st0 ? evalCand(D, toE, a.date, st0).issues : [];
    if (issues.length && !(await confirmDialog(`שימו לב, ל${firstName(toE.name)}: ${issues.map(i => i.t).join(' · ')}. לאשר בכל זאת?`, { ok: 'לאשר בכל זאת' }))) return;
    const now = ctx.store.get('swaps', id);
    if (!now || now.status !== 'taken' || now.toEmp !== sw.toEmp || !ctx.store.get('assign', a.id)) { toast('הבקשה השתנתה בינתיים'); return; }
  }
  // One change in three parts, and the swap itself goes first: if someone else was faster, the server refuses it
  // and then the shift doesn't move either.
  const grp = `swap-${sw.id}-${Date.now().toString(36)}`, now = new Date().toISOString();
  const nid = assignKey(a.date, a.shiftId, sw.toEmp);
  const doc = { id: nid, date: a.date, shiftId: a.shiftId, empId: sw.toEmp };
  if (a.job) doc.job = a.job;
  ctx.store.update('swaps', sw.id, { status: 'approved', toEmp: sw.toEmp, ...(taker ? { takenAt: now } : {}), approvedBy: (ctx.me() || {}).name || '', approvedAt: now, newAssignId: nid },
    { grp, if: taker ? { status: 'open' } : { status: 'taken', toEmp: sw.toEmp } });
  ctx.store.remove('assign', a.id, { grp });
  ctx.store.put('assign', doc, { grp });
  S.recent.set(nid, Date.now());
  ui.haptic(20);
  if (sheet) openSwap(ctx, sw.id);
}
export function rejectSwap(ctx, sw, { sheet = true } = {}) {
  ctx.store.update('swaps', sw.id, { status: 'open', toEmp: null }, { if: { status: 'taken', toEmp: sw.toEmp } });
  if (sheet && sw.toEmp) openSwap(ctx, sw.id, { declined: sw.toEmp }); else toast('הבקשה חזרה להיות פתוחה');
}

export function swapCard(ctx, sw, actions, { compact = false } = {}) {
  const st = at(ctx.store.get('shiftTypes', sw.shiftId) || { name: '?', start: '', end: '' }, sw.date);
  const from = ctx.store.get('employees', sw.fromEmp) || { name: '?' };
  const to = sw.toEmp ? ctx.store.get('employees', sw.toEmp) || { name: '?' } : null;
  return withC(h('div', { class: 'sch-swap' + (compact ? ' compact' : '') },
    h('div', { class: 'sch-emoji' }, shiftIcon(st)),
    h('div', { class: 'li-main' },
      h('div', { class: 'li-title' }, `${st.name} · יום ${ui.DAYS[ui.dayOfWeek(sw.date)]} `, h('span', { class: 'num' }, dm(sw.date))),
      h('div', { class: 'li-sub' }, hrsEl(st), h('span', { class: 'sch-swap-who' }, to ? [firstName(from.name), ' ← ', h('b', firstName(to.name))] : `המשמרת של ${firstName(from.name)}`)),
      sw.note ? h('div', { class: 'sch-swap-note' }, sw.note) : null),
    h('div', { class: 'sch-swap-acts' }, actions)), st.color);
}

// ---------- the tab ----------
export function viewSwaps(el, ctx) {
  const mgr = ctx.isManager();
  const me = ctx.me() || {};
  const all = ctx.store.list('swaps').filter(s => swapAhead(ctx, s)).sort((a, b) => a.date.localeCompare(b.date));
  const pending = mgr ? all.filter(s => s.status === 'taken') : [];
  const open = all.filter(s => s.status === 'open' && s.fromEmp !== me.id);
  const mine = all.filter(s => liveSwap(s) && (s.fromEmp === me.id || s.toEmp === me.id) && !(mgr && s.status === 'taken'));
  if (pending.length) el.append(section('ממתינות לאישור', pending.map(sw => swapCard(ctx, sw, [
    h('button', { class: 'btn primary sm', onClick: () => approveSwap(ctx, sw) }, 'אישור'),
    h('button', { class: 'btn ghost sm', onClick: () => rejectSwap(ctx, sw) }, 'דחייה')]))));
  el.append(section('מחפשים מי יחליף', open.length ? open.map(sw => swapCard(ctx, sw, [
    inThatShift(ctx, sw, me.id) ? h('span', { class: 'mn-st' }, 'יש לך אותה כבר') : h('button', { class: 'btn gold sm', onClick: () => takeSwap(ctx, sw) }, 'אני אקח'),
    mgr ? h('button', { class: 'btn ghost sm', onClick: () => { ctx.store.update('swaps', sw.id, { status: 'cancelled' }); toast('הבקשה נסגרה'); openSwap(ctx, sw.id); } }, 'סגירה') : null]))
    : card(empty('swap', 'אין כרגע בקשות החלפה.'))));
  if (mine.length) el.append(section('שלי', mine.map(sw => swapCard(ctx, sw, [
    sw.status === 'open' ? h('span', { class: 'mn-st warn' }, 'פתוחה') : h('span', { class: 'mn-st info' }, sw.fromEmp === me.id ? 'ממתין לאישור' : 'לקחת · ממתין לאישור'),
    h('button', { class: 'btn ghost sm mn-tap', onClick: () => openSwap(ctx, sw.id) }, 'מה עכשיו?')]))));
  el.append(h('p', { class: 'muted sch-swap-help' }, 'כדי לבקש החלפה לוחצים על משמרת שלך בסידור.'));
  const hist = ctx.store.list('swaps').filter(s => s.status === 'approved').sort((a, b) => (b.approvedAt || b._at).localeCompare(a.approvedAt || a._at)).slice(0, 8);
  if (hist.length) el.append(h('details', { class: 'sch-hist' }, h('summary', `החלפות שאושרו לאחרונה (${hist.length})`), hist.map(sw => swapCard(ctx, sw, [h('span', { class: 'mn-st ok' }, icon('check'), 'אושרה')], { compact: true }))));
}
