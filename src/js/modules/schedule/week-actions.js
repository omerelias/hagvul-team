// What a manager does with a whole week: publish it, send it to the group, copy, clear, note.
import * as ui from '../../ui/index.js';
import { S, assign, buildData, isPub, markPublished, needOf, reassign, unassign, weekDoc } from './data.js';
import { appLink } from './parts.js';
import { openPersonal } from './personal.js';
import { dm, hoursIn, shiftEmoji, upcoming, weekLabel } from './time.js';

const { h, toast, modal, confirmDialog } = ui;

function waText(ctx, ws, note) {
  const D = buildData(ctx, ws);
  const bakery = (ctx.CONFIG && ctx.CONFIG.BAKERY) || 'מאפיית הגבול';
  const L = [`🥖 *${bakery} · סידור עבודה*`, `🗓️ ${weekLabel(ws) ? weekLabel(ws) + ' · ' : ''}${dm(ws)}-${dm(D.days[6])}`, ''];
  if (note) L.push(`📝 ${note}`, '');
  // hours once at the top, so every day line is just "shift: names" (reads cleanly right to left)
  // (a plain hyphen keeps "06:00-14:00" in order inside Hebrew text, an en dash would flip it)
  L.push('⏰ *השעות*', ...D.types.map(st => `${shiftEmoji(st)} ${st.name} ${hoursIn(st, D.days).map((x, i) => `${i ? `מיום ${ui.DAYS[ui.dayOfWeek(x.from)]} ` : ''}${x.st.start}-${x.st.end}`).join(', ')}`), '');
  for (const d of D.days) {
    const lines = [];
    for (const st of D.types) {
      const names = (D.cell[d + '|' + st.id] || []).map(a => D.eById[a.empId]?.name || '?');
      if (!names.length && !needOf(st, d)) continue;
      lines.push(`${shiftEmoji(st)} ${st.name}: ${names.length ? names.join(', ') : '—'}`);
    }
    if (!lines.length) continue;
    L.push(`*יום ${ui.DAYS[ui.dayOfWeek(d)]} ${dm(d)}*`, ...lines, '');
  }
  L.push('🔁 צריכים החלפה? מבקשים באפליקציה:', appLink('schedule'));
  return L.join('\n');
}

export function openPublish(ctx, ws) {
  const wk = weekDoc(ctx, ws) || {};
  const D = buildData(ctx, ws);
  const today = ui.todayISO();
  let miss = 0;
  for (const d of D.days) if (d >= today) for (const st of D.types) if (upcoming(d, st)) miss += Math.max(0, needOf(st, d) - (D.cell[d + '|' + st.id] || []).length);
  const note = h('textarea', { rows: 2, placeholder: 'הודעה לצוות (לא חובה) · למשל: מוצ״ש עמוס, באים רעבים 🥟' });
  note.value = wk.note || '';
  const pre = h('pre', { class: 'sch-wa', dir: 'rtl' });
  const upd = () => { pre.textContent = waText(ctx, ws, note.value.trim()); };
  note.addEventListener('input', upd); upd();
  const save = () => markPublished(ctx, ws, { note: note.value.trim() });
  const m = modal({
    title: wk.published ? '📲 שליחת הסידור' : '📣 פרסום הסידור',
    body: h('div', { class: 'm-schedule sch-pub' },
      miss ? h('div', { class: 'card warn sch-pub-warn' }, `⚠️ ${miss === 1 ? 'עוד מקום אחד חסר' : `עוד ${miss} מקומות חסרים`} בסידור. אפשר לפרסם עכשיו ולהשלים אחר כך.`) : h('div', { class: 'card good sch-pub-warn' }, '✓ כל המשמרות מאוישות. כל הכבוד!'),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'הודעה לצוות'), note),
      h('button', { class: 'li sch-menu-li sch-pub-each', onClick: () => { // the note goes into everyone's message; publishing waits for the first one sent
        if (note.value.trim() !== (wk.note || '')) saveNote(ctx, ws, note.value.trim());
        m.close(); openPersonal(ctx, ws);
      } }, h('span', { class: 'li-emoji' }, '👤'), h('span', { class: 'li-main' }, h('span', { class: 'li-title' }, 'לשלוח לכל אחד את המשמרות שלו'), h('span', { class: 'li-sub' }, 'הודעה אישית בווצאפ, אחד אחד')), h('span', { 'aria-hidden': 'true' }, '‹')),
      h('div', { class: 'sch-wa-k' }, 'או הסידור המלא לקבוצה. כך זה ייראה:'), pre),
    actions: [
      { label: wk.published ? 'עדכון בלבד' : 'פרסום', kind: 'primary', onClick: () => { save(); ui.haptic(20); toast(wk.published ? 'עודכן ✓' : 'הסידור פורסם 🎉 כל הצוות רואה אותו', { kind: 'ok' }); } },
      { label: 'שליחה לקבוצה בווצאפ', kind: 'wa', onClick: () => { save(); ui.openWhatsApp('', pre.textContent); toast('הסידור פורסם ונשלח 🎉', { kind: 'ok' }); } },
    ],
  });
}

