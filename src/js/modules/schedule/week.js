// The "סידור" tab: which week, how it stands and what to do about it (one line), and the week itself in one of four views:
// my shifts (mine.js), one day (week-day.js), the whole table (week-grid.js), by person (week-people.js).
import * as ui from '../../ui/index.js';
import { openAuto } from './auto.js';
import { S, buildData, isPub, weekDoc } from './data.js';
import { weekStatus } from './knows.js';
import { viewMine } from './mine.js';
import { weekNav } from './parts.js';
import { openPersonal } from './personal.js';
import { bakeryToday } from './time.js';
import { createDefaults, editType } from './types.js';
import { openMore, openPublish } from './week-actions.js';
import { dayView } from './week-day.js';
import { gridView, holes, missText, shortNames } from './week-grid.js';
import { peopleView } from './week-people.js';

const { h, empty, plural } = ui;

export function viewWeek(el, ctx, paint) {
  const mgr = ctx.isManager();
  const ws = S.ws, D = buildData(ctx, ws), wk = weekDoc(ctx, ws) || {}, pub = !!wk.published;
  const go = n => { S.ws = ui.addDays(S.ws, 7 * n); S.swipe = n; S.gridX = null; paint(); };
  const toToday = () => { const t = bakeryToday(); S.ws = ui.weekStart(t); S.day = ui.dayOfWeek(t); S.gridX = null; paint(); };
  el.append(weekNav(ws, null, () => go(-1), () => go(1), toToday));

  if (!D.types.length) {
    el.append(mgr
      ? empty('🕰️', 'עוד אין משמרות מוגדרות. נתחיל מהבסיס?', h('div', { class: 'sch-empty-acts' },
        h('button', { class: 'btn primary big', onClick: () => createDefaults(ctx) }, '☀️ בוקר · 🌇 ערב · 🌙 לילה'),
        h('button', { class: 'btn ghost', onClick: () => editType(ctx, null) }, 'משמרת בהתאמה אישית')))
      : empty('🕰️', 'המשמרות עוד לא הוגדרו. בקרוב הסידור יופיע כאן!'));
    return;
  }
  if (!mgr && !pub) {
    const nextPub = isPub(ctx, ui.addDays(ws, 7));
    el.append(h('div', { class: 'card framed sch-oven' },
      h('div', { class: 'sch-oven-emoji' }, '🔥'),
      h('h3', 'הסידור עוד לא פורסם'),
      h('p', { class: 'muted' }, 'הוא עוד בתנור. ברגע שיצא, הוא יופיע כאן ותקבלו הודעה.'),
      h('div', { class: 'row wrap sch-oven-acts' },
        h('button', { class: 'btn primary', onClick: () => ctx.nav('schedule/avail') }, '✋ להגשת אילוצים'),
        nextPub ? h('button', { class: 'btn ghost', onClick: () => go(1) }, 'לשבוע הבא ›') : null)));
    return;
  }

  if (mgr) el.append(statusLine(ctx, D, pub));
  if (wk.note) el.append(h('div', { class: 'sch-banner note wk-note' }, h('span', { 'aria-hidden': 'true' }, '📝'), h('span', wk.note)));
  const views = viewsFor(ctx, D), view = views.some(v => v[0] === S.view) ? S.view : views[mgr ? 1 : 0][0];
  el.append(h('div', { class: 'wk-bar' },
    h('div', { class: 'wk-seg', role: 'tablist', 'aria-label': 'תצוגה' }, views.map(([id, label]) => h('button', {
      class: id === view ? 'on' : '', role: 'tab', 'aria-selected': id === view ? 'true' : 'false', dataset: { view: id },
      onClick: () => { S.view = id; localStorage.setItem('hg:sch:view', id); paint(); },
    }, label))),
    mgr ? h('button', { class: 'sch-more wk-more', 'aria-label': 'עוד פעולות', onClick: () => openMore(ctx, ws, paint) }, '⋯') : null));

  // a week that was just turned to slides in from its side (the day view does it for its own list)
  const box = h('div', { class: 'wk-view wk-v-' + view + (view !== 'day' && S.swipe ? (S.swipe > 0 ? ' in-next' : ' in-prev') : '') });
  el.append(box);
  if (view === 'mine') viewMine(box, ctx, paint);
  else box.append(view === 'grid' ? gridView(ctx, D, paint) : view === 'people' ? peopleView(ctx, D) : dayView(ctx, D, paint));
  S.swipe = 0;
}

// what can be looked at. A manager's own shifts are offered when there are any (and stay while they are what is shown)
function viewsFor(ctx, D) {
  const me = (ctx.me() || {}).id, mine = ['mine', 'שלי'], both = [['day', 'יום'], ['grid', 'שבוע']];
  if (!ctx.isManager()) return [mine, ...both];
  return [...both, ['people', 'עובדים'], ...(S.view === 'mine' || D.week.some(a => a.empId === me) ? [mine] : [])];
}

const andList = l => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} ו${l[l.length - 1]}`);
// "השתנה לאבי, לנועה ולעוד 3": who has to hear, by name
function changedText(rows, names) {
  const who = rows.map(r => 'ל' + (names[r.e.id] || r.e.name));
  return 'השתנה ' + andList(who.length > 3 ? [...who.slice(0, 2), `לעוד ${who.length - 2}`] : who);
}

// Where the week stands, and the one thing to do next.
function statusLine(ctx, D, pub) {
  const ws = D.ws, s = weekStatus(ctx, ws);
  const miss = D.days.reduce((n, d) => n + D.types.reduce((m, st) => m + holes(D, d, st), 0), 0);
  const past = s.over || ui.addDays(ws, 6) < ui.todayISO();
  const btn = (label, kind, onClick) => h('button', { class: 'btn ' + kind, onClick }, label);
  const auto = miss ? btn('✨ שיבוץ אוטומטי', 'gold wk-auto', () => openAuto(ctx, ws)) : null;
  const heard = `${s.heard} מתוך ${s.total} יודעים`;
  let st, title, sub = '', act = null, below = null;
  if (past) { st = 'over'; title = pub ? 'פורסם' : 'לא פורסם'; }
  else if (!pub) {
    st = 'draft'; title = 'טיוטה';
    sub = !D.week.length ? 'השבוע עוד ריק' : miss ? missText(miss) : 'הצוות עוד לא רואה את השבוע הזה';
    act = [auto, D.week.length ? btn('פרסום', 'primary', () => openPublish(ctx, ws)) : null];
  } else if (s.changed.length) {
    const moved = s.changed.filter(r => r.state === 'changed');
    st = 'changed'; title = moved.length ? changedText(moved, shortNames(D)) : 'ההערה לשבוע חדשה'; sub = heard; below = auto;
    act = btn('לעדכן', 'wa', () => openPersonal(ctx, ws, { only: s.changed.map(r => r.e.id) }));
  } else if (s.waiting.length) {
    st = 'waiting'; title = 'פורסם'; below = auto;
    sub = s.heard ? heard : `נשאר לשלוח ${plural(s.total, 'הודעה אחת', 'הודעות')}`;
    act = btn(s.heard ? 'להמשיך לשלוח' : 'לשלוח לצוות', 'wa', () => openPersonal(ctx, ws));
  } else {
    st = 'known'; title = s.total ? '✓ כולם יודעים' : 'פורסם'; sub = miss ? missText(miss) : ''; act = auto;
  }
  return h('div', { class: 'wk-stat ' + st },
    h('div', { class: 'wk-stat-t' }, h('b', title), sub ? h('span', sub) : null), act,
    below ? h('div', { class: 'wk-stat-below' }, h('span', missText(miss)), below) : null);
}
