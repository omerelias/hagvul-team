// "הדברה": the exterminator's visits, their scanned reports, and the monthly upload to the ministry's portal.
import * as ui from '../../ui/index.js';
import { wdOf, fullDate, nowISO, myName, pestAll, canEdit, change, saveEdit, placeText } from './common.js';
import { pestStatus } from './status.js';
import { pill, num, delButton, docsLink } from './dom.js';
const { h, mount, toast } = ui;

async function editVisit(ctx, v) {
  const store = ctx.store;
  const last = pestAll(store)[0];
  const date = v ? v.date : ui.todayISO();
  const r = await ui.formDialog(v ? 'עריכת ביקור' : '🐜 ביקור מדביר', [
    { key: 'date', label: 'תאריך הביקור', type: 'date', value: date, half: true, required: true },
    { key: 'nextDate', label: 'הביקור הבא', type: 'date', value: v ? v.nextDate : ui.addDays(date, 30), half: true },
    { key: 'company', label: 'חברת הדברה', value: v ? v.company : last ? last.company : '', required: true, placeholder: 'שם החברה / המדביר' },
    { key: 'phone', label: 'טלפון המדביר', type: 'tel', dir: 'ltr', value: v ? v.phone : last ? last.phone : '' },
    { key: 'findings', label: 'ממצאים', type: 'textarea', rows: 3, value: v ? v.findings : '', placeholder: 'לא נמצאה פעילות. הוחלפו פיתיונות.' },
  ], { extra: v && ctx.isManager() ? delButton('מחיקת הביקור', 'למחוק את הביקור מהתיק?', () => store.remove('pest', v.id)) : null });
  if (!r) return;
  if (v) { if (!saveEdit(store, 'pest', v, r)) return; }
  else store.put('pest', { portal: false, ...r, by: myName(ctx) });
  toast(v ? 'נשמר' : '🐜 הביקור נשמר בתיק ההדברה', { kind: 'ok' });
}

