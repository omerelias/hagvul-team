// One shift, for whoever works it: when, who with, and "it doesn't work for me".
import * as ui from '../../ui/index.js';
import { addToCalendar } from './calendar.js';
import { buildData, weekDoc } from './data.js';
import { dayName } from './fit.js';
import { hrsEl } from './parts.js';
import { openSwap } from './swap-sheet.js';
import { cancelSwap, inThatShift, requestSwap, takeSwap } from './swaps.js';
import { at, dm, durH, firstName, fmtH, interval, upcoming } from './time.js';

const { h, mount, modal, avatar } = ui;

export function openShiftSheet(ctx, date, st0) {
  const body = h('div', { class: 'm-schedule sch-sheet ch-one' }), ws = ui.weekStart(date);
  let reason = '', later = false;

  // what can be done about my own shift: ask, see how the request stands, take it back
  const swapBox = (a, sw) => {
    if (sw) {
      const found = sw.status === 'taken';
      return h('div', { class: 'sch-swap-box' }, h('b', { class: found ? 'found' : 'open' }, found ? `נמצאה החלפה: ${firstName(ctx.empName(sw.toEmp))}` : 'הבקשה שלך אצל כל הצוות'),
        h('p', { class: 'muted' }, found ? 'מחכים לאישור של מנהל. עד אז המשמרת עדיין שלך.' : 'עד שתימצא החלפה, המשמרת עדיין שלך.'), sw.note ? h('div', { class: 'ch-note' }, ui.icon('note'), sw.note) : null,
        h('button', { class: 'btn primary', onClick: () => { m.close(); openSwap(ctx, sw.id); } }, found ? 'לבקש אישור' : 'למי עוד לשלוח?'),
        h('button', { class: 'btn ghost', onClick: () => { cancelSwap(ctx, sw.id); if (found) { m.close(); openSwap(ctx, sw.id); } } }, 'ביטול הבקשה'));
    }
    const ta = h('textarea', { rows: 2, placeholder: 'סיבה, אם רוצים', 'aria-label': 'סיבה, אם רוצים', onInput: ev => { reason = ev.target.value; } });
    ta.value = reason;
    return h('div', { class: 'sch-swap-box' }, h('b', 'משהו השתבש?'), h('p', { class: 'muted' }, 'כל הצוות יראה את הבקשה. המשמרת נשארת שלך עד שמנהל מאשר החלפה.'), ta,
      h('button', { class: 'btn primary block', onClick: () => { m.close(); requestSwap(ctx, a, reason.trim()); } }, 'לא מסתדר לי, לבקש החלפה'));
  };
  const paint = () => {
    // someone is writing the reason: redrawing would close the keyboard, so it waits until they are done
    const f = document.activeElement;
    if (f && f.tagName === 'TEXTAREA' && body.contains(f)) {
      if (!later) { later = true; f.addEventListener('blur', () => setTimeout(() => { later = false; if (body.isConnected) paint(); }, 250), { once: true }); }
      return;
    }
    const D = buildData(ctx, ws), st = at(ctx.store.get('shiftTypes', st0.id) || st0, date), meId = (ctx.me() || {}).id;
    const list = D.cell[date + '|' + st.id] || [], mine = list.find(a => a.empId === meId), others = list.filter(a => a !== mine);
    const [s, e] = interval(date, st), now = Date.now(), ahead = upcoming(date, st), note = (weekDoc(ctx, ws) || {}).note;
    const person = a => {
      const p = D.eById[a.empId] || { name: '?' }, sw = ahead && D.swaps[a.id];
      return h('div', { class: 'li ch-mate' }, avatar(p.name, p.color),
        h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, p.name), a.job ? h('div', { class: 'li-sub' }, a.job) : null, sw ? h('div', { class: 'ch-why bad' }, sw.status === 'open' ? 'מחפשים החלפה' : 'בדרך להחלפה') : null),
        sw && sw.status === 'open' && !inThatShift(ctx, sw, meId) ? h('button', { class: 'btn gold', onClick: () => { m.close(); takeSwap(ctx, sw); } }, 'אני אקח')
          : ui.phoneOk(p.phone) ? h('button', { class: 'btn ghost', 'aria-label': `ווצאפ ל${p.name}`, onClick: () => ui.openWhatsApp(p.phone, `היי ${firstName(p.name)} 👋`) }, 'ווצאפ') : null);
    };
    mount(body,
      h('div', { class: 'ch-head' }, h('div', { class: 'ch-head-t' }, h('div', { class: 'ch-hrs' }, hrsEl(st)),
        h('div', { class: 'ch-dur' }, `${fmtH(durH(st))} שעות`, now >= s && now < e ? h('span', { class: 'sch-live' }, 'עכשיו') : null)),
      mine ? h('span', { class: 'sch-mine-tag ch-mine' }, now < e ? 'המשמרת שלך' : 'היית כאן') : null),
      note && now < e ? h('div', { class: 'ch-weeknote' }, h('b', 'לכל השבוע'), h('div', note)) : null,
      h('div', { class: 'sch-pk-sec' }, mine ? 'מי איתך' : 'מי במשמרת'),
      others.length ? h('div', { class: 'list' }, others.map(person)) : h('p', { class: 'muted ch-none' }, mine ? 'בינתיים אין עוד מישהו במשמרת הזו.' : 'עוד אין אף אחד במשמרת הזו.'),
      mine && ahead ? [h('button', { class: 'btn ghost block ch-cal', onClick: () => addToCalendar(ctx, [{ a: mine, st }]) }, ui.icon('calendar-plus'), 'הוספה ליומן'), swapBox(mine, D.swaps[mine.id])] : null);
  };
  const off = ctx.store.on(['assign', 'swaps', 'employees', 'shiftTypes', 'weeks'], paint);
  paint();
  const m = modal({ title: `${st0.name} · ${dayName(date)} ${dm(date)}`, body, onClose: off });
}
