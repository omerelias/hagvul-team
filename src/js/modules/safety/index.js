// בטיחות מזון: the bakery's own food-safety log (HACCP). Daily, weekly and monthly checks, fridge
// temperatures, corrective actions, pest control, and a printable log for the inspector.
// This file only wires the parts together; each tab has its own file next to it.
import * as ui from '../../ui/index.js';
import { S, DAY_START_H, actionsAll } from './common.js';
import { todayStatus, tempStatus, pestStatus, countdown } from './status.js';
import { renderToday } from './today.js';
import { renderTemps } from './temps.js';
import { renderActions } from './actions.js';
import { renderPest } from './pest.js';
import { renderReport } from './report.js';
import { correctionsMissing } from './corrections.js';
import { renderSetup } from './setup.js';
import { openPad } from './pad.js';
import { widgets } from './widgets.js';
const { h, mount } = ui;

const TAB_RENDER = { today: renderToday, temps: renderTemps, actions: renderActions, pest: renderPest, report: renderReport, setup: renderSetup };

function tabItems(ctx) {
  let st, tp, acts, ps;
  try { st = todayStatus(ctx); tp = tempStatus(ctx); acts = actionsAll(ctx.store).filter(a => a.status !== 'done'); ps = pestStatus(ctx); } catch { return []; }
  const urgentActs = acts.filter(a => countdown(a.due).kind === 'bad').length;
  const items = [
    { id: 'today', label: '✅ היום', badge: st.remaining.length || null },
    { id: 'temps', label: '🌡️ טמפ׳', badge: (tp.alerts.length ? '!' : tp.missing.length) || null },
    { id: 'actions', label: '🛠️ ליקויים', badge: urgentActs || null },
    { id: 'pest', label: '🐜 הדברה', badge: (ps.cd && ps.cd.d <= 3) || (ps.notUploaded.length && ps.visits.length) ? '!' : null },
    { id: 'report', label: '🖨️ דוח לפקח' },
  ];
  if (ctx.isManager()) items.push({ id: 'setup', label: '⚙️ בדיקות' });
  return items;
}

export default {
  id: 'safety',
  title: 'בטיחות מזון',

  render(root, ctx) {
    const tab = TAB_RENDER[ctx.params[0]] ? ctx.params[0] : 'today';
    const wrap = h('div', { class: 'm-safety' });
    root.appendChild(wrap);
    const body = h('div', { class: 'tab-body' });
    let tabsEl = null;
    const paint = () => {
      const keep = tabsEl ? tabsEl.scrollLeft : S.tabsScroll;
      tabsEl = ui.tabs(tabItems(ctx), tab, id => { S.tabsScroll = tabsEl.scrollLeft; ctx.nav(id === 'today' ? 'safety' : 'safety/' + id); });
      tabsEl.classList.add('no-print');
      try { TAB_RENDER[tab](body, ctx); }
      catch (e) { console.error(e); mount(body, ui.card(h('h3', 'אופס, משהו נשבר כאן'), h('p', { class: 'muted' }, String(e && e.message || e)))); }
      mount(wrap, tabsEl, body);
      tabsEl.scrollLeft = keep;
    };
    const off = ui.live(ctx.store, ['checks', 'checkLogs', 'fridges', 'temps', 'pest', 'actions', 'employees', 'files', 'settings'], wrap, paint);
    // the connection is back: bring the report's list of corrections that couldn't be loaded
    const offStatus = ctx.store.on('status', s => { if (s === 'online' && tab === 'report' && correctionsMissing()) paint(); });
    const on = tabsEl && tabsEl.querySelector('.tab.on');
    if (on && !S.tabsScroll) { const r = on.getBoundingClientRect(); if (r.left < 0 || r.right > innerWidth) tabsEl.scrollLeft += r.left < 0 ? r.left - 14 : r.right - innerWidth + 14; }
    // refresh "x minutes ago", reminders and day rollover once a minute
    const tick = setInterval(() => {
      if (document.hidden || !wrap.isConnected) return;
      const a = document.activeElement;
      if (a && wrap.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) return;
      if (document.querySelector('.modal-back')) return;
      const y = scrollY; paint(); scrollTo(0, y);
    }, 60000);
    return () => { off(); offStatus(); clearInterval(tick); };
  },

  widgets,

  quick() {
    return [
      { emoji: '✅', label: 'בדיקות היום', run: ctx => ctx.nav('safety') },
      { emoji: '🌡️', label: 'רישום טמפ׳', run: ctx => openPad(ctx) },
    ];
  },

  badge(ctx) {
    try {
      const st = todayStatus(ctx), tp = tempStatus(ctx);
      const hr = new Date().getHours();
      let n = tp.alerts.length + st.bad.length;
      if (hr >= 18 || hr < DAY_START_H) n += st.remaining.filter(c => !st.bad.some(b => b.c.id === c.id)).length;
      return n || null;
    } catch { return null; }
  },

  // for other modules
  openTempPad: (ctx, fridgeId) => openPad(ctx, fridgeId),
  todayStatus,
  // { visits, last, next, cd:{d,text,kind}|null, notUploaded, due } — docs uses it to time its pest-scan reminder
  pestStatus,
  // true while safety's own home card about the pest visit is showing (so docs doesn't add a second one)
  pestCardShown: ctx => { try { const ps = pestStatus(ctx); return !!(ps.cd && ps.cd.d <= 3); } catch { return false; } },
};
