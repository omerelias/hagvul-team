// "שיבוץ אוטומטי": the sheet that shows what the scheduler suggests, and applying it (with undo).
import * as ui from '../../ui/index.js';
import { S, reassign, unassign } from './data.js';
import { plan } from './plan.js';
import { withC } from './parts.js';
import { dm, firstName, fmtH, plural, shiftEmoji } from './time.js';

const { h, mount, toast, modal, empty } = ui;

function applyPlan(ctx, P) {
  const removed = P.removes.map(r => unassign(ctx, r));
  const ids = [];
  P.adds.forEach((a, i) => {
    const doc = { id: a.id, date: a.date, shiftId: a.shiftId, empId: a.empId };
    if (a.job) doc.job = a.job;
    ctx.store.put('assign', doc);
    S.recent.set(a.id, Date.now() + Math.min(i, 40) * 35);
    ids.push(a.id);
  });
  ui.haptic(20);
  toast(P.adds.length ? `${P.adds.length === 1 ? 'נוסף שיבוץ אחד' : `נוספו ${P.adds.length} שיבוצים`} ✨` : 'הסידור עודכן', {
    kind: 'ok', ms: 7000, action: 'ביטול',
    onAction: () => { ids.forEach(id => ctx.store.remove('assign', id)); removed.forEach(r => reassign(ctx, r)); toast('בוטל, הכול חזר כמו שהיה'); },
  });
}

