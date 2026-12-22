// The kinds of shifts (morning, evening, night...): the day as one picture, a row for each kind, and whether the team is
// big enough for all of it. Managers only. The form is in kind-form.js.
import * as ui from '../../ui/index.js';
import { getTypes, maxOf, needOf } from './data.js';
import { anyDay, clock, dayOf, dayRow, drawBar, gapText, needOn, overText, usual, usualAt } from './daybar.js';
import { editType } from './kind-form.js';
import { afterSave, hits, impactText } from './kind-save.js';
import { firstDay, saveKind } from './kinds.js';
import { shiftIcon, withC } from './parts.js';
import { at, dm, durH, fmtH, hoursIn, hoursText, plural, toMin } from './time.js';

export { editType };
const { h, mount, toast, empty, confirmDialog } = ui;

const WEEK = [0, 1, 2, 3, 4, 5, 6];
const DEFAULT_TYPES = [
  { id: 'sht-morning', name: 'בוקר', start: '06:00', end: '14:00', color: '#b07a2a', need: [3, 3, 3, 3, 3, 4, 3], jobs: [], order: 1 },
  { id: 'sht-evening', name: 'ערב', start: '14:00', end: '22:00', color: '#3f6a75', need: [2, 2, 2, 3, 3, 3, 4], jobs: [], order: 2 },
  { id: 'sht-night', name: 'לילה', start: '22:00', end: '03:00', color: '#4e5a8a', need: [2, 2, 2, 3, 4, 4, 4], jobs: [], order: 3 },
];
let picked = null; // the day in the picture; it stays while the screen is drawn again

export function createDefaults(ctx) {
  for (const t of DEFAULT_TYPES) if (!ctx.store.get('shiftTypes', t.id)) ctx.store.put('shiftTypes', t);
  toast('בוקר, ערב ולילה מוכנים. אפשר לשבץ', { kind: 'ok' });
}

// "צריך 3 · בשישי 4", "צריך 2 · ד׳-ו׳ 3 · בשבת אין"
function needText(st) {
  const n = WEEK.map(d => needOn(st, d)), count = v => n.filter(x => x === v).length;
  const main = n.reduce((a, b) => (count(b) > count(a) ? b : a)), runs = [];
  n.forEach((v, d) => { const r = runs[runs.length - 1]; if (v === main) return; if (r && r.v === v && r.to === d - 1) r.to = d; else runs.push({ v, from: d, to: d }); });
  if (!main && !runs.length) return 'עוד לא נקבע כמה צריך';
  const days = r => (r.from === r.to ? 'ב' + ui.DAYS[r.from] : `${ui.DAYS_SHORT[r.from]}-${ui.DAYS_SHORT[r.to]}`);
if (!main) return runs.length === 1 ? `צריך ${runs[0].v}, רק ${days(runs[0])}` : `רק ${runs.map(r => `${days(r)} ${r.v}`).join(' · ')}`;
  return [`צריך ${main}`, ...runs.map(r => `${days(r)} ${r.v || 'אין'}`)].join(' · ');
}

// The kind before the gap stays until it is over. When several days have this gap, all of them at once; days that don't have it
// keep the hours they had.
function gapFix(types, gap, d) {
  const st = types.find(t => t.id === gap.before.id), base = usual(st), end = clock(gap.e), old = usualAt(st, d);
  const plain = WEEK.filter(x => needOn(st, x) && !base['h' + x]);
  const same = plain.filter(x => dayOf(types, x).gaps.some(g => g.s === gap.s && g.e === gap.e && g.before.id === st.id));
  if (!same.includes(d) || same.length === 1 && plain.length > 1) return { st, end, patch: { ['h' + d]: `${old.start}-${end}` }, label: `להאריך את ${st.name} ב${ui.DAYS[d]} עד ${end}` };
  return { st, end, patch: { end, ...Object.fromEntries(plain.filter(x => !same.includes(x)).map(x => ['h' + x, `${old.start}-${old.end}`])) }, label: `להאריך את ${st.name} עד ${end}` };
}
async function runFix(ctx, { st, end, patch, label }) {
  const list = hits(ctx, st.id, patch), was = ctx.store.get('shiftTypes', st.id);
  if (list.length && !(await confirmDialog(`${impactText(ctx, list)}.`, { title: label + '?', ok: 'להאריך' }))) return;
  const saved = saveKind(ctx, st.id, patch);
  if (!saved) { toast('המשמרת הזו נמחקה בינתיים', { kind: 'warn' }); return; }
  const undo = () => { // only if nobody touched it since
    if ((ctx.store.get('shiftTypes', st.id) || {}).since !== saved.since) return;
    ctx.store.update('shiftTypes', st.id, { ...Object.fromEntries(Object.keys(patch).map(k => [k, was[k] || ''])), was: was.was || null, since: was.since || '' });
  };
  afterSave(ctx, list, `${st.name} עד ${end}`, { action: 'ביטול', onAction: undo, ms: 7000 });
}

