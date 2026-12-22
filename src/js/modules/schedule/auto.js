// "שיבוץ אוטומטי": the sheet that shows what the scheduler suggests, and applying it (with undo).
import * as ui from '../../ui/index.js';
import { peopleBox } from './auto-people.js';
import { S, reassign, unassign } from './data.js';
import { plan } from './plan.js';
import { dm, firstName, plural, upcoming } from './time.js';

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
  toast(P.adds.length ? (P.adds.length === 1 ? 'נוסף שיבוץ אחד' : `נוספו ${P.adds.length} שיבוצים`) : 'הסידור עודכן', {
    kind: 'ok', ms: 7000, action: 'ביטול',
    onAction: () => { ids.forEach(id => ctx.store.remove('assign', id)); removed.forEach(r => reassign(ctx, r)); toast('בוטל, הכול חזר כמו שהיה'); },
  });
}

// the whole result in one honest line
function headline(P, rebuild) {
  const n = P.adds.length + (rebuild ? P.kept : 0), miss = P.missingSlots;
  const left = !miss ? 'הכול מאויש' : n ? (miss === 1 ? 'יישאר מקום אחד חסר' : `יישארו ${miss} חסרים`) : (miss === 1 ? 'חסר מקום אחד' : `חסרים ${miss}`);
  if (!n) return miss ? ['אין למי לתת עוד משמרות', left] : P.removes.length ? ['מתפנים מקומות', left] : ['הכול כבר משובץ', ''];
  return [rebuild ? `סידור חדש: ${plural(n, 'שיבוץ אחד', 'שיבוצים')}` : `אפשר להוסיף ${plural(n, 'שיבוץ אחד', 'שיבוצים')}`, left];
}

