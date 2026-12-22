// One shift, for whoever works it: when, who with, and "it doesn't work for me".
import * as ui from '../../ui/index.js';
import { addToCalendar } from './calendar.js';
import { buildData, weekDoc } from './data.js';
import { dayName } from './fit.js';
import { hrsEl, withC } from './parts.js';
import { inThatShift, requestSwap, swapAsk, takeSwap } from './swaps.js';
import { at, dm, durH, firstName, fmtH, interval, shiftEmoji, upcoming } from './time.js';

const { h, mount, toast, modal, avatar, pill } = ui;

export function openShiftSheet(ctx, date, st0) {
  const body = h('div', { class: 'm-schedule sch-sheet ch-one' }), ws = ui.weekStart(date);
  let reason = '', later = false;
  const cancel = sw => { ctx.store.update('swaps', sw.id, { status: 'cancelled' }); toast('הבקשה בוטלה, המשמרת נשארת שלך'); };

  // what can be done about my own shift: ask, see how the request stands, take it back
  const swapBox = (D, a, sw) => {
    if (sw && sw.status === 'taken') {
      return h('div', { class: 'card good sch-swap-box' }, h('b', `🙌 נמצאה החלפה: ${firstName(ctx.empName(sw.toEmp))}`), h('p', { class: 'muted' }, 'מחכים לאישור של מנהל. עד אז המשמרת עדיין שלך.'),
        h('button', { class: 'btn ghost', onClick: () => cancel(sw) }, 'ביטול הבקשה'));
    }
    if (sw) {
      return h('div', { class: 'card warn sch-swap-box' }, h('b', '🔁 הבקשה שלך אצל כל הצוות'), h('p', { class: 'muted' }, 'עד שתימצא החלפה, המשמרת עדיין שלך.'), sw.note ? h('div', { class: 'ch-note' }, '📝 ', sw.note) : null,
        h('button', { class: 'btn wa', onClick: () => ui.openWhatsApp('', swapAsk(ctx, D, sw)) }, 'לשלוח גם בקבוצה'),
        h('button', { class: 'btn ghost', onClick: () => cancel(sw) }, 'ביטול הבקשה'));
    }
    const ta = h('textarea', { rows: 2, placeholder: 'סיבה, אם רוצים', 'aria-label': 'סיבה, אם רוצים', onInput: ev => { reason = ev.target.value; } });
    ta.value = reason;
    return h('div', { class: 'card sch-swap-box' }, h('b', 'משהו השתבש?'), h('p', { class: 'muted' }, 'כל הצוות יראה את הבקשה. המשמרת נשארת שלך עד שמנהל מאשר החלפה.'), ta,
      h('button', { class: 'btn primary block', onClick: () => { ta.blur(); requestSwap(ctx, a, reason.trim()); } }, 'לא מסתדר לי, לבקש החלפה'));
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
        h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, p.name), a.job ? h('div', { class: 'li-sub' }, a.job) : null, sw ? pill(sw.status === 'open' ? '🔁 מחפשים החלפה' : '🔁 בדרך להחלפה', 'warn') : null),
        sw && sw.status === 'open' && !inThatShift(ctx, sw, meId) ? h('button', { class: 'btn gold', onClick: () => takeSwap(ctx, sw) }, '🙋 אני אקח')
          : ui.phoneOk(p.phone) ? h('button', { class: 'btn wa', 'aria-label': `ווצאפ ל${p.name}`, onClick: () => ui.openWhatsApp(p.phone, `היי ${firstName(p.name)} 👋`) }, 'ווצאפ') : null);
    };
    mount(body,
      withC(h('div', { class: 'ch-head' }, h('div', { class: 'ch-head-t' }, h('div', { class: 'ch-hrs' }, hrsEl(st)),
        h('div', { class: 'ch-dur' }, `${fmtH(durH(st))} שעות`, now >= s && now < e ? h('span', { class: 'sch-live' }, 'עכשיו') : null)),
      mine ? h('span', { class: 'sch-mine-tag ch-mine' }, now < e ? 'המשמרת שלך' : 'היית כאן') : null), st.color),
      note && now < e ? h('div', { class: 'ch-weeknote' }, h('b', '📝 לכל השבוע'), h('div', note)) : null,
      h('div', { class: 'sch-pk-sec' }, mine ? 'מי איתך' : 'מי במשמרת'),
      others.length ? h('div', { class: 'list' }, others.map(person)) : h('p', { class: 'muted ch-none' }, mine ? 'בינתיים אין עוד מישהו במשמרת הזו.' : 'עוד אין אף אחד במשמרת הזו.'),
      mine && ahead ? [h('button', { class: 'btn ghost block ch-cal', onClick: () => addToCalendar(ctx, [{ a: mine, st }]) }, '📅 הוספה ליומן'), swapBox(D, mine, D.swaps[mine.id])] : null);
  };
  const off = ctx.store.on(['assign', 'swaps', 'employees', 'shiftTypes', 'weeks'], paint);
  paint();
  modal({ title: `${shiftEmoji(at(st0, date))} ${st0.name} · ${dayName(date)} ${dm(date)}`, body, onClose: off });
}
