// סידור עבודה: the weekly shift schedule (06:00-03:00, shifts may cross midnight).
// Here only the tabs and the wiring; each tab, sheet and the scheduler has its own file next to this one.
import * as ui from '../../ui/index.js';
import { viewAvail } from './avail.js';
import { S, canSee, getTypes, isPub, liveSwap, swapAhead } from './data.js';
import { badge, myNextShift, quick, shiftsOn, widgets } from './home.js';
import { viewHours } from './hours.js';
import { weekShifts } from './knows.js';
import { openPersonal } from './personal.js';
import { openPublish } from './publish.js';
import { inThatShift, viewSwaps } from './swaps.js';
import { bakeryToday } from './time.js';
import { viewTypes } from './types.js';
import { viewWeek } from './week.js';

const { h, mount, card } = ui;

const COLS = ['assign', 'shiftTypes', 'weeks', 'avail', 'swaps', 'employees'];

function tabBar(ctx, tab) {
  const me = ctx.me() || {};
  const mgr = ctx.isManager();
  const swaps = ctx.store.list('swaps').filter(s => swapAhead(ctx, s));
  const swapN = mgr ? swaps.filter(liveSwap).length : swaps.filter(s => s.status === 'open' && s.fromEmp !== me.id && !inThatShift(ctx, s, me.id)).length;
  const nextWs = ui.addDays(ui.weekStart(), 7);
  const mySub = (ctx.store.get('avail', `${nextWs}_${me.id}`) || {}).submittedAt;
  const items = [
    { id: 'week', label: 'סידור' },
    { id: 'avail', label: 'אילוצים', badge: !mySub && !isPub(ctx, nextWs) && getTypes(ctx).length ? '!' : null },
    { id: 'swaps', label: 'החלפות', badge: swapN || null },
    { id: 'hours', label: 'שעות' },
  ];
  if (mgr) items.push({ id: 'types', label: 'משמרות' });
  return ui.tabs(items, tab, id => ctx.nav(id === 'week' ? 'schedule' : 'schedule/' + id));
}

// ---------- module ----------
const VIEWS = { week: viewWeek, avail: viewAvail, hours: viewHours, swaps: viewSwaps, types: viewTypes };

export default {
  id: 'schedule',
  title: 'סידור עבודה',
  render(root, ctx) {
    root.classList.add('m-schedule');
    if (!S.ws) {
      // this week still in the oven for staff? open on the week of my next shift instead of an empty screen
      let t = bakeryToday();
      if (!canSee(ctx, ui.weekStart(t))) { const nx = myNextShift(ctx); if (nx) t = nx.date; }
      S.ws = ui.weekStart(t); S.day = ui.dayOfWeek(t);
    }
    // a link to one week: schedule/week/2026-12-27, schedule/avail/2026-12-27
    if (/^\d{4}-\d\d-\d\d$/.test(ctx.params[1] || '')) {
      const ws = ui.weekStart(ctx.params[1]), me = (ctx.me() || {}).id;
      if (ctx.params[0] === 'week' && !ctx.isManager()) S.view = 'mine'; // where the change and "got it" are
      if (ctx.params[0] === 'avail') S.availWs = ws;
      else if (S.ws !== ws) {
        const mine = (weekShifts(ctx, ws)[me] || [])[0], t = bakeryToday();
        S.ws = ws; S.day = ws === ui.weekStart(t) ? ui.dayOfWeek(t) : mine ? ui.dayOfWeek(mine.a.date) : 0;
      }
    }
    // what was looked at last; the first time a manager sees the whole week, everyone else their own shifts
    if (!S.view) S.view = localStorage.getItem('hg:sch:view') || (ctx.isManager() ? 'grid' : 'mine');
    let tab;
    const paint = () => {
      tab = VIEWS[ctx.params[0]] ? ctx.params[0] : 'week';
      if (tab === 'types' && !ctx.isManager()) tab = 'week';
      const body = h('div', { class: 'sch-body sch-tab-' + tab });
      mount(root, tabBar(ctx, tab), body);
      try { VIEWS[tab](body, ctx, repaint); } catch (e) {
        console.error(e);
        mount(body, card(h('h3', 'המסך לא נטען'), h('p', { class: 'muted' }, String((e && e.message) || e))));
      }
    };
    const repaint = () => { const y = window.scrollY; paint(); window.scrollTo(0, y); };
    const off = ui.live(ctx.store, COLS, root, paint);
    // keep "now" markers fresh during a shift
    const timer = setInterval(() => {
      if (tab !== 'week' || document.hidden || document.querySelector('.modal-back')) return;
      const a = document.activeElement;
      if (a && root.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) return;
      repaint();
    }, 60000);
    return () => { off(); clearInterval(timer); };
  },
  widgets,
  quick,
  badge,
  shiftsOn,
  myNextShift,
  openPersonal, openPublish,
};
