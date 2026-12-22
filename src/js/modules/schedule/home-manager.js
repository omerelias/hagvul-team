// The manager's card on the home screen: what the schedule needs from them now.
import * as ui from '../../ui/index.js';
import { openAuto } from './auto.js';
import { S, buildData, getTypes, isPub, maxOf, needOf } from './data.js';
import { navThen } from './parts.js';
import { upcoming } from './time.js';

const { h, pill } = ui;

export function managerCard(ctx) {
  const types = getTypes(ctx);
  if (!types.length) {
    const first = h('div', { class: 'card framed m-schedule sch-mgrw' },
      h('div', { class: 'card-head' }, h('h3', '📅 סידור עבודה')),
      h('p', { class: 'muted' }, 'עוד לא הוגדרו משמרות. בלחיצה אחת מקימים בוקר, ערב ולילה, ומשם השיבוץ האוטומטי עושה את השאר.'),
      h('button', { class: 'btn primary', onClick: () => ctx.nav('schedule/types') }, 'להקמת משמרות'));
    first.order = 36;
    return first;
  }
  const today = ui.todayISO(), cur = ui.weekStart(), nextWs = ui.addDays(cur, 7);
  const emps = ctx.employees().filter(e => maxOf(e) > 0);
  const done = emps.filter(e => (ctx.store.get('avail', `${nextWs}_${e.id}`) || {}).submittedAt).length;
  const D = buildData(ctx, cur);
  let missing = 0, cells = 0;
  for (const d of D.days) if (d >= today) for (const st of D.types) { if (!upcoming(d, st)) continue; const m = needOf(st, d) - (D.cell[d + '|' + st.id] || []).length; if (m > 0) { missing += m; cells++; } }
  const pubCur = isPub(ctx, cur), pubNext = isPub(ctx, nextWs);
  const dow = ui.dayOfWeek(today);
  if (!missing && pubCur && (done === emps.length || pubNext)) return null;
  const goNext = dow >= 3 && !pubNext && done >= Math.ceil(emps.length * 0.6) && emps.length;
  const el = h('div', { class: 'card m-schedule sch-mgrw' },
    h('div', { class: 'card-head' }, h('h3', '📅 סידור עבודה'), pubNext ? pill('שבוע הבא פורסם', 'ok') : null),
    h('div', { class: 'sch-mgrw-rows' },
      !pubNext && emps.length ? h('button', { class: 'sch-mgrw-row', onClick: () => { S.availWs = nextWs; S.availFor = null; ctx.nav('schedule/avail'); } },
        ui.ring(emps.length ? done / emps.length : 0, `${done}/${emps.length}`, 48),
        h('div', { class: 'grow' }, h('b', `${done}/${emps.length} הגישו אילוצים`), h('div', { class: 'muted' }, `לשבוע הבא${done < emps.length ? ' · לשלוח תזכורת?' : ' · אפשר לשבץ!'}`)), h('span', { class: 'sch-chev' }, '‹')) : null,
      missing ? h('button', { class: 'sch-mgrw-row', onClick: () => { S.ws = cur; ctx.nav('schedule'); } },
        h('span', { class: 'sch-mgrw-ic bad' }, String(missing)),
        h('div', { class: 'grow' }, h('b', missing === 1 ? 'מקום אחד חסר השבוע' : `${missing} מקומות חסרים השבוע`), h('div', { class: 'muted' }, `${cells === 1 ? 'במשמרת אחת' : `ב-${cells} משמרות`} · ✨ השיבוץ האוטומטי ישלים`)), h('span', { class: 'sch-chev' }, '‹')) : null,
      !pubCur ? h('button', { class: 'sch-mgrw-row', onClick: () => { S.ws = cur; ctx.nav('schedule'); } },
        h('span', { class: 'sch-mgrw-ic warn' }, '!'),
        h('div', { class: 'grow' }, h('b', 'הסידור של השבוע עוד טיוטה'), h('div', { class: 'muted' }, 'העובדים לא רואים אותו עד הפרסום')), h('span', { class: 'sch-chev' }, '‹')) : null,
      goNext ? h('button', { class: 'btn gold block sch-mgrw-go', onClick: ev => { ev.stopPropagation(); S.ws = nextWs; navThen(ctx, 'schedule', () => openAuto(ctx, nextWs)); } }, '✨ לשבץ את שבוע הבא') : null));
  // something to do (holes, a draft week, next week ready to fill) stays above the home fold; a plain status waits below
  el.order = missing || !pubCur || goNext ? 36 : 44;
  return el;
}
