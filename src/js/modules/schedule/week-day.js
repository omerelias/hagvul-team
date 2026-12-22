// One day of the week: a strip of days, and a card for every shift.
import * as ui from '../../ui/index.js';
import { S, needOf } from './data.js';
import { hrsEl, shiftIcon, smAvatar, withC } from './parts.js';
import { openPicker, openShiftSheet } from './shift-sheets.js';
import { at, dm, durH, fmtH, interval } from './time.js';
import { holes, missText, popIn } from './week-grid.js';

const { h, empty } = ui;

export function dayView(ctx, D, paint) {
  const mgr = ctx.isManager(), meId = (ctx.me() || {}).id, today = ui.todayISO();
  const strip = h('div', { class: 'sch-strip', role: 'tablist', 'aria-label': 'ימים' }, D.days.map((d, i) => {
    let dot = null;
    if (mgr) {
      const ahead = D.types.filter(st => needOf(st, d) && interval(d, st)[1] > Date.now());
      if (ahead.length) dot = h('i', { class: !ahead.some(st => holes(D, d, st)) ? 'ok' : D.week.some(a => a.date === d) ? 'bad' : 'none' });
    } else if (D.week.some(a => a.date === d && a.empId === meId)) dot = h('i', { class: 'me' });
    return h('button', {
      class: 'sch-day' + (i === S.day ? ' on' : '') + (d === today ? ' today' : '') + (d < today ? ' past' : ''),
      role: 'tab', 'aria-selected': i === S.day ? 'true' : 'false', 'aria-label': `יום ${ui.DAYS[i]} ${dm(d)}${d === today ? ', היום' : ''}`,
      onClick: () => { if (i === S.day) return; S.swipe = i > S.day ? 1 : -1; S.day = i; ui.haptic(5); paint(); },
    }, h('span', ui.DAYS_SHORT[i]), h('b', null, String(ui.parseISO(d).getDate())), dot);
  }));
  const date = D.days[S.day];
  const cards = D.types.map(st => shiftCard(ctx, D, date, st)).filter(Boolean);
  const list = h('div', { class: 'sch-dayview' + (S.swipe > 0 ? ' in-next' : S.swipe < 0 ? ' in-prev' : '') },
    cards.length ? cards : empty('calendar', `אין משמרות ביום ${ui.DAYS[S.day]}.`));
  const wrap = h('div', { class: 'sch-daywrap' }, strip, list);
  let x0 = null, y0 = 0;
  wrap.addEventListener('touchstart', e => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; }, { passive: true });
  wrap.addEventListener('touchend', e => {
    if (x0 == null) return;
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    x0 = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const n = dx > 0 ? 1 : -1; // RTL: the next day sits to the left, so a swipe to the right brings it in
    let i = S.day + n;
    if (i > 6) { S.ws = ui.addDays(S.ws, 7); i = 0; }
    if (i < 0) { S.ws = ui.addDays(S.ws, -7); i = 6; }
    S.day = i; S.swipe = n; S.gridX = null; ui.haptic(6); paint();
  }, { passive: true });
  return wrap;
}

function personChip(ctx, D, a) {
  const e = D.eById[a.empId] || { name: '?' }, gone = !D.activeIds.has(a.empId);
  return popIn(h('span', { class: 'sch-chip' + (a.empId === (ctx.me() || {}).id ? ' me' : '') + (gone ? ' gone' : ''), title: gone ? 'כבר לא בצוות' : e.name },
    smAvatar(e.name, e.color), h('span', { class: 'sch-chip-n' }, e.name),
    a.job ? h('small', a.job) : null,
    D.swaps[a.id] ? h('span', { class: 'sch-chip-sw', title: 'יש בקשת החלפה' }, ui.icon('swap')) : null), a);
}

function shiftCard(ctx, D, date, st0) {
  const st = at(st0, date), mgr = ctx.isManager(), meId = (ctx.me() || {}).id;
  const list = D.cell[date + '|' + st.id] || [], ghosts = mgr ? D.ghost[date + '|' + st.id] || [] : [];
  const n = needOf(st, date), have = list.length, miss = mgr ? holes(D, date, st) : 0;
  if (!mgr && !have) return null; // a shift nobody is in yet is the manager's business
  const [s, e] = interval(date, st), now = Date.now();
  const live = now >= s && now < e, past = e <= now, mine = list.some(a => a.empId === meId);
  const open = () => (mgr ? openPicker(ctx, date, st0) : openShiftSheet(ctx, date, st0));
  return withC(h('div', {
    class: 'card sch-shift wk-card' + (live ? ' live' : '') + (past ? ' past' : '') + (mine ? ' mine' : '') + (!n && !have ? ' off' : '') + (miss && !have ? ' none' : ''),
    role: 'button', tabindex: '0', onClick: open, onKeydown: ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); } },
  },
  h('div', { class: 'sch-shift-top' },
    h('div', { class: 'sch-emoji' }, shiftIcon(st)),
    h('div', { class: 'grow' },
      h('div', { class: 'sch-shift-name' }, st.name, live ? h('span', { class: 'sch-live' }, 'עכשיו') : null, mine ? h('span', { class: 'sch-mine-tag' }, 'המשמרת שלך') : null),
      h('div', { class: 'sch-shift-sub' }, hrsEl(st), h('span', { class: 'muted' }, ` · ${fmtH(durH(st))} שע׳`))),
    !mgr ? null : n || have ? h('div', { class: 'sch-need ' + (past ? 'done' : have < n ? 'under' : have > n ? 'over' : 'full'), title: `${have} מתוך ${n}` }, h('span', { class: 'num' }, `${have}/${n}`))
      : h('span', { class: 'muted sch-off' }, 'לא צריך')),
  have || miss || ghosts.length ? h('div', { class: 'sch-people' },
    [...list, ...ghosts].map(a => personChip(ctx, D, a)),
    miss ? h('span', { class: 'wk-hole' }, missText(miss)) : null) : null), st.color);
}
