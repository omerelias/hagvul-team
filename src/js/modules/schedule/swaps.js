// Swapping shifts: someone asks, someone takes, a manager approves and the shift moves to its new owner.
import * as ui from '../../ui/index.js';
import { S, assignKey, buildData, evalCand, liveSwap, swapAhead } from './data.js';
import { appLink, hrsEl, withC } from './parts.js';
import { at, dm, firstName, shiftEmoji } from './time.js';

const { h, toast, confirmDialog, section, card, empty, pill } = ui;

export function swapAsk(ctx, D, sw) {
  const st = at(D.tById[sw.shiftId] || {}, sw.date);
  return `🔁 מי יכול/ה להחליף אותי?\n${shiftEmoji(st)} ${st.name} · יום ${ui.DAYS[ui.dayOfWeek(sw.date)]} ${dm(sw.date)} · ${st.start}-${st.end}${sw.note ? `\n📝 ${sw.note}` : ''}\nלוקחים באפליקציה 🙏 ${appLink('schedule/swaps')}`;
}
export function requestSwap(ctx, a, note) {
  const exists = ctx.store.list('swaps').find(s => s.assignId === a.id && liveSwap(s));
  if (exists) { toast('כבר יש בקשה פתוחה למשמרת הזו'); return; }
  const sw = ctx.store.put('swaps', { assignId: a.id, date: a.date, shiftId: a.shiftId, fromEmp: a.empId, toEmp: null, status: 'open', note: note || '', createdAt: new Date().toISOString() });
  const D = buildData(ctx, ui.weekStart(a.date));
  ui.haptic(15);
  toast('הבקשה פורסמה לצוות 🔁', { kind: 'ok', ms: 6000, action: 'לשלוח בקבוצה', onAction: () => ui.openWhatsApp('', swapAsk(ctx, D, sw)) });
}
export const inThatShift = (ctx, sw, empId) => !!empId && !!ctx.store.get('assign', assignKey(sw.date, sw.shiftId, empId));
export async function takeSwap(ctx, sw) {
  const me = ctx.me();
  if (!me) return;
  const D = buildData(ctx, ui.weekStart(sw.date));
  const st = D.tById[sw.shiftId];
  const fresh = ctx.store.get('swaps', sw.id);
  if (!fresh || fresh.status !== 'open') { toast(fresh && fresh.status === 'taken' ? 'מישהו כבר לקח את המשמרת הזו 🙌' : 'הבקשה הזו כבר נסגרה'); return; }
  const there = !!ctx.store.get('assign', sw.assignId);
  if (!st || !there) {
    // closing someone else's request is a manager's job, except when its shift is gone
    if (!there || ctx.isManager()) ctx.store.update('swaps', sw.id, { status: 'cancelled' });
    toast('המשמרת הזו כבר לא קיימת', { kind: 'warn' });
    return;
  }
  if (inThatShift(ctx, sw, me.id)) { toast('את/ה כבר במשמרת הזו 🙂', { kind: 'warn' }); return; }
  const c = evalCand(D, me, sw.date, st);
  // the taker reads it about themselves ("you marked", not "he/she asked")
  const hard = c.issues.filter(i => i.k !== 'max').map(i => (i.k === 'no' ? 'סימנת "לא יכול" במשמרת הזו' : i.k === 'day' ? i.t.replace(/^כבר ב/, 'את/ה כבר ב') : i.t));
  if (hard.length && !(await confirmDialog(`שימו לב: ${hard.join(' · ')}. לקחת בכל זאת?`, { ok: 'לקחת בכל זאת' }))) return;
  const now = ctx.store.get('swaps', sw.id);
  if (!now || now.status !== 'open') { toast('מישהו הקדים אותך 🙌'); return; }
  if (ctx.isManager()) { approveSwap(ctx, now, { taker: me.id }); return; } // taken and approved in one go
  ctx.store.update('swaps', sw.id, { status: 'taken', toEmp: me.id, takenAt: new Date().toISOString() });
  ui.haptic(15);
  const from = ctx.store.get('employees', sw.fromEmp) || {};
  toast('איזה מלאך 😇 מחכה לאישור מנהל', {
    kind: 'ok', ms: 6000, action: `לעדכן את ${firstName(from.name)}`,
    onAction: () => {
      // someone may have been faster, and the server took this one back
      const s = ctx.store.get('swaps', sw.id);
      if (!s || s.toEmp !== me.id) { toast('מישהו הקדים אותך 🙌'); return; }
      ui.openWhatsApp(from.phone, `היי ${firstName(from.name)}, לקחתי לך את ה${st.name} ביום ${ui.DAYS[ui.dayOfWeek(sw.date)]} ${dm(sw.date)} 🙌`);
    },
  });
}
// taker: a manager who takes an open request themselves
export async function approveSwap(ctx, { id }, { taker = null } = {}) {
  const cur = ctx.store.get('swaps', id); // as it is now, not as it was when the button was drawn
  const sw = cur && { ...cur, toEmp: taker || cur.toEmp };
  if (!sw || sw.status !== (taker ? 'open' : 'taken')) { toast('הבקשה השתנתה בינתיים'); return; }
  const a = ctx.store.get('assign', sw.assignId);
  if (!a || !sw.toEmp) { ctx.store.update('swaps', sw.id, { status: 'cancelled' }); toast('המשמרת כבר לא קיימת, הבקשה נסגרה', { kind: 'warn' }); return; }
  const toE = ctx.store.get('employees', sw.toEmp);
  if (!toE || toE.active === false) { rejectSwap(ctx, sw); return; }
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
  const st = at(ctx.store.get('shiftTypes', a.shiftId) || {}, a.date);
  const to = ctx.store.get('employees', sw.toEmp) || {};
  ui.haptic(20);
  toast('ההחלפה אושרה ✓', {
    kind: 'ok', ms: 6000, action: `לעדכן את ${firstName(to.name)}`,
    onAction: () => {
      const s = ctx.store.get('swaps', sw.id); // the server may have refused it by now
      if (!s || s.status !== 'approved' || s.toEmp !== sw.toEmp) { toast('הבקשה השתנתה בינתיים'); return; }
      ui.openWhatsApp(to.phone, `✓ ההחלפה אושרה: את/ה ב${st.name} ביום ${ui.DAYS[ui.dayOfWeek(a.date)]} ${dm(a.date)} (${st.start}-${st.end}). תודה! 🥖`);
    },
  });
}
function rejectSwap(ctx, sw) { ctx.store.update('swaps', sw.id, { status: 'open', toEmp: null }, { if: { status: 'taken', toEmp: sw.toEmp } }); toast('הבקשה חזרה להיות פתוחה'); }

