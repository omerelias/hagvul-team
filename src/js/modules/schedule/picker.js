// One shift, for a manager: who is in, who could be, and one tap to add. Someone who is in can be replaced or taken off.
import * as ui from '../../ui/index.js';
import { assign, needOf } from './data.js';
import { NONE, ask, dayName, ended, justOff, lineup } from './fit.js';
import { markOf, weekShifts } from './knows.js';
import { openShiftSheet } from './one-shift.js';
import { hrsEl, withC } from './parts.js';
import { openReplace, takeOff, tell, unaware } from './replace.js';
import { editType } from './types.js';
import { dm, durH, firstName, fmtH, interval, shiftEmoji, upcoming } from './time.js';

const { h, mount, toast, modal, confirmDialog, avatar, empty, pill } = ui;

export function openPicker(ctx, date, st0) {
  const body = h('div', { class: 'm-schedule sch-picker' }), meId = (ctx.me() || {}).id;
  const kind = () => ctx.store.get('shiftTypes', st0.id);
  // whose shifts are really different because of what was done here (not undone since): they may have to hear about it
  const marks = () => { const all = weekShifts(ctx, ui.weekStart(date)); return id => markOf(all[id]); };
  const touched = new Set(), before = marks();
  const toTell = () => { const now = marks(); return unaware(ctx, date, st0, [...touched].filter(id => now(id) !== before(id))); };
  const tellBtn = h('button', { class: 'btn wa', hidden: true, onClick: () => tell(ctx, date, toTell()) });
  let openId = null, full = false;

  const add = async c => {
    const past = ended(date, st0), n = firstName(c.e.name);
    if (!past && c.mark === 'no' && !(await confirmDialog(`לפי האילוצים של ${n}, המשמרת הזו לא מתאימה. לשבץ בכל זאת?`, { ok: 'לשבץ בכל זאת' }))) return;
    if (!kind()) { toast('המשמרת הזו נמחקה בינתיים', { kind: 'warn' }); return; }
    touched.add(c.e.id);
    const a = assign(ctx, date, lineup(ctx, date, kind()).st, c.e);
    justOff.delete(a.id); ui.haptic(12);
    const other = c.issues.find(i => i.k !== 'no');
    if (!past && other) toast(`${n} במשמרת. שימו לב: ${c.why[c.mark === 'no' ? 1 : 0]}`, { kind: 'warn', ms: 6000, action: 'ביטול', onAction: () => { if (ctx.store.get('assign', a.id)) ctx.store.remove('assign', a.id); } });
  };
  const words = (c, past) => {
    const why = past ? (c.issues.some(i => i.k === 'day') ? c.why.find(w => /באותו יום/.test(w)) : '') : c.main;
    return [
      why ? h('div', { class: 'ch-why' + (past ? '' : ' bad') }, why) : !past && !c.assigned && c.mark === 'prefer' ? h('div', { class: 'ch-why good' }, '🟢 משמרת מועדפת') : null,
      why === NONE ? null : h('div', { class: 'ch-load' }, c.load),
      c.note && !past ? h('div', { class: 'ch-note' }, '📝 ', c.note) : null];
  };
  const title = c => h('div', { class: 'li-title' }, c.e.name, c.e.id === meId ? h('small', { class: 'sch-you' }, ' (אני)') : null, c.gone ? h('small', { class: 'sch-gone-tag' }, ' · כבר לא בצוות') : null);

  const insideRow = ({ a, c }, sw, past) => {
    const on = openId === a.empId, n = firstName(c.e.name);
    return h('div', { class: 'ch-in' + (on ? ' open' : ''), dataset: { emp: a.empId } },
      h('button', { class: 'sch-cand on', 'aria-expanded': on ? 'true' : 'false', onClick: () => { openId = on ? null : a.empId; paint(); } },
        avatar(c.e.name, c.e.color), h('div', { class: 'li-main' }, title(c), words(c, past), sw && !past ? pill('🔁 יש בקשת החלפה', 'warn') : null),
        h('span', { class: 'ch-chev', 'aria-hidden': 'true' }, '⌄')),
      on && h('div', { class: 'ch-acts' },
        h('button', { class: 'ch-big', onClick: () => { openId = null; paint(); openReplace(ctx, date, st0, a, { touched }); } }, h('span', { 'aria-hidden': 'true' }, '🔁'), h('b', 'להחליף'), h('small', past ? 'מישהו אחר היה במקום' : `מישהו אחר במקום ${n}`)),
        h('button', { class: 'ch-big', onClick: () => { openId = null; touched.add(a.empId); takeOff(ctx, a); paint(); } }, h('span', { 'aria-hidden': 'true' }, '➖'), h('b', 'להוריד'), h('small', past ? 'השעות ירדו מהחישוב' : 'המקום יתפנה')),
        a.empId === meId && upcoming(date, st0) ? h('button', { class: 'ch-link', onClick: () => { m.close(); openShiftSheet(ctx, date, st0); } }, 'או לבקש מהצוות שמישהו יחליף אותי') : null));
  };
  const candRow = (c, past) => h('div', { class: 'ch-row', dataset: { emp: c.e.id } },
    h('button', { class: 'sch-cand' + (c.ok || past ? '' : ' blocked'), 'aria-label': `לשבץ את ${c.e.name}`, onClick: () => add(c) },
      avatar(c.e.name, c.e.color), h('div', { class: 'li-main' }, title(c), words(c, past)), h('span', { class: 'sch-tg', 'aria-hidden': 'true' }, '+')),
    full && !past ? h('div', { class: 'ch-full' }, c.more.map(t => h('div', null, t)),
      c.e.id !== meId ? h('button', { class: 'btn ghost', onClick: () => ask(ctx, c.e, date, lineup(ctx, date, st0).st, { place: true }) }, '💬 לשאול קודם') : null) : null);

  const paint = () => {
    const { D, st, inside, free, rest, byName } = lineup(ctx, date, st0);
    const past = ended(date, st), now = Date.now(), live = !past && interval(date, st)[0] <= now;
    const n = needOf(st, date), have = inside.filter(x => !x.c.gone).length, miss = n - have;
    const sec = (t, extra) => h('div', { class: 'sch-pk-sec ch-sec' }, h('span', t), extra || null);
    const more = h('button', { class: 'ch-fullb', 'aria-pressed': full ? 'true' : 'false', onClick: () => { full = !full; paint(); } }, full ? 'פחות פרטים' : 'עוד פרטים');
    const fill = () => { const L = lineup(ctx, date, st0); for (const c of L.free.slice(0, Math.max(0, needOf(L.st, date) - L.inside.filter(x => !x.c.gone).length))) { touched.add(c.e.id); assign(ctx, date, L.st, c.e); } ui.haptic(18); };
    mount(body,
      withC(h('div', { class: 'ch-head' },
        h('div', { class: 'ch-head-t' }, h('div', { class: 'ch-hrs' }, hrsEl(st)), h('div', { class: 'ch-dur' }, `${fmtH(durH(st))} שעות`, live ? h('span', { class: 'sch-live' }, 'עכשיו') : null)),
        kind() ? h('button', { class: 'btn ghost ch-edit', onClick: () => { m.close(); editType(ctx, kind(), { date }); } }, '✏️ שעות') : null), st.color),
      past ? h('p', { class: 'ch-past' }, 'המשמרת הסתיימה. אפשר לתקן כאן מי באמת היה, וזה מתעדכן בחישוב השעות.')
        : h('div', { class: 'ch-count' }, h('b', null, n ? `${have} מתוך ${n}` : plural(have)),
          h('div', { class: 'sch-segbar', 'aria-hidden': 'true' }, Array.from({ length: Math.min(12, Math.max(n, have)) }, (_, i) => h('i', { class: i < have ? (i < n ? 'f' : 'x') : '' }))),
          n || have ? h('span', { class: 'ch-state ' + (miss > 0 ? 'miss' : 'full') }, miss > 0 ? ui.plural(miss, 'חסר עוד אחד', 'חסרים').replace(/^(\d+) חסרים$/, 'חסרים עוד $1') : miss ? `${-miss} מעל המתוכנן` : 'מלא ✓') : null),
      sec(past ? 'מי היה' : 'במשמרת'),
      inside.length ? inside.map(x => insideRow(x, D.swaps[x.a.id], past)) : h('p', { class: 'muted ch-none' }, past ? 'לא רשום אף אחד.' : 'עוד אין כאן אף אחד. לחיצה על שם מוסיפה.'),
      past ? (byName.length ? [sec('להוסיף מי שהיה ולא רשום'), byName.map(c => candRow(c, true))] : null) : [
        free.length ? [sec(`פנויים ב${dayName(date)}`, more), miss > 1 && free.length > 1 ? h('button', { class: 'btn gold block ch-fill', onClick: fill }, `✨ לשבץ את ${Math.min(miss, free.length)} הראשונים`) : null, free.map(c => candRow(c))] : null,
        rest.length ? [sec('אפשר, אבל', free.length ? null : more), rest.map(c => candRow(c))] : null],
      !D.emps.length ? empty('👥', 'עוד אין אנשים בצוות.') : null,
      h('button', { class: 'ch-link', onClick: () => { if (ctx.addTeam) ctx.addTeam(); else ctx.editEmployee(null); } }, '+ להוסיף לצוות'));
    const ids = toTell();
    tellBtn.hidden = !ids.length;
    tellBtn.textContent = ids.length === 1 ? `לעדכן את ${firstName(D.eById[ids[0]].name)}` : `לעדכן ${ids.length} אנשים`;
  };
  const off = ctx.store.on(['assign', 'employees', 'avail', 'shiftTypes', 'swaps', 'weeks'], paint);
  paint();
  const m = modal({ title: `${shiftEmoji(st0)} ${st0.name} · ${dayName(date)} ${dm(date)}`, body, onClose: off, actions: [{ label: 'סיום', kind: 'primary' }] });
  m.el.querySelector('.modal-actions').prepend(tellBtn); // beside "done", so its coming and going moves nothing
}
const plural = n => (n ? ui.plural(n, 'אחד במשמרת', 'במשמרת') : 'לא תוכננה משמרת ביום הזה');
