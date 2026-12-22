// "היום": the day's checks, marked with one tap, and the sheet of a single check.
import * as ui from '../../ui/index.js';
import { S, CHECK_FIXES, FREQ, slotOf, isEvening, periodFor, logId, monthName, nowISO, myName, areaOf, getLog, okLog, actionsAll, MARK_HOURS, canCancel, canEditNote, isMine, change } from './common.js';
import { todayStatus, tempStatus, pestStatus, countdown, streak } from './status.js';
import { pill, num, closeSheetOf, longPress, confetti, docsLink } from './dom.js';
import { checkCorrections } from './corrections.js';
import { editCheck } from './setup.js';
const { h, mount, toast } = ui;

function celebrateIfDone(ctx, before) {
  const after = todayStatus(ctx);
  if (before.total && before.done < before.total && after.done >= after.total) {
    setTimeout(() => { confetti(); toast('✨ כל הבדיקות של היום בוצעו! כל הכבוד צוות', { kind: 'ok', ms: 4200 }); }, 120);
    return true;
  }
  return false;
}
const newLog = (ctx, c, day, ok, note) => ({ id: logId(c, day), period: periodFor(c.freq, day), checkId: c.id, ok, by: myName(ctx), byId: (ctx.me() || {}).id, at: nowISO(), note });
function toggleCheck(ctx, c, log, day) {
  const store = ctx.store;
  const id = logId(c, day);
  if (log && log.ok === false) return checkSheet(ctx, c, log, day);
  if (okLog(log)) {
    if (!canCancel(ctx, log, MARK_HOURS)) return checkSheet(ctx, c, log, day); // someone else's: shows who
    store.remove('checkLogs', id);
    // putting back the very same document keeps the name and the time on it
    toast('הסימון בוטל', { action: 'החזרה', onAction: () => {
      const now = store.get('checkLogs', id);
      // it closed a reported problem: that one is back by now, and whoever puts the mark back knows about it
      const seen = log.prev ? log.prev.at : S.over.get(id);
      if (!now) store.put('checkLogs', log, seen ? { seen } : undefined);
      else if (now.ok === false && log.prev) store.put('checkLogs', newLog(ctx, c, day, true, log.note)); // the report under it came back: fixed, again
    } });
    return;
  }
  const before = todayStatus(ctx);
  store.put('checkLogs', newLog(ctx, c, day, true, ''));
  S.just = c.id; setTimeout(() => { if (S.just === c.id) S.just = null; }, 700);
  ui.haptic(12);
  celebrateIfDone(ctx, before);
}

