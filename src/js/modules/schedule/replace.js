// "I can't come": someone else instead, in one go. The three best are offered first, each with one plain reason.
import * as ui from '../../ui/index.js';
import { assign, assignKey, buildData, isPub, liveSwap, unassign, reassign } from './data.js';
import { ask, dayName, ended, justOff, lineup } from './fit.js';
import { weekStatus } from './knows.js';
import { hrsEl, shortNames } from './parts.js';
import { openPersonal } from './personal.js';
import { at, dm, firstName } from './time.js';

const { h, mount, toast, modal, confirmDialog, avatar } = ui;
const CHANGED = 'הסידור השתנה בינתיים';
const first = (ctx, a) => shortNames(buildData(ctx, ui.weekStart(a.date)))[a.empId] || firstName((ctx.store.get('employees', a.empId) || {}).name);

// Who of these people still has to hear about the week, when it is out and this shift isn't over.
export function unaware(ctx, date, st, ids) {
  const ws = ui.weekStart(date);
  if (!ids.length || !isPub(ctx, ws) || ended(date, st)) return [];
  return weekStatus(ctx, ws).waiting.map(r => r.e.id).filter(id => ids.includes(id));
}
export const tell = (ctx, date, ids) => openPersonal(ctx, ui.weekStart(date), { only: ids });

// ---------- "not on this day": a mark in their constraints, so nothing offers them for it again ----------
const markOf = (ctx, a) => ((ctx.store.get('avail', `${ui.weekStart(a.date)}_${a.empId}`) || {}).marks || {})[`${a.date}|${a.shiftId}`] || '';
function setMark(ctx, a, v) {
  const ws = ui.weekStart(a.date), id = `${ws}_${a.empId}`, doc = ctx.store.get('avail', id), marks = { ...(doc || {}).marks };
  if (v) marks[`${a.date}|${a.shiftId}`] = v; else delete marks[`${a.date}|${a.shiftId}`];
  // only the marks: whether they handed in, and their note, stay as they are. Marks travel whole, so when they handed in
  // meanwhile and this phone hasn't heard, the server refuses this one and not theirs.
  const still = { if: { submittedAt: (doc && doc.submittedAt) ?? null } };
  if (doc) ctx.store.update('avail', id, { marks }, still); else ctx.store.put('avail', { id, weekStart: ws, empId: a.empId, marks }, still);
}

// ---------- the change itself ----------
export function takeOff(ctx, a) {
  if (!ctx.store.get('assign', a.id)) { toast(CHANGED); return; }
  const was = unassign(ctx, a);
  justOff.add(a.id); ui.haptic();
  toast(`הורדנו את ${first(ctx, a)} מהמשמרת`, { ms: 6000, action: 'ביטול', onAction: () => { justOff.delete(a.id); reassign(ctx, was); } });
}
// Out and in belong together: if a colleague was faster with the same shift, the server refuses both and not half.
function putInstead(ctx, a, e) {
  const { store } = ctx, was = first(ctx, a), nid = assignKey(a.date, a.shiftId, e.id), kind = store.get('shiftTypes', a.shiftId);
  if (!kind || !store.get('assign', a.id)) { toast(CHANGED); return false; }
  if (store.get('assign', nid)) { toast(`${firstName(e.name)} כבר במשמרת הזו`); return false; }
  const grp = `instead-${nid}-${Date.now().toString(36)}`, now = new Date().toISOString();
  const sw = store.list('swaps').find(s => s.assignId === a.id && liveSwap(s));
  if (sw) { // they had asked for this: their request is answered
    const same = sw.status === 'open' || sw.toEmp === e.id;
    store.update('swaps', sw.id, same ? { status: 'approved', toEmp: e.id, takenAt: sw.takenAt || now, approvedBy: (ctx.me() || {}).name || '', approvedAt: now, newAssignId: nid } : { status: 'cancelled' }, { grp, if: { status: sw.status } });
  }
  store.remove('assign', a.id, { grp, if: { empId: a.empId } });
  assign(ctx, a.date, at(kind, a.date), e, { grp });
  justOff.add(a.id); justOff.delete(nid); ui.haptic(18);
  toast(`${first(ctx, { ...a, empId: e.id })} במקום ${was}`, { kind: 'ok', ms: 7000, action: 'ביטול', onAction: () => {
    if (!store.get('assign', nid) || store.get('assign', a.id)) { toast(CHANGED); return; }
    const back = { grp: grp + '-back' };
    store.remove('assign', nid, { ...back, if: { empId: e.id } }); store.put('assign', a, back);
    if (sw) store.put('swaps', sw, back);
    justOff.delete(a.id);
  } });
  return true;
}