export function swapCard(ctx, sw, actions, { compact = false } = {}) {
  const st = at(ctx.store.get('shiftTypes', sw.shiftId) || { name: '?', start: '', end: '' }, sw.date);
  const from = ctx.store.get('employees', sw.fromEmp) || { name: '?' };
  const to = sw.toEmp ? ctx.store.get('employees', sw.toEmp) || { name: '?' } : null;
  return withC(h('div', { class: 'sch-swap' + (compact ? ' compact' : '') },
    h('div', { class: 'sch-emoji' }, shiftEmoji(st)),
    h('div', { class: 'li-main' },
      h('div', { class: 'li-title' }, `${st.name} · יום ${ui.DAYS[ui.dayOfWeek(sw.date)]} `, h('span', { class: 'num' }, dm(sw.date))),
      h('div', { class: 'li-sub' }, hrsEl(st), h('span', { class: 'sch-swap-who' }, firstName(from.name), to ? [' ← ', h('b', firstName(to.name))] : ' מחפש/ת מחליף/ה')),
      sw.note ? h('div', { class: 'sch-swap-note' }, '📝 ', sw.note) : null),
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
    h('button', { class: 'btn primary sm', onClick: () => approveSwap(ctx, sw) }, 'אישור ✓'),
    h('button', { class: 'btn ghost sm', onClick: () => rejectSwap(ctx, sw) }, 'דחייה')]))));
  el.append(section('מחפשים מחליף/ה', open.length ? open.map(sw => swapCard(ctx, sw, [
    inThatShift(ctx, sw, me.id) ? pill('את/ה במשמרת הזו', 'info') : h('button', { class: 'btn gold sm', onClick: () => takeSwap(ctx, sw) }, '🙋 אני אקח'),
    mgr ? h('button', { class: 'btn ghost sm', onClick: () => { ctx.store.update('swaps', sw.id, { status: 'cancelled' }); toast('הבקשה נסגרה'); } }, 'סגירה') : null]))
    : card(empty('🤝', 'אין כרגע בקשות החלפה. איזה צוות!'))));
  if (mine.length) el.append(section('שלי', mine.map(sw => swapCard(ctx, sw, sw.fromEmp === me.id
    ? [sw.status === 'taken' ? pill('ממתין לאישור', 'info') : pill('פתוחה', 'warn'), h('button', { class: 'btn ghost sm', onClick: () => { ctx.store.update('swaps', sw.id, { status: 'cancelled' }); toast('הבקשה בוטלה'); } }, 'ביטול')]
    : [pill('לקחת · ממתין לאישור', 'info'), h('button', { class: 'btn ghost sm', onClick: () => { ctx.store.update('swaps', sw.id, { status: 'open', toEmp: null }); toast('ויתרת, הבקשה חזרה לצוות'); } }, 'ויתור')]))));
  el.append(h('p', { class: 'muted sch-swap-help' }, '💡 כדי לבקש החלפה לוחצים על משמרת שלך בסידור.'));
  const hist = ctx.store.list('swaps').filter(s => s.status === 'approved').sort((a, b) => (b.approvedAt || b._at).localeCompare(a.approvedAt || a._at)).slice(0, 8);
  if (hist.length) el.append(h('details', { class: 'sch-hist' }, h('summary', `החלפות שאושרו לאחרונה (${hist.length})`), hist.map(sw => swapCard(ctx, sw, [pill('✓ אושרה', 'ok')], { compact: true }))));
}
