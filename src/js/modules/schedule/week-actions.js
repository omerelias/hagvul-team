// What a manager does with a whole week, besides building it: tell the team (publish.js), print, copy, note, clear, take back.
import * as ui from '../../ui/index.js';
import { openAuto } from './auto.js';
import { buildData, isPub, reassign, unassign, weekDoc } from './data.js';
import { saveNote } from './knows.js';
import { openPersonal } from './personal.js';
import { openPrint } from './print.js';
import { openPublish } from './publish.js';
import { upcoming } from './time.js';
import { copyPrev } from './week-copy.js';

export { openPublish };
const { h, toast, modal, confirmDialog } = ui;

export function openMore(ctx, ws) {
  const D = buildData(ctx, ws), full = D.week.length > 0;
  const groups = [
    ['לספר לצוות', [
      ['message', 'לשלוח לכל אחד את המשמרות שלו', 'הודעה אישית בווצאפ', () => openPersonal(ctx, ws)],
      full && ['image', 'תמונה של השבוע לקבוצה', 'כל הסידור בתמונה אחת', () => openPublish(ctx, ws, { how: 'group' })],
      full && ['printer', 'הדפסה לתלייה במטבח', 'דף אחד, גדול וברור', () => openPrint(ctx, ws)],
      ['note', 'הודעה לצוות על השבוע', (weekDoc(ctx, ws) || {}).note || 'מופיעה בראש הסידור ובכל מה ששולחים', () => editNote(ctx, ws)],
    ]],
    ['לבנות את השבוע', [
      ui.addDays(ws, 6) >= ui.todayISO() && ['sparkles', 'שיבוץ אוטומטי', 'משלים מה שחסר, או בונה מחדש', () => openAuto(ctx, ws)],
      ['copy', 'העתקה מהשבוע הקודם', 'אותם אנשים באותן משמרות, רק איפה שפנוי', () => copyPrev(ctx, ws)],
      ['clock', 'סוגי המשמרות והשעות', 'שמות, שעות, וכמה אנשים צריך בכל יום', () => ctx.nav('schedule/types')],
    ]],
    ['לחזור אחורה', [
      full && ['eraser', 'ניקוי השבוע', 'מוריד את כל מי ששובץ למשמרות שעוד לא התחילו', () => clearWeek(ctx, ws)],
      isPub(ctx, ws) && ['eye-off', 'ביטול הפרסום', 'השבוע חוזר להיות טיוטה, והצוות לא רואה אותו', () => unpublish(ctx, ws)],
    ]],
  ];
  const m = modal({
    title: 'עוד פעולות',
    body: h('div', { class: 'm-schedule' }, groups.map(([title, items]) => { const l = items.filter(Boolean); return l.length ? [h('div', { class: 'pub-sec' }, title),
      h('div', { class: 'list' }, l.map(([e, t, s, fn]) => h('button', { class: 'li sch-menu-li', onClick: () => { m.close(); fn(); } },
        ui.icon(e), h('span', { class: 'li-main pub-menu' }, h('span', { class: 'li-title' }, t), h('span', { class: 'li-sub' }, s)))))] : null; })),
  });
}

function unpublish(ctx, ws) {
  ctx.store.update('weeks', ws, { published: false });
  toast('הסידור חזר לטיוטה', { ms: 6000, action: 'ביטול', onAction: () => ctx.store.update('weeks', ws, { published: true }) });
}
async function clearWeek(ctx, ws) {
  const D = buildData(ctx, ws), list = D.week.filter(a => upcoming(a.date, D.tById[a.shiftId]));
  if (!list.length) { toast('אין מה לנקות'); return; }
  const ask = `למחוק ${ui.plural(list.length, 'שיבוץ אחד', 'שיבוצים')}${ws <= ui.todayISO() ? ' מהמשמרת הבאה והלאה' : ''}?${isPub(ctx, ws) ? ' הסידור כבר פורסם, והצוות יראה את השינוי מיד.' : ''}`;
  if (!(await confirmDialog(ask, { danger: true, ok: 'ניקוי' }))) return;
  const back = list.map(a => unassign(ctx, a));
  toast('השבוע נוקה', { ms: 6000, action: 'ביטול', onAction: () => back.forEach(r => reassign(ctx, r)) });
}
async function editNote(ctx, ws) {
  const was = (weekDoc(ctx, ws) || {}).note || '';
  const v = await ui.formDialog('הודעה לצוות', [{ key: 'note', label: 'מופיעה בראש הסידור ובכל מה ששולחים', type: 'textarea', value: was, placeholder: 'למשל: ביום שישי סוגרים ב-15:00' }]);
  if (!v || v.note === was) return;
  saveNote(ctx, ws, v.note);
  toast(v.note ? 'נשמר' : 'ההודעה הוסרה', { kind: 'ok' });
}