// like: start from the people of the week before (offered on the home screen and here)
export function openAuto(ctx, ws, { like = false, onCancel = null } = {}) {
  if (!ctx.isManager()) return;
  let applied = false;
  let mode = like ? 'like' : 'fill', timer = null, applyBtn = null;
  const why = new Set(); // which empty places show their reason
  const people = peopleBox(ctx, () => { clearTimeout(timer); timer = setTimeout(paint, 60); });
  const compute = () => plan(ctx, ws, { rebuild: mode === 'rebuild', like: mode === 'like', caps: people.caps() });
  const segEl = h('div'), top = h('div'), result = h('div'), sum = h('button', { class: 'tm-sum', onClick: () => result.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) });
  const body = h('div', { class: 'm-schedule m-team tm-auto' }, segEl, top, people.el, result, sum);

  // what people wrote is read before the machine decides
  function words(P) {
    const said = P.cands.map(e => [e, ((P.D.avail[e.id] || {}).note || '').trim()]).filter(x => x[1]);
    const quiet = P.cands.filter(e => !(P.D.avail[e.id] || {}).submittedAt);
    return [
      said.length ? h('div', { class: 'tm-notes' }, h('div', { class: 'tm-k' }, 'כדאי לקרוא לפני', h('small', 'השיבוץ לא קורא הערות')), said.map(([e, t]) => h('p', h('b', firstName(e.name) + ': '), t))) : null,
      quiet.length ? h('p', { class: 'muted tm-quiet' }, quiet.length === P.cands.length ? 'עוד לא הוגשו אילוצים לשבוע הזה.' : `בלי אילוצים עדיין: ${quiet.map(e => firstName(e.name)).join(', ')}`) : null];
  }
  const shortage = s => h('div', { class: 'card warn tm-short' },
    h('p', h('b', `צריך ${s.need}, לצוות הזה יש מקום ל-${s.have}.`), ` ${s.people === 1 ? 'חסר בערך איש צוות אחד' : `חסרים בערך ${s.people} אנשים`}, או להוריד כמה צריך.`),
    h('div', { class: 'row wrap' }, h('button', { class: 'btn ghost', onClick: () => ctx.addTeam({ back: true }) }, '+ אנשים לצוות'), h('button', { class: 'btn ghost', onClick: () => ctx.nav('schedule/types') }, 'כמה צריך בכל יום')));
  function days(P) {
    const D = P.D, by = {}, cell = (d, s) => (by[d] ||= {})[s] ||= { add: [], rem: [], miss: null };
    for (const a of P.adds) cell(a.date, a.shiftId).add.push(a);
    for (const r of P.removes) cell(r.date, r.shiftId).rem.push(r);
    for (const m of P.missing) cell(m.date, m.st.id).miss = m;
    const miss = (d, x) => {
      const k = d + x.miss.st.id, t = `חסר ${x.miss.n}`;
      if (P.short) return h('span', { class: 'sch-tag miss' }, t);
      return h('button', { class: 'sch-tag miss tm-why', 'aria-expanded': why.has(k) ? 'true' : 'false', onClick: () => { why.has(k) ? why.delete(k) : why.add(k); paint(); } }, why.has(k) ? `${t}: ${x.miss.reason}` : `${t} · למה?`);
    };
    return h('div', { class: 'sch-diff' }, D.days.filter(d => by[d]).map(d => h('div', { class: 'sch-diff-day' },
      h('div', { class: 'sch-diff-dh' }, `${ui.DAYS[ui.dayOfWeek(d)]} `, h('span', { class: 'num muted' }, dm(d))),
      D.types.filter(st => by[d][st.id]).map(st => {
        const x = by[d][st.id];
        return h('div', { class: 'sch-diff-row' }, h('span', { class: 'sch-diff-st' }, st.name),
          h('div', { class: 'sch-diff-ppl' },
            x.add.map(a => h('span', { class: 'sch-tag add' }, firstName(D.eById[a.empId]?.name), a.pref ? h('i', { class: 'sch-pref' }) : null)),
            x.rem.map(r => h('span', { class: 'sch-tag rem' }, firstName(D.eById[r.empId]?.name))),
            x.miss && miss(d, x)));
      }))));
  }

  function paint() {
    const past = ui.addDays(ws, 6) < ui.todayISO(), nobody = !ctx.employees().length;
    let P = compute();
    const D = P.D, prev = ctx.store.list('assign').some(a => a.date >= ui.addDays(ws, -7) && a.date < ws);
    const modes = [['fill', 'להשלים'], prev && ['like', 'כמו בשבוע הקודם'], D.week.some(a => upcoming(a.date, D.tById[a.shiftId])) && ['rebuild', 'מההתחלה']].filter(Boolean);
    if (!modes.some(m => m[0] === mode)) { mode = 'fill'; P = compute(); }
    const rebuild = mode === 'rebuild', full = !rebuild && !P.totalOpen && !P.removes.length, none = past || nobody || full;
    const nothing = none || (!P.adds.length && !P.removes.length), left = P.removes.filter(r => !D.activeIds.has(r.empId)).length;
    mount(segEl, !past && !nobody && modes.length > 1 && (!full || modes.length > 2 || modes[1][0] === 'rebuild') ? h('div', { class: 'sch-seg sch-seg-full' }, modes.map(([id, t]) => h('button', { class: mode === id ? 'on' : '', 'aria-pressed': mode === id ? 'true' : 'false', onClick: () => { mode = id; paint(); } }, t))) : null);
    mount(top,
      left && !rebuild ? h('p', { class: 'sch-warnline soft' }, `${left === 1 ? 'שיבוץ אחד של מי שכבר לא בצוות מתפנה' : `${left} שיבוצים של מי שכבר לא בצוות מתפנים`} למישהו אחר.`) : null,
      rebuild ? h('p', { class: 'sch-warnline' }, `כל השיבוצים ${P.fillFrom === D.ws ? 'של השבוע' : 'מהמשמרת הבאה והלאה'} יימחקו, והכול ייבנה מההתחלה.`) : null);
    people.el.hidden = sum.hidden = none;
    people.show(P.load);
    if (past) mount(result, empty('clock', 'השבוע הזה כבר מאחורינו. אפשר לשבץ רק מהיום והלאה.'));
    else if (nobody) mount(result, empty('users', 'אין עדיין את מי לשבץ. מוסיפים את הצוות, והשיבוץ עושה את השאר.', h('button', { class: 'btn primary', onClick: () => ctx.addTeam({ back: true }) }, '+ אנשים לצוות')));
    else if (full) mount(result, empty('checks', 'הכול כבר משובץ, אין מקומות חסרים בשבוע הזה.'));
    else mount(result, words(P), P.short && shortage(P.short),
      nothing && !P.missing.length ? null : [h('div', { class: 'tm-k' }, 'מה ייכנס לסידור'), days(P)],
      P.prefT ? h('p', { class: 'muted tm-pref' }, h('i', { class: 'sch-pref' }), `${P.prefH} מתוך ${P.prefT} בקשות "עדיף" מתקיימות.`) : null,
      h('p', { class: 'muted sch-auto-foot' }, 'שומרים על "אי אפשר", משמרת אחת ביום ו-8 שעות מנוחה, ומשתדלים להשאיר יום חופשי. אחרי השיבוץ אפשר לשנות הכול ביד.'));
    const [a, b] = headline(P, rebuild);
    mount(sum, h('b', a), h('span', { class: P.missingSlots ? 'miss' : 'ok' }, b ? ` · ${b}` : ''),
      h('small', P.short ? `${P.short.people === 1 ? 'חסר בערך איש צוות אחד' : `חסרים בערך ${P.short.people} אנשים`}, מה אפשר לעשות?` : P.missingSlots ? 'איפה חסר, ולמה?' : 'לראות מי באיזה יום'));
    if (applyBtn) { applyBtn.disabled = nothing; applyBtn.textContent = nothing ? 'אין מה לשבץ' : 'לשבץ'; }
  }
  const off = ctx.store.on(['assign', 'employees', 'shiftTypes', 'avail'], () => paint());
  const m = modal({
    title: 'שיבוץ אוטומטי', wide: true, body, onClose: () => { off(); clearTimeout(timer); if (onCancel && !applied) onCancel(); },
    actions: [{ label: 'ביטול', kind: 'ghost' }, { label: 'לשבץ', kind: 'gold', onClick: () => { const P = compute(); if (P.adds.length || P.removes.length) { applied = true; applyPlan(ctx, P); } } }],
  });
  applyBtn = m.el.querySelector('.modal-actions .btn.gold');
  paint();
}
