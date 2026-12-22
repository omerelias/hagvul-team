// The cards safety puts on the home screen.
import * as ui from '../../ui/index.js';
import { slotOf, isEvening, fmtT, fullDate, fridgeEmoji, actionsAll, placeText } from './common.js';
import { todayStatus, tempStatus, pestStatus, countdown } from './status.js';
import { pill, num } from './dom.js';
import { openPad } from './pad.js';
const { h } = ui;

// the checks that belong to this part of the day come first (closing checks at night)
const nowFirst = list => { const w = slotOf(Date.now()) === 'am' ? 'open' : 'close'; return list.slice().sort((a, b) => (b.when === w) - (a.when === w)); };
function wCard(cls, onClick, ...children) {
  return h('div', { class: 'card m-safety w-click ' + cls, role: 'button', tabindex: '0', onClick, onKeydown: e => { if (e.key === 'Enter') onClick(); } }, ...children);
}

export function widgets(ctx) {
  try {
    const out = [];
    const st = todayStatus(ctx), tp = tempStatus(ctx);
    // (b) red alert: out-of-range temps / not-ok checks
    if (tp.alerts.length || st.bad.length) {
      const fix = tp.alerts.find(r => !r.last.action), again = tp.alerts[0];
      out.push({ order: 5, el: wCard('alert', () => fix ? ctx.nav('safety/temps') : again ? openPad(ctx, again.f.id) : ctx.nav('safety'),
        h('div', { class: 'card-head' }, h('h3', '🚨 בטיחות מזון — צריך טיפול')),
        tp.alerts.map(r => h('div', { class: 'w-li' }, h('span', fridgeEmoji(r.f)), h('span', { class: 'grow' }, h('b', r.f.name), ' ', num(fmtT(r.last.value) + '°'), h('span', { class: 'w-sub' }, ` · ${ui.relTime(r.last.at)}${r.last.action ? '' : ' · חסרה פעולה מתקנת'}`)), pill(r.last.action ? 'לבדוק שוב' : 'חריגה', 'bad'))),
        st.bad.map(({ c, l }) => h('div', { class: 'w-li' }, h('span', '⚠️'), h('span', { class: 'grow' }, h('b', c.title), h('span', { class: 'w-sub' }, l.note ? ` · ${l.note}` : '')), pill('לא תקין', 'bad')))) });
    }
    // (a) today's checks ring
    if (st.total) {
      const all = st.done >= st.total;
      out.push({ order: !all && isEvening() ? 15 : 40, el: wCard(all ? 'good' : '', () => ctx.nav('safety'),
        h('div', { class: 'row' }, ui.ring(st.pct, `${st.done}/${st.total}`, 60),
          h('div', { class: 'grow' }, h('h3', { style: { margin: 0 } }, all ? '✨ כל בדיקות הבטיחות בוצעו' : st.remaining.length === 1 ? 'נשארה בדיקת בטיחות אחת' : `נשארו ${st.remaining.length} בדיקות בטיחות`),
            h('div', { class: 'w-sub' }, all ? 'יום נקי ומסודר. כל הכבוד!' : nowFirst(st.remaining).slice(0, 2).map(c => c.title).join(' · ') + (st.remaining.length > 2 ? ' …' : ''))),
          !all ? h('span', { class: 'btn sm primary' }, 'לסמן') : null)) });
    }
    // (c) no temperature log today / evening round due
    if (tp.rows.length && tp.missing.length) {
      const none = tp.noToday.length === tp.rows.length;
      out.push({ order: 25, el: wCard('warn', () => openPad(ctx, tp.missing[0].f.id),
        h('div', { class: 'row' }, h('span', { style: { fontSize: '30px' } }, '🌡️'),
          h('div', { class: 'grow' }, h('h3', { style: { margin: 0 } }, none ? 'אין רישום טמפ׳ היום' : `הגיע זמן רישום ${tp.slot === 'am' ? 'בוקר' : 'ערב'}`),
            h('div', { class: 'w-sub' }, tp.missing.map(r => r.f.name).join(' · '))),
          h('span', { class: 'btn sm primary' }, 'רישום'))) });
    }
    // (d) corrective actions due within 14 days / overdue
    const due = actionsAll(ctx.store).filter(a => a.status !== 'done' && a.due && countdown(a.due).d <= 14);
    if (due.length) {
      const hot = due.some(a => countdown(a.due).kind === 'bad');
      out.push({ order: 20, el: wCard(hot ? 'alert' : 'warn', () => ctx.nav('safety/actions'),
        h('div', { class: 'card-head' }, h('h3', '🛠️ ליקויים מהביקורת לסגירה')),
        due.slice(0, 3).map(a => { const cd = countdown(a.due); return h('div', { class: 'w-li' }, h('span', { class: 'grow' }, a.ref ? h('span', { class: 'w-sub' }, num(a.ref), ' · ') : null, a.title), pill(cd.text, cd.kind)); }),
        due.length > 3 ? h('div', { class: 'w-sub' }, `ועוד ${due.length - 3}…`) : null) });
    }
    // (e) pest visit due
    const ps = pestStatus(ctx);
    if (ps.cd && ps.cd.d <= 3) {
      out.push({ order: ps.cd.d < 0 ? 18 : 30, el: wCard(ps.cd.d < 0 ? 'alert' : 'warn', () => ctx.nav('safety/pest'),
        h('div', { class: 'row' }, h('span', { style: { fontSize: '30px' } }, '🐜'),
          h('div', { class: 'grow' }, h('h3', { style: { margin: 0 } }, ps.cd.d < 0 ? `ביקור המדביר ${ps.cd.text}` : ps.cd.d === 0 ? 'המדביר מגיע היום' : `ביקור מדביר ${ps.cd.text}`),
            h('div', { class: 'w-sub' }, ps.last.company || '', ps.last.company ? ' · ' : '',
              ps.cd.d < 0 ? 'לתאם ביקור — תיק ההדברה צריך דוח לכל חודש' : `אחרי הביקור: לרשום${ctx.module('docs') ? ', לסרוק את הדוח' : ''} ולהעלות לפורטל`)),
          ps.last.phone ? h('button', { class: 'btn wa sm', type: 'button', onClick: e => {
            e.stopPropagation();
            ui.openWhatsApp(ps.last.phone, `שלום, כאן ${placeText(ctx)}. נשמח לתאם את ביקור ההדברה${ps.next ? ` (${ps.cd.d < 0 ? 'היה מתוכנן' : 'מתוכנן'} ל-${fullDate(ps.next)})` : ''}. תודה!`);
          } }, '📲 תיאום') : null)) });
    }
    return out;
  } catch (e) { console.error('safety widgets', e); return []; }
}
