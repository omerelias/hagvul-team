// The kinds of shifts (morning, evening, night...): hours, colour, how many people on each day. Managers only.
import * as ui from '../../ui/index.js';
import { PALETTE, getTypes, needOf, unassign } from './data.js';
import { saveKind } from './kinds.js';
import { hrsEl, withC } from './parts.js';
import { durH, fmtH, isNight, shiftEmoji, toMin, upcoming } from './time.js';

const { h, mount, toast, modal, confirmDialog, empty } = ui;

const JOBS = ['אופה', 'בצקים', 'קופה', 'דלפק', 'ניקיון', 'משלוחים', 'אחראי משמרת'];
const DEFAULT_TYPES = [
  { id: 'sht-morning', name: 'בוקר', start: '06:00', end: '14:00', color: '#b07a2a', need: [3, 3, 3, 3, 3, 4, 3], jobs: [], order: 1 },
  { id: 'sht-evening', name: 'ערב', start: '14:00', end: '22:00', color: '#3f6a75', need: [2, 2, 2, 3, 3, 3, 4], jobs: [], order: 2 },
  { id: 'sht-night', name: 'לילה', start: '22:00', end: '03:00', color: '#4e5a8a', need: [2, 2, 2, 3, 4, 4, 4], jobs: [], order: 3 },
];

export function createDefaults(ctx) {
  for (const t of DEFAULT_TYPES) if (!ctx.store.get('shiftTypes', t.id)) ctx.store.put('shiftTypes', t);
  toast('בוקר, ערב ולילה מוכנים 🥖 אפשר לשבץ', { kind: 'ok' });
}
export function editType(ctx, st) {
  const isNew = !st;
  if (st) st = st.base || st;
  st = st || { name: '', start: '06:00', end: '14:00', color: PALETTE[getTypes(ctx).length % PALETTE.length], need: [2, 2, 2, 2, 2, 2, 2], jobs: [], order: getTypes(ctx).length + 1 };
  const f = ui.form([
    { key: 'name', label: 'שם המשמרת', value: st.name, required: true, autofocus: isNew, placeholder: 'למשל: בוקר, לילה, בצקים' },
    { key: 'start', label: 'התחלה', type: 'time', value: st.start, half: true, dir: 'ltr' },
    { key: 'end', label: 'סיום', type: 'time', value: st.end, half: true, dir: 'ltr', hint: 'סיום לפני ההתחלה = נגמר אחרי חצות' },
  ]);
  f.inputs.name.input.maxLength = 24;
  let color = st.color || PALETTE[0];
  const sw = h('div', { class: 'sch-swatches' });
  const paintSw = () => mount(sw, PALETTE.map(c => withC(h('button', { type: 'button', class: 'sch-sw' + (c === color ? ' on' : ''), 'aria-label': c, onClick: () => { color = c; paintSw(); } }), c)));
  paintSw();
  const needIns = ui.DAYS_SHORT.map((d, i) => h('input', { type: 'text', inputmode: 'numeric', class: 'sch-need-in', value: String((st.need || [])[i] ?? 0), 'aria-label': `כמה צריך ביום ${ui.DAYS[i]}` }));
  const jobs = new Set(st.jobs || []);
  const jobEl = h('div', { class: 'chips-pick' }, JOBS.map(j => h('button', { type: 'button', class: 'chip' + (jobs.has(j) ? ' on' : ''), onClick: ev => { jobs.has(j) ? jobs.delete(j) : jobs.add(j); ev.currentTarget.classList.toggle('on'); } }, j)));
  const body = h('div', { class: 'm-schedule sch-type-form' }, f.el,
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'צבע'), sw),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'כמה אנשים צריך בכל יום'),
      h('div', { class: 'sch-need-grid' }, ui.DAYS_SHORT.map((d, i) => h('label', { class: 'sch-need-cell' }, h('span', d), needIns[i])))),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'תפקיד נדרש (לא חובה)'), jobEl, h('small', { class: 'hint' }, 'אם מסמנים, השיבוץ האוטומטי יבחר רק מי שיש לו/ה אחד מהתפקידים')));
  const actions = [{ label: 'ביטול', kind: 'ghost' }, {
    label: 'שמירה', kind: 'primary', onClick: () => {
      if (!f.validate()) return false;
      const v = f.values();
      if (!/^\d{1,2}:\d{2}$/.test(v.start) || !/^\d{1,2}:\d{2}$/.test(v.end)) { toast('שעה לא תקינה', { kind: 'warn' }); return false; }
      if (toMin(v.start) === toMin(v.end)) { toast('ההתחלה והסיום באותה שעה. משמרת של 24 שעות? 🙂', { kind: 'warn' }); return false; }
      const need = needIns.map(i => Math.max(0, Math.min(30, parseInt(i.value, 10) || 0)));
      const doc = { name: v.name, start: v.start.padStart(5, '0'), end: v.end.padStart(5, '0'), color, need, jobs: [...jobs] };
      if (isNew) ctx.store.put('shiftTypes', { ...st, ...doc, since: new Date().toISOString() });
      // only what was changed here: a colleague may have changed the rest meanwhile
      else if (!saveKind(ctx, st.id, ui.changedFields(st, doc))) { toast('המשמרת הזו נמחקה בינתיים', { kind: 'warn' }); return; }
      toast(isNew ? 'משמרת חדשה נוספה ✓' : 'נשמר ✓', { kind: 'ok' });
    },
  }];
  if (!isNew) actions.unshift({ label: 'מחיקה', kind: 'danger ghost', onClick: async () => { await deleteType(ctx, st); } });
  modal({ title: isNew ? 'משמרת חדשה' : `עריכת ${st.name}`, body, actions });
}
async function deleteType(ctx, st) {
  const fut = ctx.store.list('assign').filter(a => a.shiftId === st.id && upcoming(a.date, st)); // one that began is history: it stays in the hours
  const ok = await confirmDialog(`למחוק את משמרת "${st.name}"?${fut.length ? fut.length === 1 ? ' שיבוץ עתידי אחד יימחק איתה.' : ` ${fut.length} שיבוצים עתידיים יימחקו איתה.` : ''} ההיסטוריה נשמרת בשעות.`, { danger: true, ok: 'מחיקה' });
  if (!ok) return;
  fut.forEach(a => unassign(ctx, a));
  ctx.store.remove('shiftTypes', st.id);
  toast('נמחק');
}
function moveType(ctx, types, i, dir) {
  const j = i + dir;
  if (j < 0 || j >= types.length) return;
  const arr = types.slice();
  [arr[i], arr[j]] = [arr[j], arr[i]];
  arr.forEach((t, k) => { if (t.order !== k + 1) ctx.store.update('shiftTypes', t.id, { order: k + 1 }); });
  ui.haptic(8);
}