export function openAuto(ctx, ws) {
  if (!ctx.isManager()) return;
  let rebuild = false, P = null;
  const body = h('div', { class: 'm-schedule sch-auto' });
  let applyBtn = null;
  const paint = () => {
    P = plan(ctx, ws, rebuild);
    const D = P.D;
    const nothing = !P.adds.length && !P.removes.length;
    const seg = h('div', { class: 'sch-seg sch-seg-full' },
      h('button', { class: rebuild ? '' : 'on', onClick: () => { rebuild = false; paint(); } }, 'השלמת החסרים'),
      h('button', { class: rebuild ? 'on' : '', onClick: () => { rebuild = true; paint(); } }, 'לבנות מחדש'));
    const parts = [seg];
    const left = P.removes.filter(r => !D.activeIds.has(r.empId)).length;
    if (left && !rebuild) parts.push(h('p', { class: 'sch-warnline soft' }, `👋 ${left === 1 ? 'שיבוץ אחד של מי שכבר לא בצוות מתפנה' : `${left} שיבוצים של מי שכבר לא בצוות מתפנים`} למישהו אחר.`));
    if (rebuild) parts.push(h('p', { class: 'sch-warnline' }, `⚠️ כל השיבוצים ${P.fillFrom === D.ws ? 'של השבוע' : 'מהמשמרת הבאה והלאה'} יימחקו, והכול ייבנה מאפס.`));
    if (D.days[6] < ui.todayISO()) {
      parts.push(empty('🕰️', 'השבוע הזה כבר מאחורינו. אפשר לשבץ רק מהיום והלאה.'));
    } else if (!P.cands.length) {
      parts.push(empty('👥', 'אין עדיין עובדים לשבץ. מוסיפים את הצוות, והשיבוץ עושה את השאר.', h('button', { class: 'btn primary', onClick: () => ctx.editEmployee(null) }, '+ עובד/ת חדש/ה')));
    } else if (!P.totalOpen && !P.removes.length) {
      parts.push(empty('👌', 'הכול כבר משובץ! אין משמרות חסרות השבוע.'));
    } else {
      parts.push(h('div', { class: 'sch-auto-hero' },
        h('div', { class: 'sch-auto-big' }, P.adds.length ? (P.adds.length === 1 ? 'נוסף שיבוץ אחד' : `נוספו ${P.adds.length} שיבוצים`) : 'אין שיבוצים חדשים',
          P.missingSlots ? h('span', { class: 'sch-auto-miss' }, `, ${plural(P.missing.length, 'משמרת אחת חסרה', 'משמרות חסרות')} אנשים`) : h('span', { class: 'sch-auto-ok' }, ' · הכול מאויש 🎉')),
        h('div', { class: 'kpis' },
          h('div', { class: 'kpi' }, h('b', { class: 'num' }, '+' + P.adds.length), h('span', 'שיבוצים')),
          h('div', { class: 'kpi' }, h('b', null, String(P.missingSlots)), h('span', 'מקומות חסרים')),
          h('div', { class: 'kpi' }, h('b', { class: 'num' }, P.prefT ? `${P.prefH}/${P.prefT}` : '—'), h('span', 'בקשות "מעדיף"')),
          P.removes.length ? h('div', { class: 'kpi' }, h('b', { class: 'num' }, '−' + P.removes.length), h('span', 'יוסרו')) : null)));
      // per day diff
      const byDay = {};
      for (const a of P.adds) ((byDay[a.date] ||= {})[a.shiftId] ||= { add: [], rem: [], miss: null }).add.push(a);
      for (const r of P.removes) ((byDay[r.date] ||= {})[r.shiftId] ||= { add: [], rem: [], miss: null }).rem.push(r);
      for (const m of P.missing) ((byDay[m.date] ||= {})[m.st.id] ||= { add: [], rem: [], miss: null }).miss = m;
      const dayEls = D.days.filter(d => byDay[d]).map(d => h('div', { class: 'sch-diff-day' },
        h('div', { class: 'sch-diff-dh' }, `${ui.DAYS[ui.dayOfWeek(d)]} `, h('span', { class: 'num muted' }, dm(d))),
        D.types.filter(st => byDay[d][st.id]).map(st => {
          const x = byDay[d][st.id];
          return withC(h('div', { class: 'sch-diff-row' },
            h('span', { class: 'sch-diff-st' }, shiftEmoji(st), ' ', st.name),
            h('div', { class: 'sch-diff-ppl' },
              x.add.map(a => h('span', { class: 'sch-tag add' }, '+ ', firstName(D.eById[a.empId]?.name), a.pref ? ' 🟢' : '')),
              x.rem.map(r => h('span', { class: 'sch-tag rem' }, firstName(D.eById[r.empId]?.name))),
              x.miss ? h('span', { class: 'sch-tag miss', title: x.miss.reason }, `חסר ${x.miss.n} · ${x.miss.reason}`) : null)), st.color);
        })));
      if (dayEls.length) parts.push(h('div', { class: 'sch-diff' }, dayEls));
      // load bars
      const maxH = Math.max(8, ...P.load.map(l => Math.max(l.h, l.max * 8)));
      parts.push(h('div', { class: 'sch-load' },
        h('div', { class: 'sch-load-t' }, '⚖️ חלוקת השעות אחרי השיבוץ'),
        P.load.map(l => h('div', { class: 'sch-load-row' },
          h('span', { class: 'sch-load-n' }, firstName(l.e.name)),
          h('div', { class: 'sch-bar' }, h('i', { style: { width: (l.h / maxH * 100) + '%' } }), h('b', { style: { insetInlineStart: (l.max * 8 / maxH * 100) + '%' } })),
          h('span', { class: 'sch-load-v num' }, `${fmtH(l.h)}h · ${l.n}/${l.max}`)))));
      if (P.missingSlots) parts.push(h('div', { class: 'sch-auto-more' }, h('span', { class: 'muted' }, 'חסרות ידיים? עובד/ת חדש/ה נכנס/ת מיד לחישוב.'),
        h('button', { class: 'btn ghost sm', onClick: async () => { await ctx.editEmployee(null); paint(); } }, '+ עובד/ת')));
      parts.push(h('p', { class: 'muted sch-auto-foot' }, 'מכבדים "לא יכול", מקסימום משמרות, משמרת אחת ביום ו-8 שעות מנוחה (בלי בוקר אחרי לילה). הסידור נשאר טיוטה עד שמפרסמים.'));
    }
    mount(body, parts);
    if (applyBtn) { applyBtn.disabled = nothing; applyBtn.textContent = nothing ? 'אין מה להחיל' : rebuild ? 'לבנות מחדש ✓' : 'החלה ✓'; }
  };
  const m = modal({
    title: '✨ שיבוץ אוטומטי', wide: true, body,
    actions: [{ label: 'ביטול', kind: 'ghost' }, { label: 'החלה ✓', kind: 'gold', onClick: () => { if (P && (P.adds.length || P.removes.length)) applyPlan(ctx, P); } }],
  });
  applyBtn = m.el.querySelector('.modal-actions .btn.gold');
  paint();
}
