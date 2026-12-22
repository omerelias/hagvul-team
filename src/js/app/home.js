// The home screen.
import store from '../core/store.js';
import * as ui from '../ui/index.js';
import { MODULE_IDS, modules, me, isManager, employees } from './context.js';
import { NAV, wheat } from './shell.js';
import { addTeam } from './team-add.js';
const { h, mount, avatar, empty } = ui;

// One look tells the story of the shift: a warm hero (who is in the bakery right now, what is waiting),
// big shortcuts, then the modules' cards - urgent first, the calm ones folded away when it gets busy.
const PULSE = {
  orders: { emoji: '🧺', label: 'ברשימה' },
  safety: { emoji: '🧼', label: 'לטיפול' },
  board: { emoji: '💬', label: 'חדשות' },
  schedule: { emoji: '🔁', label: 'החלפות' },
};
const URGENT_ORDER = 10, CALM_ORDER = 40, CALM_FOLD_AT = 6;
let homeFoldOpen = false;

function nowShift(ctx) {
  const sch = modules.schedule;
  if (!sch || !sch.shiftsOn) return null;
  const now = Date.now(), today = ui.todayISO();
  const at = (d, hm) => { const [H, M] = String(hm || '0:0').split(':').map(Number); const x = ui.parseISO(d); x.setHours(H, M, 0, 0); return x.getTime(); };
  for (const d of [ui.addDays(today, -1), today]) {
    let rows = [];
    try { rows = sch.shiftsOn(ctx, d) || []; } catch (e) { console.error(e); }
    for (const r of rows) {
      if (!r || !r.shift || !r.emps || !r.emps.length) continue;
      const s = at(d, r.shift.start);
      let e = at(d, r.shift.end); if (e <= s) e += 86400000;
      if (now >= s && now < e) return { shift: r.shift, emps: r.emps, end: e };
    }
  }
  return null;
}

// The first days: from nothing to a week that was sent. Four lines that tick themselves; only the next one has a button.
// Gone for good once a first week was published.
function startCard(ctx) {
  if (!isManager() || !modules.schedule || store.list('weeks').some(w => w.published || w.publishedAt)) return null;
  const types = store.list('shiftTypes').filter(t => t.name && t.start && t.end).sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  const team = employees(), staff = team.filter(e => e.role !== 'manager').length, mgrs = team.length - staff;
  const noPhone = team.filter(e => !ui.phoneOk(e.phone)).length;
  const today = ui.todayISO(), planned = store.list('assign').filter(a => a.date >= today).map(a => a.date).sort();
  const week = planned[0] || ui.addDays(ui.weekStart(), 7), toWeek = () => ctx.nav('schedule/week/' + week);
  const steps = [
    { t: 'סוגי המשמרות והשעות', s: types.length ? types.map(t => `${t.name}\u00a0${t.start}-${t.end}`).join(' · ') : 'למשל בוקר, ערב ולילה', done: !!types.length, b: 'לקבוע', go: () => ctx.nav('schedule/types') },
    { t: 'להוסיף עובדים', s: `יש ${ui.plural(mgrs, 'מנהל אחד', 'מנהלים')}, ${ui.plural(staff, 'עובד אחד', 'עובדים')}`, done: staff > 0, b: 'להוסיף', go: () => addTeam() },
    { t: 'מספרי טלפון', s: noPhone ? (noPhone === 1 ? 'חסר אחד' : `חסרים ${noPhone}`) : 'יש לכולם', done: !noPhone, b: 'להשלים', go: () => addTeam() },
    { t: 'לשבץ ולשלוח את השבוע הראשון', s: planned.length ? `${ui.plural(planned.length, 'שיבוץ אחד מוכן', 'שיבוצים מוכנים')}, נשאר לשלוח` : 'השיבוץ האוטומטי עושה את רוב העבודה', done: false, b: planned.length ? 'לשלוח' : 'לשבץ', go: toWeek },
  ];
  const next = steps.find(x => !x.done);
  return { order: 9, el: h('div', { class: 'card framed m-team tm-start' },
    h('div', { class: 'card-head' }, h('h3', 'מתחילים לעבוד עם הסידור'), h('span', { class: 'muted num' }, `${steps.filter(x => x.done).length}/4`)),
    h('div', { class: 'tm-steps' }, steps.map((x, i) => h(x === next ? 'div' : 'button', { class: 'tm-step' + (x.done ? ' done' : '') + (x === next ? ' next' : ''), onClick: x === next ? null : x.go },
      h('span', { class: 'tm-tick', 'aria-label': x.done ? 'בוצע' : null }, x.done ? '✓' : String(i + 1)),
      h('span', { class: 'tm-step-t' }, h('b', x.t), h('small', x.s)),
      x === next ? h('button', { class: 'btn primary', onClick: x.go }, x.b) : h('span', { class: 'tm-chev', 'aria-hidden': 'true' }, '‹'))))) };
}