function checkSheet(ctx, c, log, day) {
  const store = ctx.store, id = logId(c, day);
  const ta = h('textarea', { rows: 3, placeholder: 'מה ראינו? מה עשינו?' });
  ta.value = log && log.note ? log.note : '';
  const chips = h('div', { class: 'chips' }, CHECK_FIXES.map(t => h('button', { type: 'button', class: 'chip', onClick: () => { ta.value = ta.value ? ta.value.replace(/\s*$/, '') + ' · ' + t : t; } }, t)));
  const wasBad = log && log.ok === false;
  const cancel = !!log && canCancel(ctx, log, MARK_HOURS), locked = okLog(log) && !canEditNote(ctx, log);
  if (locked) ta.value = ''; // the note belongs to whoever marked it; here one can only report a problem
  const body = h('div', { class: 'm-safety sheet-ck' },
    h('div', { class: 'row wrap', style: { gap: '6px', marginBottom: '10px' } },
      pill(areaOf(c.area).emoji + ' ' + areaOf(c.area).id), c.ref && pill('סעיף ' + c.ref, 'info'), pill(FREQ[c.freq || 'daily'])),
    wasBad && h('div', { class: 'bad-note' }, h('b', '⚠️ סומן כלא תקין'), h('div', `${log.by || ''} · ${ui.fmtTime(log.at)}`), log.note && h('div', log.note)),
    okLog(log) && h('p', { class: 'muted', style: { marginBottom: '10px' } }, `✓ בוצע ע״י ${log.by || '—'} · ${ui.fmtDateTime(log.at)}`),
    okLog(log) && log.note && locked && h('p', { class: 'ck-note', style: { marginBottom: '10px' } }, log.note),
    log && !cancel && h('p', { class: 'ck-lock' }, '🔒 ', isMine(ctx, log) ? 'עברה יממה מהסימון, אז רק מנהל/ת יכול/ה לבטל אותו.' : log.byId ? `לבטל את הסימון יכול/ה רק ${log.by || 'מי שסימן/ה'} (ביממה הראשונה) או מנהל/ת.` : 'לבטל את הסימון יכול/ה רק מנהל/ת.'),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, locked ? 'ראיתם שמשהו לא תקין?' : 'הערה'), ta),
    h('div', { style: { marginTop: '10px' } }, chips),
    cancel && h('button', { class: 'btn ghost sm', type: 'button', style: { marginTop: '12px' }, onClick: e => {
      store.remove('checkLogs', id); closeSheetOf(e.currentTarget); toast('הסימון נמחק');
    } }, 'מחיקת הסימון'),
    checkCorrections(ctx, id));
  ui.modal({
    title: c.title, body,
    actions: [
      { label: '⚠️ לא תקין', kind: 'danger', onClick: () => {
        const note = ta.value.trim();
        if (!note) { ta.classList.add('bad'); ta.focus(); toast('מה לא תקין? כמה מילים מספיקות', { kind: 'warn' }); return false; }
        store.put('checkLogs', newLog(ctx, c, day, false, note));
        ui.haptic(30);
        toast('נרשם כלא תקין — מופיע בהתראות', { kind: 'warn', action: 'לעדכן בווצאפ', onAction: () => ui.shareText(`⚠️ בטיחות מזון · לא תקין\n${c.title}${c.ref ? ` (סעיף ${c.ref})` : ''}\n${note}\n— ${myName(ctx)}`) });
      } },
      locked ? { label: 'סגירה', kind: 'primary' } : { label: wasBad ? '✓ תוקן' : okLog(log) ? 'שמירה' : '✓ תקין', kind: 'primary', onClick: () => {
        const note = ta.value.trim();
        // already done: only the note changes, the person who did it keeps the credit
        if (okLog(log)) { if (note !== (log.note || '') && change(store, 'checkLogs', id, { note })) toast('ההערה נשמרה', { kind: 'ok' }); return; }
        const now = getLog(store, c, day); // someone may have marked it while this sheet was open
        if (!log && okLog(now) && !note) { toast(`${now.by || 'מישהו'} כבר סימן/ה`); return; }
        const prev = wasBad ? log : null;
        if (prev) S.over.set(id, prev.at);
        const before = todayStatus(ctx);
        store.put('checkLogs', newLog(ctx, c, day, true, prev ? `תוקן${note && note !== prev.note ? ': ' + note : ''} (היה: ${prev.note})` : note));
        if (!celebrateIfDone(ctx, before) && wasBad) toast('👏 תוקן ונרשם', { kind: 'ok' });
      } },
    ],
  });
}

function checkRow(ctx, c, day, { showWhen = true } = {}) {
  const log = getLog(ctx.store, c, day);
  const done = okLog(log), bad = log && log.ok === false;
  const box = h('span', { class: 'check' + (done ? ' on' : '') + (bad ? ' x' : '') + (S.just === c.id ? ' just' : '') }, done ? '✓' : bad ? '!' : '');
  const sub = [];
  if (done) sub.push(h('span', { class: 'by' }, `✓ ${log.by || ''} · ${c.freq && c.freq !== 'daily' ? ui.DAYS_SHORT[new Date(log.at).getDay()] + ' ' : ''}`, num(ui.fmtTime(log.at))));
  else if (bad) sub.push(h('span', { class: 'by bad' }, `⚠️ לא תקין · ${log.by || ''}`));
  else {
    if (showWhen && c.when && c.when !== 'any') sub.push(h('span', { class: 'when ' + c.when }, c.when === 'open' ? '☀️ פתיחה' : '🌙 סגירה'));
  }
  if (c.ref) sub.push(h('span', { class: 'ref' }, 'סעיף ', num(c.ref)));
  const more = h('button', { class: 'more', type: 'button', 'aria-label': 'הערה / לא תקין', onClick: e => { e.stopPropagation(); checkSheet(ctx, c, log, day); } }, '⋯');
  const row = h('div', { class: 'ck' + (done ? ' done' : '') + (bad ? ' bad' : ''), role: 'button', tabindex: '0', 'aria-pressed': done ? 'true' : 'false' },
    box,
    h('div', { class: 'ck-main' }, h('div', { class: 'ck-title' }, c.title), sub.length ? h('div', { class: 'ck-sub' }, sub) : null,
      log && log.note ? h('div', { class: 'ck-note' }, log.note) : null),
    more);
  const wasLong = longPress(row, () => checkSheet(ctx, c, getLog(ctx.store, c, day), day));
  row.addEventListener('click', () => { if (wasLong()) return; toggleCheck(ctx, c, getLog(ctx.store, c, day), day); });
  row.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleCheck(ctx, c, getLog(ctx.store, c, day), day); } });
  return row;
}