// the pest-control reports scanned into the documents folder, per visit (null when docs isn't installed)
export function pestScans(ctx) {
  const docs = ctx.module('docs');
  if (!docs || !docs.listFor) return null;
  return v => { try { const l = docs.listFor(ctx, { linkCol: 'pest', linkId: v.id }); return Array.isArray(l) ? l.length : 0; } catch { return 0; } };
}
function docsBtn(ctx, v) {
  const docs = ctx.module('docs');
  if (!docs || !docs.openScan) return null;
  let n = 0, files = [];
  try { const l = docs.listFor && docs.listFor(ctx, { linkCol: 'pest', linkId: v.id }); files = Array.isArray(l) ? l : []; n = files.length; } catch (e) { console.warn(e); }
  return h('button', { class: 'scan-btn' + (n ? ' on' : ''), onClick: () => {
    if (n) { if (docs.open) docs.open(ctx, files[0].id); else ctx.nav('docs'); return; }
    try { docs.openScan(ctx, { category: 'pest', docDate: v.date, title: `דוח הדברה ${fullDate(v.date)}${v.company ? ' · ' + v.company : ''}`, linkCol: 'pest', linkId: v.id }); }
    catch (e) { console.error(e); ctx.nav('docs'); }
  } }, n ? `📎 דוח המדביר סרוק (${n}) · לצפייה` : '📷 סריקת דוח המדביר לתיק');
}
export function renderPest(el, ctx) {
  const store = ctx.store;
  const ps = pestStatus(ctx);
  const status = ps.last ? h('div', { class: 'card pest-st ' + (ps.cd && ps.cd.d < 0 ? 'alert' : ps.due ? 'warn' : 'good') },
    h('div', { class: 'row' },
      h('span', { class: 'ps-ico' }, ps.cd && ps.cd.d < 0 ? '⏰' : '🐜'),
      h('div', { class: 'grow' },
        h('b', !ps.next ? 'לא נקבע ביקור הבא' : ps.cd.d < 0 ? `הביקור הבא באיחור (${-ps.cd.d} ימים)` : ps.cd.d === 0 ? 'המדביר אמור להגיע היום' : `הביקור הבא בעוד ${ps.cd.d} ימים`),
        h('div', { class: 'muted' }, ps.next ? [ui.fmtDayDate(ps.next).split(' ')[0], ' ', num(fullDate(ps.next)), ' · '] : '', 'ביקור אחרון ', num(fullDate(ps.last.date)), ps.last.company ? ` · ${ps.last.company}` : ''))),
    h('div', { class: 'row wrap', style: { gap: '8px', marginTop: '10px' } },
      h('button', { class: 'btn primary sm', onClick: () => editVisit(ctx, null) }, '+ רישום ביקור'),
      ps.last.phone ? h('button', { class: 'btn wa sm', onClick: () => ui.openWhatsApp(ps.last.phone, `שלום, כאן ${placeText(ctx)}. נשמח לתאם את ביקור ההדברה הבא${ps.next ? ' (מתוכנן ל-' + fullDate(ps.next) + ')' : ''}. תודה!`) }, '📲 תיאום עם המדביר') : null)) : null;
  const portal = h('div', { class: 'card portal ' + (ps.notUploaded.length ? 'warn' : '') },
    h('div', { class: 'row', style: { alignItems: 'flex-start' } },
      h('span', { class: 'ps-ico' }, '📤'),
      h('div', { class: 'grow' }, h('b', 'דוחות הדברה לפורטל שירות המזון'),
        h('div', { class: 'muted' }, 'כל דוח חודשי של המדביר חייב לעלות לפורטל, ותיק ההדברה צריך להיות זמין לפקח.'),
        ps.visits.length ? h('div', { style: { marginTop: '6px' } }, ps.notUploaded.length ? pill(ps.notUploaded.length === 1 ? 'דוח אחד עוד לא הועלה' : `${ps.notUploaded.length} דוחות עוד לא הועלו`, 'warn') : pill('✓ הכול הועלה', 'ok')) : null)));
  const list = ps.visits.map(v => h('div', { class: 'card visit' },
    h('div', { class: 'row' },
      h('div', { class: 'v-date' }, h('b', { class: 'num' }, ui.fmtDate(v.date)), h('small', ui.DAYS[ui.dayOfWeek(v.date)])),
      h('div', { class: 'grow' }, h('b', v.company || 'מדביר'), h('div', { class: 'muted' }, v.findings || 'ללא ממצאים מיוחדים'),
        v.nextDate ? h('div', { class: 'muted' }, 'הבא: ', num(fullDate(v.nextDate))) : null),
      canEdit(ctx, v) ? h('button', { class: 'icon-btn', 'aria-label': 'עריכה', onClick: () => editVisit(ctx, v) }, '✎') : null),
    h('button', { class: 'portal-tg' + (v.portal ? ' on' : ''), onClick: () => {
      const ok = change(store, 'pest', v.id, v.portal ? { portal: false, portalAt: null, portalBy: null } : { portal: true, portalAt: nowISO(), portalBy: myName(ctx) });
      if (ok && !v.portal) toast('📤 סומן: הועלה לפורטל', { kind: 'ok' });
    } }, h('span', { class: 'check' + (v.portal ? ' on' : '') }, v.portal ? '✓' : ''), h('span', { class: 'grow' }, 'הועלה לפורטל'),
      v.portal && v.portalAt ? h('small', { class: 'muted' }, `${v.portalBy || ''} · `, num(ui.fmtDate(wdOf(v.portalAt))))  : null),
    docsBtn(ctx, v)));
  mount(el,
    status || h('div', { class: 'card' }, ui.empty('🐜', 'עוד לא נרשם ביקור מדביר. כשהמדביר מגיע — רושמים כאן, ותיק ההדברה מוכן לפקח.',
      h('button', { class: 'btn primary', onClick: () => editVisit(ctx, null) }, '+ רישום ביקור ראשון'))),
    portal,
    list.length ? ui.section('תיק הדברה', list) : null,
    docsLink(ctx, 'דוחות המדביר הסרוקים, לצד רישיון העסק ודוח הביקורת'));
}