export function renderHome(el, ctx) {
  const hero = h('div', { class: 'hero' });
  const urgent = h('div', { class: 'widgets urgent' });
  const quick = h('div', { class: 'quick' });
  const widgets = h('div', { class: 'widgets' });
  mount(el, hero, urgent, quick, widgets);

  const paintHero = () => {
    const m = me(); if (!m) return;
    const d = new Date(), hr = d.getHours();
    const heb = (() => { try { return d.toLocaleDateString('he-IL-u-ca-hebrew', { day: 'numeric', month: 'long' }); } catch { return ''; } })();
    const icon = hr >= 5 && hr < 12 ? '☀️' : hr >= 12 && hr < 18 ? '🌤️' : '🌙';
    const ns = nowShift(ctx);
    const pulse = [];
    for (const n of NAV) {
      const mod = modules[n.id], p = PULSE[n.id];
      if (!mod || !mod.badge || !p) continue;
      let v = null;
      try { v = mod.badge(ctx); } catch (e) { console.error(e); }
      if (v) pulse.push(h('button', { class: 'hero-chip', onClick: () => ctx.nav(n.id) }, h('span', { 'aria-hidden': 'true' }, p.emoji), h('b', { class: 'num' }, String(v)), p.label));
    }
    const left = ns ? Math.round((ns.end - Date.now()) / 60000) : 0;
    mount(hero,
      h('div', { class: 'hero-deco', 'aria-hidden': 'true' }, wheat()),
      h('div', { class: 'hero-top' },
        h('div', { class: 'grow' },
          h('div', { class: 'hero-hi' }, `${ui.greeting()}, ${m.name.split(' ')[0]}`),
          h('div', { class: 'hero-date' }, `יום ${ui.DAYS[d.getDay()]} · ${d.toLocaleDateString('he-IL', { day: 'numeric', month: 'long' })}${heb ? ' · ' + heb : ''}`)),
        h('span', { class: 'hero-icon', 'aria-hidden': 'true' }, icon)),
      ns && h('button', { class: 'hero-now', onClick: () => ctx.nav('schedule') },
        h('span', { class: 'hero-live', 'aria-hidden': 'true' }),
        h('div', { class: 'grow' },
          h('div', { class: 'hero-now-t' }, `עכשיו במשמרת ${ns.shift.name}`),
          h('div', { class: 'hero-now-s' }, ns.emps.slice(0, 4).map(e => e.name.split(' ')[0]).join(', ') + (ns.emps.length > 4 ? ` ועוד ${ns.emps.length - 4}` : ''),
            left > 0 && left <= 90 ? ` · נגמרת בעוד ${left} דק׳` : '')),
        h('span', { class: 'hero-stack' }, ns.emps.slice(0, 4).map(e => avatar(e.name, e.color)))),
      h('div', { class: 'hero-pulse' }, pulse.length ? pulse : MODULE_IDS.every(id => modules[id]) ? h('span', { class: 'hero-chip calm' }, '☕ אין התראות חדשות') : null));
  };

  const paintQuick = () => {
    const acts = [];
    for (const id of MODULE_IDS) {
      const mod = modules[id];
      if (mod && mod.quick) { try { acts.push(...mod.quick(ctx)); } catch (e) { console.error(e); } }
    }
    quick.classList.toggle('n4', acts.length <= 4);
    mount(quick, acts.slice(0, 8).map(a => h('button', { class: 'quick-btn', onClick: () => { ui.haptic(8); a.run(ctx); } }, h('span', { class: 'quick-emoji', 'aria-hidden': 'true' }, a.emoji), h('span', { class: 'quick-label' }, a.label))));
  };
  const paintWidgets = () => {
    const list = [];
    for (const id of MODULE_IDS) {
      const mod = modules[id];
      if (!mod || !mod.widgets) continue;
      try {
        for (const w of mod.widgets(ctx) || []) if (w && w.el) list.push({ order: w.order ?? 50, el: w.el });
      } catch (e) { console.error(id, e); }
    }
    const setup = startCard(ctx);
    if (setup) list.push(setup);
    list.sort((a, b) => a.order - b.order);
    // alarms (a fridge out of range, an urgent message) go right under the hero, above the shortcuts
    const top = list.filter(w => w.order < URGENT_ORDER);
    mount(urgent, top.map(w => w.el));
    list.splice(0, top.length);
    const loading = MODULE_IDS.some(id => !modules[id]);
    if (!list.length) { mount(widgets, loading || top.length ? null : empty('🥐', 'הכול שקט. יום טוב במאפייה!')); return; }
    // when the page gets long, the calm cards wait behind one button
    let fold = list.length > CALM_FOLD_AT ? list.filter(w => w.order >= CALM_ORDER) : [];
    if (fold.length < 2) fold = [];
    const shown = list.filter(w => !fold.includes(w));
    mount(widgets, shown.map(w => w.el),
      fold.length ? [
        h('button', { class: 'home-more' + (homeFoldOpen ? ' on' : ''), 'aria-expanded': homeFoldOpen ? 'true' : 'false', onClick: () => { homeFoldOpen = !homeFoldOpen; paintWidgets(); } },
          homeFoldOpen ? 'לקפל' : `עוד ${fold.length} עדכונים`, h('span', { class: 'home-more-ar', 'aria-hidden': 'true' }, '‹')),
        homeFoldOpen && fold.map(w => w.el),
      ] : null);
  };
  const paint = () => { paintHero(); paintWidgets(); };
  paintQuick();
  const off = ui.live(store, '*', el, paint);
  const tick = setInterval(paintHero, 60000);
  return () => { off(); clearInterval(tick); };
}
