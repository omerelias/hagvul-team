// The week by person (managers): who works when, how much, and who is carrying too much.
import * as ui from '../../ui/index.js';
import { maxOf } from './data.js';
import { hoursOf, standing, weekShifts } from './knows.js';
import { hrsEl, smAvatar, withC } from './parts.js';
import { openPersonal } from './personal.js';
import { openPicker } from './shift-sheets.js';
import { dm, fmtH, interval, shiftEmoji } from './time.js';
import { shortNames } from './week-grid.js';

const { h, plural } = ui;
const open = new Set(); // whose shifts are unfolded; survives a repaint

const KNOWS = { seen: '✓ אישרו שראו את זה', told: '✓ ההודעה נשלחה', group: '✓ נשלח בקבוצה', changed: 'השתנה מאז ההודעה האחרונה', note: 'ההערה לשבוע חדשה', new: 'עוד לא נשלחה הודעה' };

export function peopleView(ctx, D) {
  const all = weekShifts(ctx, D.ws), names = shortNames(D), today = ui.todayISO();
  const people = D.emps.map(e => ({ e, list: all[e.id] || [] })), busy = people.filter(p => p.list.length), idle = people.filter(p => !p.list.length);
  const row = p => personRow(ctx, D, p, names[p.e.id]);
  return h('div', { class: 'wk-ppl' },
    h('div', { class: 'wk-row wk-ppl-head', 'aria-hidden': 'true' }, h('span'), D.days.map((d, i) => h('span', { class: d === today ? 'today' : '' }, ui.DAYS_SHORT[i])), h('span')),
    busy.map(row),
    idle.length ? h('div', { class: 'wk-ppl-idle' }, busy.length ? 'בלי משמרות השבוע' : 'עוד אף אחד לא משובץ השבוע') : null,
    idle.map(row));
}

function personRow(ctx, D, { e, list }, name) {
  const box = h('div', { class: 'wk-person', dataset: { emp: e.id } });
  const max = e.maxShifts === '' || e.maxShifts == null ? Infinity : maxOf(e); // nobody set one: nothing to warn about
  const over = list.length > max, noRest = new Set(list.map(x => x.a.date)).size === 7;
  const warn = [over ? `${plural(list.length, 'משמרת אחת', 'משמרות')}, והמקסימום הוא ${max}` : null, noRest ? 'אין יום חופש השבוע' : null].filter(Boolean);
  const paint = () => {
    const on = open.has(e.id);
    ui.mount(box,
      h('button', {
        class: 'wk-row', 'aria-expanded': on ? 'true' : 'false', 'aria-label': `${e.name}: ${plural(list.length, 'משמרת אחת', 'משמרות')}, ${fmtH(hoursOf(list))} שעות${warn.length ? '. ' + warn.join(', ') : ''}`,
        onClick: () => { on ? open.delete(e.id) : open.add(e.id); paint(); box.firstChild.focus({ preventScroll: true }); },
      },
      h('span', { class: 'wk-who' }, h('b', name), warn.length ? h('small', over ? `${list.length} מתוך ${max}` : 'בלי חופש') : null),
      D.days.map(d => {
        const mine = list.filter(x => x.a.date === d);
        return h('span', { class: 'wk-sq' }, mine.map(x => withC(h('i', { class: interval(d, x.st)[1] <= Date.now() ? 'past' : '' }, shiftEmoji(x.st)), x.st.color)));
      }),
      h('span', { class: 'wk-sum' + (over ? ' over' : '') }, list.length ? [h('b', String(list.length)), h('small', `${fmtH(hoursOf(list))} שע׳`)] : h('b', '–'))),
      on ? details(ctx, D, e, list, name, warn) : null);
  };
  paint();
  return box;
}

function details(ctx, D, e, list, name, warn) {
  const ws = D.ws, me = (ctx.me() || {}).id === e.id, r = standing(ctx, ws, e, list), over = ui.addDays(ws, 6) < ui.todayISO();
  const send = !me && !over && r.state !== 'none';
  return h('div', { class: 'wk-more-in' },
    warn.map(t => h('p', { class: 'wk-warn' }, '⚠️ ', t)),
    list.map(({ a, st }) => h('button', { class: 'wk-sh', disabled: !D.tById[st.id], onClick: () => openPicker(ctx, a.date, D.tById[st.id]) },
      withC(h('span', { class: 'wk-sh-e' }, shiftEmoji(st)), st.color),
      h('b', `יום ${ui.DAYS[ui.dayOfWeek(a.date)]} `, h('span', { class: 'num' }, dm(a.date))), h('span', { class: 'grow' }, st.name), hrsEl(st))),
    list.length ? null : h('p', { class: 'muted' }, 'אין משמרות בשבוע הזה.'),
    send ? h('p', { class: 'wk-knows' + (r.waiting ? '' : ' ok') }, KNOWS[r.state]) : null,
    h('div', { class: 'wk-acts' },
      send ? h('button', { class: 'btn ' + (r.waiting ? 'wa' : 'ghost'), onClick: () => openPersonal(ctx, ws, { only: [e.id] }) }, r.state === 'changed' || r.state === 'note' ? `לעדכן את ${name}` : `לשלוח ל${name}`) : null,
      h('button', { class: 'btn ghost', onClick: () => ctx.editEmployee(e) }, 'פרטים')));
}
