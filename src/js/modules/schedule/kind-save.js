// Saving changes to a kind of shift with open eyes: who is already scheduled, who was told something else, and telling them.
import * as ui from '../../ui/index.js';
import { buildData, getTypes, isPub, unassign } from './data.js';
import { affected } from './kinds.js';
import { known, weekStatus } from './knows.js';
import { shortNames } from './parts.js';
import { openPersonal } from './personal.js';
import { at, dm, interval, plural, toMin, upcoming, weekLabel } from './time.js';

const { h, toast, modal, confirmDialog } = ui;

// The assignments whose hours would change: [{a, st, next}]. A change on one date ('on_<date>') counts whenever it is.
export function hits(ctx, id, patch, { from } = {}) {
  const now = ctx.store.get('shiftTypes', id), out = new Map(), weekly = {};
  if (!now) return [];
  for (const k in patch) if (!k.startsWith('on_')) weekly[k] = patch[k];
  for (const x of affected(ctx, id, weekly, { from })) out.set(x.a.id, x);
  for (const k in patch) if (k.startsWith('on_')) for (const a of ctx.store.list('assign')) {
    if (a.shiftId !== id || a.date !== k.slice(3)) continue;
    const st = at(now, a.date), next = at({ ...now, [k]: patch[k] }, a.date);
    if (st.start !== next.start || st.end !== next.end) out.set(a.id, { a, st, next }); else out.delete(a.id);
  }
  return [...out.values()];
}
const byWeek = list => list.reduce((m, { a }) => { const ws = ui.weekStart(a.date); return m.set(ws, (m.get(ws) || new Set()).add(a.empId)); }, new Map());

// "5 שיבוצים עוברים לשעות החדשות · 3 אנשים כבר קיבלו הודעה", or '' when nobody is scheduled
export function impactText(ctx, list) {
  if (!list.length) return '';
  const me = (ctx.me() || {}).id, team = new Set(ctx.employees().map(e => e.id)), told = new Set();
  for (const [ws, ids] of byWeek(list)) if (isPub(ctx, ws)) for (const id of ids) if (id !== me && team.has(id) && (known(ctx, ws, id) || {}).heard) told.add(id);
  return plural(list.length, 'שיבוץ אחד עובר', 'שיבוצים עוברים') + ' לשעות החדשות' + (told.size ? ' · ' + (told.size === 1 ? 'אדם אחד כבר קיבל הודעה' : `${told.size} אנשים כבר קיבלו הודעה`) : '');
}
// After saving. When people were told other hours, the way to tell them is right here. -> true when it asked
export function afterSave(ctx, list, msg, opts = {}, { title = 'נשמר', text = 'ההודעה שכבר נשלחה הייתה עם שעות אחרות:' } = {}) {
  const weeks = [...byWeek(list)].sort((a, b) => a[0].localeCompare(b[0])).map(([ws, ids]) => {
    const w = weekStatus(ctx, ws);
    return { ws, who: w.published ? w.changed.filter(r => r.state === 'changed' && r.known.heard && ids.has(r.e.id)).map(r => r.e) : [] };
  }).filter(w => w.who.length);
  if (!weeks.length) { toast(msg, { kind: 'ok', ...opts }); return false; }
  const names = w => { const s = shortNames(buildData(ctx, w.ws)), n = w.who.map(e => s[e.id] || e.name); return n.length > 4 ? `${n.slice(0, 3).join(', ')} ועוד ${n.length - 3}` : n.length > 1 ? `${n.slice(0, -1).join(', ')} ו${n[n.length - 1]}` : n[0]; };
  const label = ws => weekLabel(ws) || `השבוע של ${dm(ws)}`, tell = w => openPersonal(ctx, w.ws, { only: w.who.map(e => e.id) });
  const one = weeks.length === 1 && weeks[0];
  modal({ // with several weeks it stays underneath, for the next one
    title,
    body: h('div', { class: 'm-schedule kinds-tell' }, h('p', text),
      weeks.map(w => h('div', { class: 'kinds-tell-w' }, h('div', { class: 'grow' }, h('b', names(w)), h('span', { class: 'muted' }, label(w.ws))),
        one ? null : h('button', { class: 'btn primary', onClick: ev => { ev.currentTarget.className = 'btn ghost'; tell(w); } }, 'לעדכן')))),
    actions: [{ label: 'אחר כך', kind: 'ghost' }, one && { label: one.who.length > 1 ? 'לעדכן אותם' : 'לעדכן', kind: 'primary', onClick: close => { close(); tell(one); } }].filter(Boolean),
  });
  return true;
}
// The kinds stand in the order of the day. Screens sort by the field `order`, so it is kept right.
export function keepOrder(ctx) {
  getTypes(ctx).sort((a, b) => toMin(a.start) - toMin(b.start)).forEach((t, i) => { if (t.order !== i + 1) ctx.store.update('shiftTypes', t.id, { order: i + 1 }); });
}
// close: called once it is deleted, before anything else opens
export async function deleteType(ctx, st, close = () => {}) {
  const fut = ctx.store.list('assign').filter(a => a.shiftId === st.id && upcoming(a.date, st)); // one that began is history: it stays in the hours
  const ok = await confirmDialog(`למחוק את משמרת "${st.name}"?${fut.length ? fut.length === 1 ? ' שיבוץ עתידי אחד יימחק איתה.' : ` ${fut.length} שיבוצים עתידיים יימחקו איתה.` : ''} ההיסטוריה נשמרת בשעות.`, { danger: true, ok: 'מחיקה' });
  if (!ok) return;
  const gone = ctx.store.list('assign').filter(a => a.shiftId === st.id && interval(a.date, st)[0] > Date.now()); // as it is now, after the question
  gone.forEach(a => unassign(ctx, a));
  ctx.store.remove('shiftTypes', st.id);
  close();
  afterSave(ctx, gone.map(a => ({ a })), 'נמחק', {}, { title: 'נמחק', text: 'המשמרת הזו כבר נשלחה אליהם:' });
}
