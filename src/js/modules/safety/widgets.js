// The cards safety puts on the home screen.
import * as ui from '../../ui/index.js';
import { slotOf, isEvening, deg, fullDate, actionsAll, placeText } from './common.js';
import { todayStatus, tempStatus, pestStatus, countdown } from './status.js';
import { num } from './dom.js';
import { openPad } from './pad.js';
const { h } = ui;

// the checks that belong to this part of the day come first (closing checks at night)
const nowFirst = list => { const w = slotOf(Date.now()) === 'am' ? 'open' : 'close'; return list.slice().sort((a, b) => (b.when === w) - (a.when === w)); };
function wCard(cls, onClick, ...children) {
  return h('div', { class: 'card m-safety w-click ' + cls, role: 'button', tabindex: '0', onClick, onKeydown: e => { if (e.key === 'Enter') onClick(); } }, ...children);
}

const head = (sign, title, ...sub) => h('div', { class: 'row w-head' }, ui.icon(sign, 'w-ic'), h('div', { class: 'grow' }, h('h3', title), sub.length ? h('div', { class: 'w-sub' }, sub) : null));
const line = (title, sub, end, kind) => h('div', { class: 'w-li' }, h('span', { class: 'grow' }, h('b', title), sub ? h('span', { class: 'w-sub' }, sub) : null), h('span', { class: 'tone ' + kind }, end));

export function widgets(ctx) {
  try {
    const out = [];
    const st = todayStatus(ctx), tp = tempStatus(ctx);
    // (b) red alert: out-of-range temps / not-ok checks
    if (tp.alerts.length || st.bad.length) {
      const fix = tp.alerts.find(r => !r.last.action), again = tp.alerts[0];
      out.push({ order: 5, el: wCard('alert', () => fix ? ctx.nav('safety/temps') : again ? openPad(ctx, again.f.id) : ctx.nav('safety'),
        head('alert', 'בטיחות מזון: דורש טיפול'),
        tp.alerts.map(r => line(r.f.name, `חריגה · ${ui.relTime(r.last.at)} · ${r.last.action ? 'לבדוק שוב' : 'חסרה פעולה מתקנת'}`, num(deg(r.last.value)), 'bad big')),
        st.bad.map(({ c, l }) => line(c.title, l.note, 'לא תקין', 'bad'))) });
    }
    // (a) today's checks ring
    if (st.total) {
      const all = st.done >= st.total;
      out.push({ order: !all && isEvening() ? 15 : 40, el: wCard('', () => ctx.nav('safety'),
        h('div', { class: 'row' }, ui.ring(st.pct, `${st.done}/${st.total}`, 52),
          h('div', { class: 'grow' }, h('h3', all ? 'בדיקות הבטיחות של היום בוצעו' : st.remaining.length === 1 ? 'נשארה בדיקת בטיחות אחת' : `נשארו ${st.remaining.length} בדיקות בטיחות`),
            all ? null : h('div', { class: 'w-sub' }, nowFirst(st.remaining).slice(0, 2).map(c => c.title).join(' · ') + (st.remaining.length > 2 ? ' …' : ''))),
          !all ? h('span', { class: 'btn sm' }, 'לסמן') : null)) });
    }
    // (c) no temperature log today / evening round due
    if (tp.rows.length && tp.missing.length) {
      const none = tp.noToday.length === tp.rows.length;
      out.push({ order: 25, el: wCard('warn', () => openPad(ctx, tp.missing[0].f.id),
        h('div', { class: 'row' }, head('thermometer', none ? 'אין רישום טמפ׳ היום' : `הגיע זמן רישום ${tp.slot === 'am' ? 'בוקר' : 'ערב'}`, tp.missing.map(r => r.f.name).join(' · ')),
          h('span', { class: 'btn sm' }, 'רישום'))) });
    }
    // (d) corrective actions due within 14 days / overdue
    const due = actionsAll(ctx.store).filter(a => a.status !== 'done' && a.due && countdown(a.due).d <= 14);
    if (due.length) {
      out.push({ order: 20, el: wCard('', () => ctx.nav('safety/actions'),
        head('wrench', 'ליקויים מהביקורת לסגירה'),
        due.slice(0, 3).map(a => { const cd = countdown(a.due); return line(a.title, a.ref ? ['סעיף ', num(a.ref)] : null, cd.text, cd.kind); }),
        due.length > 3 ? h('div', { class: 'w-sub w-more' }, `ועוד ${due.length - 3}`) : null) });
    }
    // (e) pest visit due
    const ps = pestStatus(ctx);
    if (ps.cd && ps.cd.d <= 3) {
      out.push({ order: ps.cd.d < 0 ? 18 : 30, el: wCard('', () => ctx.nav('safety/pest'),
        h('div', { class: 'row' },
          head('bug', ps.cd.d < 0 ? ['ביקור המדביר ', h('span', { class: 'tone bad' }, ps.cd.text)] : ps.cd.d === 0 ? 'המדביר מגיע היום' : `ביקור מדביר ${ps.cd.text}`, ps.last.company || '', ps.last.company ? ' · ' : '',
            ps.cd.d < 0 ? 'לתאם ביקור: תיק ההדברה צריך דוח לכל חודש' : `אחרי הביקור לרשום${ctx.module('docs') ? ', לסרוק את הדוח' : ''} ולהעלות לפורטל`),
          ps.last.phone ? h('button', { class: 'btn wa sm', type: 'button', onClick: e => {
            e.stopPropagation();
            ui.openWhatsApp(ps.last.phone, `שלום, כאן ${placeText(ctx)}. נשמח לתאם את ביקור ההדברה${ps.next ? ` (${ps.cd.d < 0 ? 'היה מתוכנן' : 'מתוכנן'} ל-${fullDate(ps.next)})` : ''}. תודה!`);
          } }, ui.icon('send'), 'תיאום') : null)) });
    }
    return out;
  } catch (e) { console.error('safety widgets', e); return []; }
}