export function viewTypes(el, ctx) {
  const types = getTypes(ctx);
  if (!types.length) {
    el.append(empty('🕰️', 'עוד אין משמרות. רוב המאפיות מתחילות עם בוקר, ערב ולילה:', h('div', { class: 'sch-empty-acts' },
      h('button', { class: 'btn primary big', onClick: () => createDefaults(ctx) }, '☀️ בוקר · 🌇 ערב · 🌙 לילה'),
      h('button', { class: 'btn ghost', onClick: () => editType(ctx, null) }, 'משמרת בהתאמה אישית'))));
    return;
  }
  el.append(h('p', { class: 'muted sch-types-help' }, 'לחיצה על "עריכה" משנה שם, שעות, צבע וכמה אנשים צריך בכל יום. אפשר גם להוסיף ולמחוק. השיבוץ האוטומטי עובד לפי זה.'));
  types.forEach((st, i) => el.append(withC(h('div', { class: 'card sch-type' },
    h('div', { class: 'sch-shift-top' },
      h('div', { class: 'sch-emoji' }, shiftEmoji(st)),
      h('div', { class: 'grow' }, h('div', { class: 'sch-shift-name' }, st.name), h('div', { class: 'sch-shift-sub' }, hrsEl(st), h('span', { class: 'muted' }, ` · ${fmtH(durH(st))} שע׳${isNight(st) ? ' · משמרת לילה' : ''}`))),
      h('div', { class: 'sch-type-ord' },
        h('button', { class: 'icon-btn', 'aria-label': 'למעלה', disabled: i === 0, onClick: () => moveType(ctx, types, i, -1) }, '▲'),
        h('button', { class: 'icon-btn', 'aria-label': 'למטה', disabled: i === types.length - 1, onClick: () => moveType(ctx, types, i, 1) }, '▼'))),
    h('div', { class: 'sch-type-need' }, ui.DAYS_SHORT.map((d, k) => h('div', { class: 'sch-type-nd' + (needOf(st, ui.addDays(ui.weekStart(), k)) ? '' : ' zero') }, h('span', d), h('b', null, String(Math.round(Number((st.need || [])[k]) || 0)))))),
    (st.jobs || []).length ? h('div', { class: 'chips sch-type-jobs' }, st.jobs.map(j => h('span', { class: 'chip' }, j))) : null,
    h('button', { class: 'btn ghost sm sch-type-edit', onClick: () => editType(ctx, st) }, '✏️ עריכה')), st.color)));
  el.append(h('button', { class: 'btn primary block', onClick: () => editType(ctx, null) }, '+ משמרת חדשה'));
}