export function renderToday(el, ctx) {
  const store = ctx.store;
  const st = todayStatus(ctx);
  if (!st.checks.length) {
    mount(el, ui.empty('🧼', 'עוד אין רשימת בדיקות. ברגע שמגדירים — כל משמרת מסמנת כאן בטפיחה.',
      ctx.isManager() ? h('button', { class: 'btn primary', onClick: () => editCheck(ctx, null) }, '+ בדיקה ראשונה') : h('p', { class: 'muted' }, 'מנהל/ת יכול/ה להגדיר את הבדיקות.')));
    return;
  }
  const tp = tempStatus(ctx);
  const acts = actionsAll(store).filter(a => a.status !== 'done');
  const ps = pestStatus(ctx);
  const day = st.day;
  const all = st.total && st.done >= st.total;
  const streakN = streak(store, st.daily);
  const who = Object.entries(st.doneBy).sort((a, b) => b[1] - a[1]).slice(0, 3);

  const hero = h('div', { class: 'card hero-ck' + (all ? ' good' : '') },
    h('div', { class: 'row', style: { alignItems: 'center' } },
      ui.ring(st.pct, `${Math.round(st.pct * 100)}%`, 92),
      h('div', { class: 'grow' },
        h('div', { class: 'hero-k' }, all ? '✨ הכול בוצע להיום' : st.remaining.length === 1 ? 'נשארה בדיקה אחת' : `נשארו ${st.remaining.length} בדיקות`),
        h('div', { class: 'muted' }, `${ui.fmtDayDate(day)} · ${isEvening() ? 'משמרת ערב' : 'משמרת בוקר'} · `, num(`${st.done}/${st.total}`)),
        h('div', { class: 'row wrap', style: { gap: '6px', marginTop: '6px' } },
          streakN >= 2 && pill(`🔥 ${streakN} ימים ברצף`, 'gold'),
          who.length ? h('span', { class: 'who-did' }, 'סימנו: ' + who.map(([n, k]) => `${n.split(' ')[0]} (${k})`).join(', ')) : null))),
    h('div', { class: 'stat-links' },
      tp.rows.length ? h('button', { class: 'sl' + (tp.alerts.length ? ' bad' : tp.missing.length ? ' warn' : ' ok'), onClick: () => ctx.nav('safety/temps') },
        h('span', '🌡️'), tp.alerts.length ? (tp.alerts.length === 1 ? 'חריגה אחת' : `${tp.alerts.length} חריגות`) : tp.missing.length ? `${tp.missing.length} לרישום` : 'טמפ׳ ✓') : null,
      h('button', { class: 'sl' + (acts.some(a => countdown(a.due).kind === 'bad') ? ' bad' : acts.length ? ' warn' : ' ok'), onClick: () => ctx.nav('safety/actions') },
        h('span', '🛠️'), acts.length ? (acts.length === 1 ? 'ליקוי אחד' : `${acts.length} ליקויים`) : 'ליקויים ✓'),
      h('button', { class: 'sl' + (ps.cd && ps.cd.d < 0 ? ' bad' : ps.due || !ps.last ? ' warn' : ' ok'), onClick: () => ctx.nav('safety/pest') },
        h('span', '🐜'), ps.cd ? (ps.cd.d < 0 ? 'הדברה באיחור' : `הדברה ${ps.cd.d === 0 ? 'היום' : 'בעוד ' + ps.cd.d + ' ימ׳'}`) : 'הדברה')));

  const alertCard = st.bad.length ? h('div', { class: 'card alert' },
    h('div', { class: 'card-head' }, h('h3', `⚠️ ${st.bad.length === 1 ? 'דבר אחד לא תקין' : st.bad.length + ' דברים לא תקינים'}`)),
    st.bad.map(({ c, l }) => h('button', { class: 'bad-li', onClick: () => checkSheet(ctx, c, l, day) },
      h('b', c.title), h('span', { class: 'muted' }, ` — ${l.note || ''}`), h('span', { class: 'fix' }, 'תוקן? ›')))) : null;

  const cnt = w => st.daily.filter(c => w === 'all' || c.when === w || !c.when || c.when === 'any').filter(c => !okLog(getLog(store, c, day))).length;
  if (S.filter == null) { const w = slotOf(Date.now()) === 'am' ? 'open' : 'close'; S.filter = cnt(w) && cnt(w) < cnt('all') ? w : 'all'; }
  const filters = h('div', { class: 'chips filt' }, [['all', 'הכול'], ['open', '☀️ פתיחה'], ['close', '🌙 סגירה']].map(([k, l]) => {
    const n = cnt(k);
    return h('button', { class: 'chip' + (S.filter === k ? ' on' : ''), onClick: () => { S.filter = k; renderToday(el, ctx); } }, l, n ? h('span', { class: 'cnt' }, n) : h('span', { class: 'cnt ok' }, '✓'));
  }));

  const groups = [];
  const shown = st.daily.filter(c => S.filter === 'all' || c.when === S.filter || !c.when || c.when === 'any');
  const shownDone = shown.length && shown.every(c => okLog(getLog(store, c, day)));
  if (!shownDone) S.showDone = false;
  if (shownDone && !S.showDone) {
    groups.push(h('button', { class: 'card good all-done', onClick: () => { S.showDone = true; renderToday(el, ctx); } },
      h('span', { class: 'ad-ico' }, '✓'),
      h('span', { class: 'grow' }, h('b', S.filter === 'all' ? `כל ${shown.length} הבדיקות היומיות בוצעו` : `כל בדיקות ה${S.filter === 'open' ? 'פתיחה' : 'סגירה'} בוצעו (${shown.length})`),
        h('span', { class: 'muted' }, 'טפיחה להצגת הרשימה')),
      h('span', { class: 'chev' }, '⌄')));
  }
  if (shownDone && S.showDone) groups.push(h('button', { class: 'btn ghost sm hide-done', onClick: () => { S.showDone = false; renderToday(el, ctx); } }, 'הסתרת הבדיקות שבוצעו ⌃'));
  for (const a of shownDone && !S.showDone ? [] : [...new Set(shown.map(c => c.area || 'כללי'))]) {
    const list = shown.filter(c => (c.area || 'כללי') === a);
    const doneN = list.filter(c => okLog(getLog(store, c, day))).length;
    const allDone = doneN === list.length;
    const open = !allDone || S.openAreas.has(a);
    const A = areaOf(a);
    groups.push(h('div', { class: 'grp' + (allDone ? ' all' : '') },
      h('button', { class: 'grp-head', onClick: () => { if (!allDone) return; S.openAreas.has(a) ? S.openAreas.delete(a) : S.openAreas.add(a); renderToday(el, ctx); } },
        h('span', { class: 'grp-emoji' }, A.emoji), h('span', { class: 'grp-name' }, A.id),
        h('span', { class: 'grp-bar' }, h('i', { style: { width: (list.length ? doneN / list.length * 100 : 0) + '%' } })),
        allDone ? pill('✓ הכול', 'ok') : pill(`${doneN}/${list.length}`), allDone ? h('span', { class: 'chev' + (open ? ' up' : '') }, '⌄') : null),
      open ? h('div', { class: 'card ck-card' }, list.map(c => checkRow(ctx, c, day))) : null));
  }
  if (!shown.length) groups.push(ui.empty('🌤️', 'אין בדיקות יומיות בסינון הזה.'));

  const weekly = st.checks.filter(c => c.freq === 'weekly');
  const monthly = st.checks.filter(c => c.freq === 'monthly');
  const ws = ui.weekStart(day);
  const periodic = [];
  if (weekly.length) {
    const d = weekly.filter(c => okLog(getLog(store, c, day))).length;
    periodic.push(ui.section(h('span', 'השבוע ', h('small', { class: 'per' }, num(`${ui.fmtDate(ws)}–${ui.fmtDate(ui.addDays(ws, 6))}`)), ' ', pill(`${d}/${weekly.length}`, d === weekly.length ? 'ok' : '')),
      h('div', { class: 'card ck-card' }, weekly.map(c => checkRow(ctx, c, day, { showWhen: false })))));
  }
  if (monthly.length) {
    const d = monthly.filter(c => okLog(getLog(store, c, day))).length;
    periodic.push(ui.section(h('span', monthName(day.slice(0, 7)), ' ', h('small', { class: 'per' }, 'פעם בחודש'), ' ', pill(`${d}/${monthly.length}`, d === monthly.length ? 'ok' : '')),
      h('div', { class: 'card ck-card' }, monthly.map(c => checkRow(ctx, c, day, { showWhen: false })))));
  }

  mount(el, hero, alertCard, h('div', { class: 'hint-line' }, 'טפיחה = בוצע · לחיצה ארוכה או ⋯ = הערה / לא תקין'), filters, groups, periodic, docsLink(ctx));
}