export function openMore(ctx, ws, paint) {
  const pub = isPub(ctx, ws);
  const items = [
    ['👤', 'לשלוח לכל אחד את המשמרות שלו', 'הודעה אישית בווצאפ', () => openPersonal(ctx, ws)],
    ['🕰️', 'סוגי המשמרות והשעות', 'שינוי שם ושעות, הוספה, מחיקה, כמה אנשים בכל יום', () => ctx.nav('schedule/types')],
    ['📋', 'העתקה מהשבוע הקודם', 'אותם אנשים באותן משמרות (רק איפה שפנוי)', () => copyPrev(ctx, ws)],
    ['📝', 'הערה לשבוע', 'מופיעה בראש הסידור ובהודעה לקבוצה', () => editNote(ctx, ws)],
    ['🖨️', 'הדפסה לתלייה במטבח', '', () => { S.view = 'grid'; paint(); setTimeout(() => window.print(), 200); }],
    ['🧹', 'ניקוי השבוע', 'מוחק את השיבוצים שעוד לא התחילו', () => clearWeek(ctx, ws)],
    pub ? ['🙈', 'ביטול הפרסום', 'השבוע יחזור להיות טיוטה', () => { ctx.store.update('weeks', ws, { published: false }); toast('הסידור חזר לטיוטה'); }] : null,
  ].filter(Boolean);
  const m = modal({
    title: 'עוד פעולות',
    body: h('div', { class: 'm-schedule list' }, items.map(([e, t, s, fn]) => h('button', { class: 'li sch-menu-li', onClick: () => { m.close(); fn(); } },
      h('span', { class: 'li-emoji' }, e), h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, t), s ? h('div', { class: 'li-sub' }, s) : null)))),
  });
}

function copyPrev(ctx, ws) {
  const prev = ui.addDays(ws, -7), today = ui.todayISO();
  const D = buildData(ctx, ws);
  const active = new Set(D.emps.map(e => e.id));
  const src = ctx.store.list('assign').filter(a => a.date >= prev && a.date < ws && D.tById[a.shiftId] && active.has(a.empId));
  const added = [];
  for (const a of src) {
    const date = ui.addDays(a.date, 7);
    if (date < today || !upcoming(date, D.tById[a.shiftId])) continue;
    if ((D.cell[date + '|' + a.shiftId] || []).length + added.filter(x => x.date === date && x.shiftId === a.shiftId).length >= needOf(D.tById[a.shiftId], date)) continue;
    if (D.week.some(x => x.date === date && x.empId === a.empId) || added.some(x => x.date === date && x.empId === a.empId)) continue;
    if ((((D.avail[a.empId] || {}).marks) || {})[date + '|' + a.shiftId] === 'no') continue;
    added.push(assign(ctx, date, D.tById[a.shiftId], D.eById[a.empId]));
  }
  if (!added.length) { toast(src.length ? 'אין מה להעתיק, הכול כבר משובץ' : 'בשבוע הקודם לא היו שיבוצים'); return; }
  toast(`${added.length === 1 ? 'הועתק שיבוץ אחד' : `הועתקו ${added.length} שיבוצים`} 📋`, { kind: 'ok', ms: 6000, action: 'ביטול', onAction: () => added.forEach(a => ctx.store.remove('assign', a.id)) });
}
async function clearWeek(ctx, ws) {
  const today = ui.todayISO();
  const D = buildData(ctx, ws);
  const list = D.week.filter(a => upcoming(a.date, D.tById[a.shiftId]));
  if (!list.length) { toast('אין מה לנקות'); return; }
  if (!(await confirmDialog(`למחוק ${ui.plural(list.length, 'שיבוץ אחד', 'שיבוצים')}${ws <= today ? ' מהמשמרת הבאה והלאה' : ''}?`, { danger: true, ok: 'ניקוי' }))) return;
  const back = list.map(a => unassign(ctx, a));
  toast('השבוע נוקה', { ms: 6000, action: 'ביטול', onAction: () => back.forEach(r => reassign(ctx, r)) });
}
// The note alone, never "not published": a colleague may have published the week and this phone hasn't heard yet.
function saveNote(ctx, ws, note) { ctx.store.put('weeks', { ...weekDoc(ctx, ws), id: ws, note }); }
async function editNote(ctx, ws) {
  const v = await ui.formDialog('הערה לשבוע', [{ key: 'note', label: 'הערה', type: 'textarea', value: (weekDoc(ctx, ws) || {}).note || '', placeholder: 'למשל: יום שישי סוגרים ב-15:00' }]);
  if (!v) return;
  saveNote(ctx, ws, v.note);
  toast('נשמר ✓', { kind: 'ok' });
}
