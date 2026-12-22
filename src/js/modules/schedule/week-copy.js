// Copying the previous week into this one: the same people in the same shifts, only where it fits.
import * as ui from '../../ui/index.js';
import { openAuto } from './auto.js';
import { assign, buildData, evalCand, needOf } from './data.js';
import { at, upcoming } from './time.js';

const { h, toast, modal } = ui;

// Places that still have nobody, from now on: [{date, st, n}]
export function missing(ctx, ws, D = buildData(ctx, ws)) {
  const out = [];
  for (const date of D.days) for (const st of D.types) {
    const n = needOf(st, date) - (D.cell[date + '|' + st.id] || []).length;
    if (n > 0 && upcoming(date, st)) out.push({ date, st: at(st, date), n });
  }
  return out;
}
// what could be copied: {list: [{date, st, e}], cant: how many said they can't, tired: how many would not have rested, any: was there anything at all}
function plan(ctx, ws) {
  const D = buildData(ctx, ws), prev = ui.addDays(ws, -7), list = [];
  const src = ctx.store.list('assign').filter(a => a.date >= prev && a.date < ws && D.tById[a.shiftId] && D.activeIds.has(a.empId));
  let cant = 0, tired = 0;
  const E = { ...D, byEmp: { ...D.byEmp } }; // with what was already chosen
  for (const a of src) {
    const date = ui.addDays(a.date, 7), st = D.tById[a.shiftId], same = x => x.date === date;
    if (!upcoming(date, st)) continue;
    if ((D.cell[date + '|' + st.id] || []).length + list.filter(x => same(x) && x.st.id === st.id).length >= needOf(st, date)) continue;
    if (D.week.some(x => same(x) && x.empId === a.empId) || list.some(x => same(x) && x.e.id === a.empId)) continue;
    if ((((D.avail[a.empId] || {}).marks) || {})[date + '|' + st.id] === 'no') { cant++; continue; }
    if (evalCand(E, D.eById[a.empId], date, at(st, date)).issues.some(i => i.k === 'rest')) { tired++; continue; }
    E.byEmp[a.empId] = [...(E.byEmp[a.empId] || []), { date, shiftId: st.id, empId: a.empId }];
    list.push({ date, st, e: D.eById[a.empId] });
  }
  return { list, cant, tired, any: src.length > 0 };
}
export const canCopy = (ctx, ws) => plan(ctx, ws).list.length > 0;

export function copyPrev(ctx, ws) {
  const { list, cant, tired, any } = plan(ctx, ws);
  if (!list.length) { toast(any ? cant || tired ? 'אין מה להעתיק: מה שנשאר לא מתאים לאילוצים או למנוחה' : 'אין מה להעתיק, הכול כבר משובץ' : 'בשבוע הקודם לא היו שיבוצים'); return; }
  const added = list.map(x => assign(ctx, x.date, x.st, x.e));
  const undo = () => { added.forEach(a => ctx.store.remove('assign', a.id)); toast('ההעתקה בוטלה'); };
  const said = added.length === 1 ? 'הועתק שיבוץ אחד' : `הועתקו ${added.length} שיבוצים`;
  const later = () => toast(said, { kind: 'ok', ms: 6000, action: 'ביטול', onAction: undo });
  ui.haptic(18);
  const holes = missing(ctx, ws).reduce((s, x) => s + x.n, 0);
  if (!holes && !cant && !tired) { later(); return; }
  let chosen = false;
  const left = n => (n === 1 ? 'שיבוץ אחד לא הועתק' : `${n} שיבוצים לא הועתקו`);
  modal({
    title: said,
    body: h('div', { class: 'm-schedule' },
      cant ? h('p', { class: 'pub-line' }, `${left(cant)}, כי הוגש שם "אי אפשר".`) : null,
      tired ? h('p', { class: 'pub-line' }, `${left(tired)}, כי לא היו נשארות 8 שעות מנוחה.`) : null,
      h('p', { class: 'pub-line' }, holes ? `${ui.plural(holes, 'נשאר עוד מקום אחד ריק', 'מקומות עוד ריקים')}. השיבוץ האוטומטי יציע מי מתאים, ולא נוגע במה שכבר הועתק.` : 'כל המקומות מאוישים.')),
    onClose: () => { if (!chosen) later(); }, // closing it any other way still leaves a way back
    actions: [
      { label: 'ביטול ההעתקה', kind: 'ghost', onClick: () => { chosen = true; undo(); } },
      holes ? { label: 'השלמת החסרים', kind: 'gold', onClick: close => { chosen = true; close(); openAuto(ctx, ws, { onCancel: later }); } } : { label: 'סיום', kind: 'primary' },
    ],
  });
}