// ---------- the sheet ----------
// touched: a Set that gets everybody whose shifts changed here (picker.js offers to tell them)
export function openReplace(ctx, date, st0, a, { touched = new Set() } = {}) {
  const body = h('div', { class: 'm-schedule ch-rep' }), name = first(ctx, a), asked = new Set();
  let all = false, done = false, m = null;
  const before = markOf(ctx, a);
  const choose = async c => {
    if (c.mark === 'no' && !ended(date, st0) && !(await confirmDialog(`לפי האילוצים של ${firstName(c.e.name)}, המשמרת הזו לא מתאימה. לשבץ בכל זאת?`, { ok: 'לשבץ בכל זאת' }))) return;
    done = true; // from here the shift is gone from under this sheet because of us
    if (!putInstead(ctx, a, c.e)) { done = false; paint(); return; }
    touched.add(a.empId).add(c.e.id); m.close();
    const ids = unaware(ctx, date, st0, [a.empId, c.e.id]);
    if (ids.length) tell(ctx, date, ids);
  };
  const paint = () => {
    if (done) return;
    if (!ctx.store.get('assign', a.id)) { done = true; toast(CHANGED); if (m) m.close(); return; }
    const L = lineup(ctx, date, st0), st = L.st, past = ended(date, st), sw = L.D.swaps[a.id], cant = markOf(ctx, a) === 'no';
    // whoever already offered to take it comes first
    const list = past ? L.byName : L.others.slice().sort((x, y) => (sw && y.e.id === sw.toEmp) - (sw && x.e.id === sw.toEmp));
    const shown = all || past ? list : list.slice(0, 3);
    const cand = (c, i) => {
      const offered = sw && sw.toEmp === c.e.id, bad = !offered && !past && !!c.main;
      const why = past ? '' : offered ? 'יש כבר הסכמה להחליף' : c.main || (c.mark === 'prefer' ? 'משמרת מועדפת' : `${dayName(date)} פנוי`);
      return h('div', { class: 'ch-c', dataset: { emp: c.e.id } },
        h('div', { class: 'ch-c-top' }, avatar(c.e.name, c.e.color), h('div', { class: 'li-main' },
          h('div', { class: 'li-title' }, c.e.name),
          why && h('div', { class: 'ch-why ' + (bad ? 'bad' : 'good') }, why),
          h('div', { class: 'ch-load' }, c.load),
          c.note && h('div', { class: 'ch-note' }, ui.icon('note'), c.note))),
        h('div', { class: 'ch-c-acts' },
          !past && h('button', { class: 'btn ghost', onClick: () => { ask(ctx, c.e, date, st); asked.add(c.e.id); paint(); } }, asked.has(c.e.id) ? 'לשאול שוב' : 'לשאול קודם'),
          h('button', { class: 'btn ' + (bad ? 'ghost' : i || past ? '' : 'primary'), onClick: () => choose(c) }, past ? 'לרשום במקום' : 'להחליף')));
    };
    mount(body,
      h('div', { class: 'ch-strip' }, h('b', null, `${st.name} · ${dayName(date)} ${dm(date)}`), hrsEl(st)),
      sw && !past ? h('p', { class: 'ch-asked' }, 'יש בקשת החלפה פתוחה למשמרת הזו', sw.note ? h('span', { class: 'ch-note' }, ui.icon('note'), sw.note) : null) : null,
      past ? null : h('button', { class: 'ch-cant', role: 'switch', 'aria-checked': cant ? 'true' : 'false', onClick: () => { setMark(ctx, a, cant ? (before === 'no' ? '' : before) : 'no'); ui.haptic(); } },
        h('span', { class: 'grow' }, h('b', null, `ל${name} לא מסתדר לבוא`), h('small', null, 'נרשם באילוצים, ולא נציע שוב למשמרת הזו')), h('i', { class: 'ch-sw', 'aria-hidden': 'true' })),
      h('div', { class: 'sch-pk-sec' }, past ? `מי היה במקום ${name}?` : all ? 'כל הצוות' : 'הכי מתאימים'),
      list.length ? shown.map(cand) : h('p', { class: 'muted ch-none' }, 'אין כרגע עוד מישהו בצוות שאפשר לשבץ.'),
      shown.length < list.length ? h('button', { class: 'btn ghost block ch-more', onClick: () => { all = true; paint(); } }, `עוד ${plural(list.length - 3)}`) : null,
      past ? null : h('button', { class: 'ch-link', onClick: () => { done = true; touched.add(a.empId); m.close(); takeOff(ctx, a); } }, `בינתיים להוריד את ${name}, בלי מחליף`));
  };
  const off = ctx.store.on(['assign', 'employees', 'avail', 'shiftTypes', 'swaps'], paint);
  paint();
  if (!done) m = modal({ title: `במקום ${name}`, body, onClose: off }); else off();
}
const plural = n => ui.plural(n, 'אפשרות אחת', 'אפשרויות');