function dayCard(ctx, types) {
  const body = h('div');
  if (picked == null) picked = ui.dayOfWeek(ui.todayISO());
  const days = WEEK.map(d => dayOf(types, d));
  const paint = () => {
    const day = days[picked];
    mount(body,
      dayRow(d => ({ mark: !!(days[d] && days[d].gaps.length), say: !days[d] ? 'אין משמרות' : days[d].gaps.length ? 'יש שעות בלי אף אחד' : '' }), picked, d => { picked = d; paint(); ui.haptic(6); }),
      !day ? h('div', { class: 'kinds-closed' }, `ב${ui.DAYS[picked]} לא צריך אף אחד`) : [drawBar(day),
        h('div', { class: 'kinds-notes' },
          day.gaps.map(g => { const fix = gapFix(types, g, picked); return h('div', { class: 'kinds-gap' }, h('b', gapText(g)), h('button', { class: 'btn', onClick: () => runFix(ctx, fix) }, fix.label)); }),
          !day.gaps.length && h('p', { class: 'kinds-fine' }, ui.icon('check'), 'אין שעות ריקות' + (day.to - day.from < 1440 ? `, מ-${clock(day.from)} עד ${clock(day.to)}` : '')),
          day.overs.map(o => h('p', { class: 'kinds-over' }, overText(o))))]);
  };
  paint();
  return h('div', { class: 'card kinds-day-card' }, h('h3', 'היום במאפייה'), body);
}

function kindRow(ctx, st0) {
  const st = usual(st0), all = WEEK.map(anyDay), on = all.filter(d => needOf(st, d)), days = on.length ? on : all;
  const hrs = hoursIn(st, days), today = ui.todayISO(), first = firstDay(st0);
  // new hours that wait for a later day, and single days ahead with their own
  const later = (st0.was || []).filter(x => x.until >= first).pop(), once = Object.keys(st0).filter(k => k.startsWith('on_') && st0[k] && k.slice(3) >= today).map(k => k.slice(3)).sort();
  return withC(h('button', { class: 'sch-type kinds-row', dataset: { kind: st0.id }, onClick: () => editType(ctx, st0) },
    h('span', { class: 'kinds-e' }, shiftIcon(st0)),
    h('span', { class: 'kinds-main' },
      h('span', { class: 'kinds-top' }, h('b', { class: 'kinds-name' }, st0.name), h('span', { class: 'muted' }, `${fmtH(durH(hrs[0].st))} שעות`)),
      h('span', { class: 'kinds-hrs' }, hoursText(st, days).split(' · ').map((t, i) => [i ? ' · ' : null, h('span', t)])),
      h('span', { class: 'kinds-need' }, needText(st)),
      (st0.jobs || []).length ? h('span', { class: 'kinds-need' }, `תפקיד: ${st0.jobs.join(' או ')}`) : null,
      later ? h('span', { class: 'kinds-soon' }, `השעות האלה מ-${dm(ui.addDays(later.until, 1))}, עד אז ${later.start}-${later.end}`) : null,
      once.length ? h('span', { class: 'kinds-soon' }, `חד פעמי: ${once.slice(0, 2).map(d => { const x = at(st0, d); return `${ui.DAYS[ui.dayOfWeek(d)]} ${dm(d)} ${x.start}-${x.end}`; }).join(', ')}${once.length > 2 ? ` ועוד ${once.length - 2}` : ''}`) : null),
    h('span', { class: 'kinds-edit' }, 'עריכה')), st0.color);
}

// "הסידור צריך 62 משמרות בשבוע, בערך 11 אנשים. בצוות יש 3"
function teamCard(ctx, types) {
  const total = types.reduce((s, t) => s + WEEK.reduce((x, d) => x + needOn(t, d), 0), 0);
  if (!total) return null;
  const team = ctx.employees().filter(e => maxOf(e) > 0), can = team.reduce((s, e) => s + Math.min(7, maxOf(e)), 0), one = maxOf({});
  const short = total - can, want = team.length + Math.ceil(short / one), needs = `הסידור צריך ${plural(total, 'משמרת אחת', 'משמרות')} בשבוע`;
  if (short <= 0) return h('p', { class: 'kinds-team ok' }, `${needs}. בצוות ${team.length === 1 ? 'יש אדם אחד' : `יש ${team.length} אנשים`}, וזה אמור להספיק.`);
  return h('div', { class: 'card kinds-team' }, h('p', `${needs}, בערך `, h('b', want === 1 ? 'אדם אחד' : `${want} אנשים`), '. בצוות ', h('b', team.length ? `יש ${team.length}` : 'עוד אין אף אחד'), '.'),
    h('button', { class: 'btn gold', onClick: () => (ctx.addTeam ? ctx.addTeam() : ctx.editEmployee(null)) }, '+ להוסיף אנשים'));
}

export function viewTypes(el, ctx) {
  const types = getTypes(ctx).sort((a, b) => toMin(a.start) - toMin(b.start));
  if (!types.length) {
    el.append(empty('clock', 'עוד אין משמרות. רוב המאפיות מתחילות עם בוקר, ערב ולילה:', h('div', { class: 'sch-empty-acts' },
      h('button', { class: 'btn primary big', onClick: () => createDefaults(ctx) }, 'בוקר · ערב · לילה'),
      h('button', { class: 'btn ghost', onClick: () => editType(ctx, null) }, 'משמרת בהתאמה אישית'))));
    return;
  }
  el.append(dayCard(ctx, types), h('div', { class: 'card kinds-list' }, types.map(st => kindRow(ctx, st))), h('button', { class: 'btn ghost block kinds-new', onClick: () => editType(ctx, null) }, '+ משמרת חדשה'));
  const team = teamCard(ctx, types); if (team) el.append(team);
}
