// בטיחות מזון — the bakery's HACCP self-quality system.
// Born from the 18/11/2026 Health Ministry inspection: daily/weekly/monthly checks, fridge
// temperatures, the inspection's corrective actions, pest control, and a printable log for the inspector.
import * as ui from '../ui.js';
const { h, mount, toast } = ui;

const MID = 'safety';
const DAY_START_H = 5; // the bakery closes ~03:00, so a "work day" runs 05:00 -> 05:00
const AREAS = [
  { id: 'חדר קמח', emoji: '🌾', short: 'קמח' },
  { id: 'מחסן יבשים', emoji: '📦', short: 'יבשים' },
  { id: 'מקררים ומקפיאים', emoji: '🧊', short: 'קירור' },
  { id: 'ייצור ובצקים', emoji: '🥟', short: 'ייצור' },
  { id: 'חדר שטיפה', emoji: '🫧', short: 'שטיפה' },
  { id: 'שירותים', emoji: '🚻', short: 'שירותים' },
  { id: 'חדר אוכל', emoji: '🍽️', short: 'ח׳ אוכל' },
  { id: 'כללי', emoji: '📋', short: 'כללי' },
];
const AREA = Object.fromEntries(AREAS.map((a, i) => [a.id, { ...a, i }]));
const areaOf = name => AREA[name] || { id: name || 'כללי', emoji: '📋', short: name || 'כללי', i: 99 };
const FREQ = { daily: 'כל יום', weekly: 'פעם בשבוע', monthly: 'פעם בחודש' };
const WHEN = { open: 'פתיחה', close: 'סגירה', any: 'במהלך היום' };
const INSPECTION = '18.11.2026';
const BIZ = { address: 'יפת 262, תל אביב-יפו', licence: '103453' };
const TEMP_FIXES = ['הועבר למקרר אחר', 'הדלת נשארה פתוחה — נסגרה', 'כוונן התרמוסטט', 'מדידה חוזרת בעוד 30 דק׳', 'הוזמן טכנאי', 'מוצרים נזרקו'];
const CHECK_FIXES = ['נוקה עכשיו', 'הושלם מלאי', 'דווח למנהל', 'הוזמן תיקון', 'יטופל במשמרת הבאה'];

// module state that survives tab switches
// filter: null = pick by time of day on first open (opening checks in the morning, closing at night)
const S = { filter: null, range: 30, just: null, openAreas: new Set(), tabsScroll: 0, showDone: false, repFull: false };

// ---------- time helpers ----------
const HOUR = 3600e3;
const wdOf = ts => ui.isoDate(new Date(new Date(ts).getTime() - DAY_START_H * HOUR));
const workDay = () => wdOf(Date.now());
const isEvening = () => { const hr = new Date().getHours(); return hr >= 17 || hr < DAY_START_H; };
const slotOf = ts => { const hr = new Date(ts).getHours(); return hr >= DAY_START_H && hr < 15 ? 'am' : 'pm'; };
const periodFor = (freq, day = workDay()) => freq === 'weekly' ? ui.weekStart(day) : freq === 'monthly' ? day.slice(0, 7) : day;
const logId = (c, day) => `${periodFor(c.freq, day)}_${c.id}`;
const monthName = ym => { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('he-IL', { month: 'long' }); };
const fullDate = iso => ui.fmtDate(iso, { day: 'numeric', month: 'numeric', year: 'numeric' });
const fmtT = v => { const n = Math.round(Number(v) * 10) / 10; return (Object.is(n, -0) ? 0 : n).toString(); };
const nowISO = () => new Date().toISOString();
const myName = ctx => (ctx.me() || {}).name || '';
const deg = v => fmtT(v).replace('-', '−') + '°';
const rangeEl = f => [h('span', { class: 'num' }, deg(f.min)), ' עד ', h('span', { class: 'num' }, deg(f.max))];

// ---------- data helpers ----------
const sortChecks = list => list.sort((a, b) => areaOf(a.area).i - areaOf(b.area).i || (a.order ?? 0) - (b.order ?? 0) || String(a.title).localeCompare(String(b.title), 'he'));
const checksAll = store => sortChecks(store.list('checks'));
const isDaily = c => !c.freq || c.freq === 'daily';
const getLog = (store, c, day) => store.get('checkLogs', logId(c, day));
const okLog = l => !!l && l.ok !== false;
const fridgesAll = store => store.list('fridges').sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.name).localeCompare(String(b.name), 'he'));
const inRange = (f, v) => Number(v) >= Number(f.min) && Number(v) <= Number(f.max);
const fridgeEmoji = f => f.kind === 'freezer' ? '❄️' : '🧊';
function tempsByFridge(store) {
  const by = {};
  for (const t of store.list('temps')) (by[t.fridgeId] ||= []).push(t);
  for (const k in by) by[k].sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return by;
}
const actionsAll = store => store.list('actions').sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')) || String(a.ref || '').localeCompare(String(b.ref || ''), 'he', { numeric: true }));
const pestAll = store => store.list('pest').sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

// History-aware check list for the report and the streak: a check added today must not turn
// last month into "missed", and a deleted check still counts for the days it existed.
function checksTimeline(store) {
  const live = new Set(store.list('checks').map(c => c.id));
  return sortChecks(store.list('checks', { includeDeleted: true }).map(c => ({ ...c, _gone: !live.has(c.id) })));
}
const activeOn = (c, d) => (!c.createdAt || wdOf(c.createdAt) <= d) && (!c._gone || wdOf(c._at) > d);

function todayStatus(ctx) {
  const store = ctx.store, day = workDay();
  const checks = checksAll(store);
  const daily = checks.filter(isDaily);
  const remaining = [], bad = [], doneBy = {};
  let done = 0;
  for (const c of checks) {
    const l = getLog(store, c, day);
    if (l && l.ok === false) bad.push({ c, l });
    if (okLog(l) && isDaily(c)) { done++; if (l.by) doneBy[l.by] = (doneBy[l.by] || 0) + 1; }
    else if (isDaily(c)) remaining.push(c);
  }
  return { day, checks, daily, done, total: daily.length, remaining, bad, doneBy, pct: daily.length ? done / daily.length : 0 };
}

function tempStatus(ctx) {
  const store = ctx.store, day = workDay(), slot = slotOf(Date.now());
  const by = tempsByFridge(store);
  const rows = fridgesAll(store).map(f => {
    const list = by[f.id] || [];
    const last = list[list.length - 1] || null;
    const todays = list.filter(t => wdOf(t.at) === day);
    const am = todays.some(t => slotOf(t.at) === 'am'), pm = todays.some(t => slotOf(t.at) === 'pm');
    const fresh = last && Date.now() - new Date(last.at).getTime() < 12 * HOUR;
    const alert = !!(fresh && !inRange(f, last.value));
    return { f, list, last, todays, am, pm, alert, noToday: !todays.length, missingNow: slot === 'am' ? !am : !pm };
  });
  return { rows, slot, alerts: rows.filter(r => r.alert), missing: rows.filter(r => r.missingNow), noToday: rows.filter(r => r.noToday) };
}

function countdown(due) {
  if (!due) return { text: 'בלי תאריך', kind: '' };
  const d = ui.daysBetween(ui.todayISO(), due);
  if (d < 0) return { text: d === -1 ? 'באיחור של יום' : `באיחור ${-d} ימים`, kind: 'bad', d };
  if (d === 0) return { text: 'היום!', kind: 'bad', d };
  if (d === 1) return { text: 'מחר', kind: 'bad', d };
  if (d < 7) return { text: `עוד ${d} ימים`, kind: 'bad', d };
  if (d <= 14) return { text: `עוד ${d} ימים`, kind: 'warn', d };
  return { text: `עוד ${d} ימים`, kind: 'info', d };
}

function pestStatus(ctx) {
  const visits = pestAll(ctx.store);
  const last = visits[0] || null;
  const next = last && last.nextDate ? last.nextDate : null;
  const cd = next ? countdown(next) : null;
  const notUploaded = visits.filter(v => !v.portal);
  return { visits, last, next, cd, notUploaded, due: !!(cd && cd.d <= 7) };
}

function streak(store, daily) {
  if (!daily.length) return 0;
  const tl = checksTimeline(store).filter(isDaily);
  const full = d => { const list = tl.filter(c => activeOn(c, d)); return list.length > 0 && list.every(c => okLog(store.get('checkLogs', `${d}_${c.id}`))); };
  let n = full(workDay()) ? 1 : 0;
  let d = ui.addDays(workDay(), -1);
  for (let i = 0; i < 120 && full(d); i++) { n++; d = ui.addDays(d, -1); }
  return n;
}

// ---------- small DOM helpers ----------
const SVGNS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs = {}) { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; }
const pill = (t, k = '') => h('span', { class: 'pill ' + k }, t);
const num = t => h('span', { class: 'num' }, t);
function closeSheetOf(el) { const b = el && el.closest('.modal-back'); const x = b && b.querySelector('.modal-head .icon-btn'); if (x) x.click(); else if (b) b.remove(); }
function delButton(label, text, onYes) {
  const btn = h('button', { class: 'btn danger ghost block', type: 'button', style: { marginTop: '14px' }, onClick: async () => {
    if (await ui.confirmDialog(text, { danger: true, ok: 'מחיקה' })) { onYes(); closeSheetOf(btn); toast('נמחק'); }
  } }, label);
  return btn;
}
function longPress(el, onLong) {
  let t = null, fired = false, sx = 0, sy = 0;
  const cancel = () => { clearTimeout(t); t = null; };
  el.addEventListener('pointerdown', e => { fired = false; sx = e.clientX; sy = e.clientY; cancel(); t = setTimeout(() => { fired = true; ui.haptic(25); onLong(); }, 520); });
  el.addEventListener('pointerup', cancel); el.addEventListener('pointerleave', cancel); el.addEventListener('pointercancel', cancel);
  el.addEventListener('pointermove', e => { if (Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) > 12) cancel(); });
  el.addEventListener('contextmenu', e => { e.preventDefault(); if (!fired) { fired = true; cancel(); onLong(); } });
  return () => { const f = fired; fired = false; return f; };
}

function sparkline(f, list, w = 128, hh = 42) {
  const pts = list.slice(-14);
  const s = svg('svg', { viewBox: `0 0 ${w} ${hh}`, width: w, height: hh, class: 'spark', 'aria-hidden': 'true' });
  const p = 5;
  const vals = pts.map(t => Number(t.value));
  const lo = Math.min(Number(f.min), ...vals) - 1.5, hi = Math.max(Number(f.max), ...vals) + 1.5;
  const y = v => p + (hi - v) / (hi - lo || 1) * (hh - 2 * p);
  const x = i => pts.length <= 1 ? w / 2 : p + i * (w - 2 * p) / (pts.length - 1);
  s.appendChild(svg('rect', { x: 0, y: y(Number(f.max)), width: w, height: Math.max(2, y(Number(f.min)) - y(Number(f.max))), rx: 4, class: 'band' }));
  if (!pts.length) {
    s.appendChild(svg('line', { x1: p, x2: w - p, y1: hh / 2, y2: hh / 2, class: 'none' }));
    return s;
  }
  if (pts.length > 1) s.appendChild(svg('polyline', { points: pts.map((t, i) => `${x(i).toFixed(1)},${y(Number(t.value)).toFixed(1)}`).join(' '), class: 'line' }));
  pts.forEach((t, i) => {
    const out = !inRange(f, t.value), last = i === pts.length - 1;
    if (out || last) s.appendChild(svg('circle', { cx: x(i), cy: y(Number(t.value)), r: last ? 4 : 3, class: (out ? 'oor' : 'okp') + (last ? ' last' : '') }));
  });
  return s;
}

function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const colors = ['#d4ad55', '#b8913a', '#3d7a4a', '#a2542c', '#f0cf7a', '#8a3b52', '#fdf7ea'];
  const wrap = h('div', { class: 'm-safety confetti', 'aria-hidden': 'true' });
  for (let i = 0; i < 44; i++) {
    const sp = h('i', { style: {
      left: (Math.random() * 100).toFixed(1) + '%', background: colors[i % colors.length],
      animationDelay: (Math.random() * 0.5).toFixed(2) + 's', animationDuration: (1.6 + Math.random() * 1.3).toFixed(2) + 's',
      width: (6 + Math.random() * 6).toFixed(0) + 'px', height: (8 + Math.random() * 8).toFixed(0) + 'px',
      borderRadius: i % 3 ? '2px' : '50%',
    } });
    sp.style.setProperty('--dx', ((Math.random() - 0.5) * 160).toFixed(0) + 'px');
    sp.style.setProperty('--rot', ((Math.random() - 0.5) * 1080).toFixed(0) + 'deg');
    wrap.appendChild(sp);
  }
  wrap.appendChild(h('div', { class: 'burst' }, '✨'));
  document.body.appendChild(wrap);
  setTimeout(() => wrap.remove(), 3200);
}

// ======================================================================
//                               TODAY
// ======================================================================
function celebrateIfDone(ctx, before) {
  const after = todayStatus(ctx);
  if (before.total && before.done < before.total && after.done >= after.total) {
    setTimeout(() => { confetti(); toast('✨ כל הבדיקות של היום בוצעו! כל הכבוד צוות', { kind: 'ok', ms: 4200 }); }, 120);
    return true;
  }
  return false;
}
function toggleCheck(ctx, c, log, day) {
  const store = ctx.store;
  const id = logId(c, day);
  if (log && log.ok === false) return checkSheet(ctx, c, log, day);
  if (okLog(log)) {
    store.remove('checkLogs', id);
    toast('הסימון בוטל', { action: 'החזרה', onAction: () => store.put('checkLogs', { ...log, id }) });
    return;
  }
  const before = todayStatus(ctx);
  store.put('checkLogs', { id, period: periodFor(c.freq, day), checkId: c.id, ok: true, by: myName(ctx), at: nowISO(), note: '' });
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
  const body = h('div', { class: 'm-safety sheet-ck' },
    h('div', { class: 'row wrap', style: { gap: '6px', marginBottom: '10px' } },
      pill(areaOf(c.area).emoji + ' ' + areaOf(c.area).id), c.ref && pill('סעיף ' + c.ref, 'info'), pill(FREQ[c.freq || 'daily'])),
    wasBad && h('div', { class: 'bad-note' }, h('b', '⚠️ סומן כלא תקין'), h('div', `${log.by || ''} · ${ui.fmtTime(log.at)}`), log.note && h('div', log.note)),
    okLog(log) && h('p', { class: 'muted', style: { marginBottom: '10px' } }, `✓ בוצע ע״י ${log.by || '—'} · ${ui.fmtDateTime(log.at)}`),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'הערה'), ta),
    h('div', { style: { marginTop: '10px' } }, chips),
    log && h('button', { class: 'btn ghost sm', type: 'button', style: { marginTop: '12px' }, onClick: e => {
      store.remove('checkLogs', id); closeSheetOf(e.currentTarget); toast('הסימון נמחק');
    } }, 'מחיקת הסימון'));
  ui.modal({
    title: c.title, body,
    actions: [
      { label: '⚠️ לא תקין', kind: 'danger', onClick: () => {
        const note = ta.value.trim();
        if (!note) { ta.classList.add('bad'); ta.focus(); toast('מה לא תקין? כמה מילים מספיקות', { kind: 'warn' }); return false; }
        store.put('checkLogs', { id, period: periodFor(c.freq, day), checkId: c.id, ok: false, by: myName(ctx), at: nowISO(), note });
        ui.haptic(30);
        toast('נרשם כלא תקין — מופיע בהתראות', { kind: 'warn', action: 'לעדכן בווצאפ', onAction: () => ui.shareText(`⚠️ בטיחות מזון · לא תקין\n${c.title}${c.ref ? ` (סעיף ${c.ref})` : ''}\n${note}\n— ${myName(ctx)}`) });
      } },
      { label: wasBad ? '✓ תוקן' : okLog(log) ? 'שמירה' : '✓ תקין', kind: 'primary', onClick: () => {
        const note = ta.value.trim();
        // already done: only the note changes, the person who did it keeps the credit
        if (okLog(log)) { if (note !== (log.note || '')) { store.update('checkLogs', id, { note }); toast('ההערה נשמרה', { kind: 'ok' }); } return; }
        const prev = wasBad ? log : null;
        const before = todayStatus(ctx);
        store.put('checkLogs', { id, period: periodFor(c.freq, day), checkId: c.id, ok: true, by: myName(ctx), at: nowISO(),
          note: prev ? `תוקן${note && note !== prev.note ? ': ' + note : ''} (היה: ${prev.note})` : note });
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

function renderToday(el, ctx) {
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

function docsLink(ctx, sub = 'רישיון עסק, דוח הביקורת, דוחות הדברה — הכול סרוק ומוכן לפקח') {
  if (!ctx.module('docs')) return null; // no dead end while the documents folder isn't installed
  return h('button', { class: 'card doc-link no-print', onClick: () => ctx.nav('docs') },
    h('span', { class: 'doc-emoji' }, '📁'),
    h('span', { class: 'grow' }, h('b', 'תיק המסמכים'), h('span', { class: 'muted' }, sub)),
    h('span', { class: 'arr' }, '‹'));
}

// ======================================================================
//                            TEMPERATURES
// ======================================================================
function openPad(ctx, fridgeId) {
  injectCSS();
  const store = ctx.store;
  if (!fridgesAll(store).length) { toast('עוד אין מקררים ברשימה', { kind: 'warn' }); ctx.nav('safety/temps'); return; }
  const savedNow = new Set();
  const status = () => tempStatus(ctx);
  const nextMissing = exceptId => status().missing.map(r => r.f).find(f => f.id !== exceptId && !savedNow.has(f.id));
  let cur = fridgesAll(store).find(f => f.id === fridgeId) || nextMissing() || fridgesAll(store)[0];
  let buf = '';
  let mode = 'pad';
  let flash = '';
  const wrap = h('div', { class: 'm-safety padw' });
  const onKey = e => {
    if (mode !== 'pad') return;
    if (/^[0-9]$/.test(e.key)) press(e.key);
    else if (e.key === '-' ) press('±');
    else if (e.key === '.' || e.key === ',') press('.');
    else if (e.key === 'Backspace') press('⌫');
    else if (e.key === 'Enter') { e.preventDefault(); save(); }
    else return;
    e.preventDefault();
  };
  const m = ui.modal({ title: '🌡️ רישום טמפרטורה', body: wrap, onClose: () => document.removeEventListener('keydown', onKey) });
  document.addEventListener('keydown', onKey);

  const setFridge = f => { cur = f; buf = f.kind === 'freezer' ? '-' : ''; mode = 'pad'; draw(); };
  const value = () => { const n = parseFloat(buf); return isNaN(n) ? null : n; };
  function press(k) {
    ui.haptic(6);
    if (k === '⌫') buf = buf.slice(0, -1);
    else if (k === '±') buf = buf.startsWith('-') ? buf.slice(1) : '-' + buf;
    else if (k === '.') { if (!buf.includes('.')) buf = (buf === '' || buf === '-' ? buf + '0' : buf) + '.'; }
    else {
      const dec = buf.split('.')[1];
      if (dec != null && dec.length >= 1) return;
      if (buf.replace('-', '').replace('.', '').length >= 3) return;
      buf = (buf === '0' ? '' : buf === '-0' ? '-' : buf) + k;
    }
    paintDisplay();
  }
  let disp, dispWrap;
  function paintDisplay() {
    const v = value();
    disp.textContent = (buf === '' || buf === '-' ? (buf ? '−' : '') + '?' : buf.replace('-', '−')) + '°';
    dispWrap.className = 'pad-disp' + (v == null ? ' empty' : inRange(cur, v) ? ' ok' : ' bad');
  }
  function draw() {
    const st = status();
    const row = st.rows.find(r => r.f.id === cur.id) || { list: [] };
    const last = row.last;
    disp = h('span', { class: 'num' });
    dispWrap = h('div', { class: 'pad-disp' }, disp);
    const chips = h('div', { class: 'pad-fr' }, st.rows.map(r => h('button', {
      class: 'chip' + (r.f.id === cur.id ? ' on' : '') + (savedNow.has(r.f.id) || !r.missingNow ? ' done' : ''),
      type: 'button', onClick: () => setFridge(r.f),
    }, fridgeEmoji(r.f) + ' ' + r.f.name, (savedNow.has(r.f.id) || !r.missingNow) ? ' ✓' : '')));
    const keys = h('div', { class: 'keys' }, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '±', '0', '.'].map(k => h('button', {
      class: 'key' + (k === '±' ? ' minus' + (cur.kind === 'freezer' ? ' hot' : '') : ''), type: 'button', onClick: () => press(k),
    }, k === '±' ? '−/+' : k)));
    const fl = flash ? h('div', { class: 'pad-flash' }, flash, ' · עכשיו ', h('b', cur.name)) : null;
    flash = '';
    mount(wrap,
      fl,
      chips,
      h('div', { class: 'pad-top' },
        h('button', { class: 'bksp', type: 'button', 'aria-label': 'מחיקה', onClick: () => press('⌫') }, '⌫'),
        dispWrap,
        h('div', { class: 'pad-range' }, h('b', cur.name), h('span', 'תקין: ', rangeEl(cur)))),
      last ? h('button', { class: 'same', type: 'button', onClick: () => { buf = fmtT(last.value); paintDisplay(); } },
        'כמו בפעם הקודמת · ', num(fmtT(last.value) + '°'), h('span', { class: 'muted' }, ` (${ui.relTime(last.at)})`)) : h('div', { class: 'same ghost' }, 'רישום ראשון למקרר הזה ✨'),
      keys,
      h('button', { class: 'btn primary big', type: 'button', onClick: save }, 'שמירה'));
    paintDisplay();
  }
  function save() {
    const v = value();
    if (v == null) { dispWrap.classList.remove('shake'); void dispWrap.offsetWidth; dispWrap.classList.add('shake'); ui.haptic(40); return; }
    if (v < -45 || v > 40) { toast('המספר נראה לא הגיוני — בדקו שוב', { kind: 'warn' }); return; }
    const me = ctx.me() || {};
    const doc = store.put('temps', { fridgeId: cur.id, value: v, by: me.name || '', byId: me.id || '', at: nowISO(), action: '' });
    savedNow.add(cur.id);
    if (!inRange(cur, v)) { ui.haptic(60); drawAlert(doc); return; }
    ui.haptic(15);
    advance(`✓ ${cur.name}: ${fmtT(v)}°`);
  }
  function advance(msg) {
    const next = nextMissing(cur.id);
    if (next) { flash = msg; setFridge(next); }
    else {
      m.close();
      toast(savedNow.size > 1 ? `👏 סבב טמפרטורות הושלם (${savedNow.size})` : msg, { kind: 'ok' });
    }
  }
  function drawAlert(doc) {
    mode = 'alert';
    const f = cur;
    const ta = h('textarea', { rows: 2, placeholder: 'למשל: הועבר למקרר אחר, נמדד שוב אחרי 30 דק׳' });
    mount(wrap, h('div', { class: 'alertw' },
      h('div', { class: 'al-ico' }, '🚨'),
      h('div', { class: 'al-t' }, 'חריגה בטמפרטורה'),
      h('div', { class: 'al-v num' }, fmtT(doc.value).replace('-', '−') + '°'),
      h('div', { class: 'al-s' }, f.name, ' · תקין ', rangeEl(f)),
      h('p', { class: 'al-q' }, 'מה עשינו? זה נכנס ליומן לפקח'),
      h('div', { class: 'chips' }, TEMP_FIXES.map(t => h('button', { class: 'chip', type: 'button', onClick: e => {
        e.currentTarget.classList.toggle('on');
        const parts = ta.value.split(' · ').map(s => s.trim()).filter(Boolean);
        const i = parts.indexOf(t); i >= 0 ? parts.splice(i, 1) : parts.push(t);
        ta.value = parts.join(' · ');
      } }, t))),
      ta,
      h('div', { class: 'row', style: { marginTop: '12px' } },
        h('button', { class: 'btn ghost', type: 'button', onClick: () => { toast('נשמר בלי פעולה מתקנת — תופיע התראה', { kind: 'warn' }); advance(`${f.name}: ${fmtT(doc.value)}°`); } }, 'אחר כך'),
        h('button', { class: 'btn danger grow', type: 'button', onClick: () => {
          const a = ta.value.trim();
          if (!a) { ta.classList.add('bad'); ta.focus(); toast('בחרו או כתבו מה עשינו', { kind: 'warn' }); return; }
          store.update('temps', doc.id, { action: a });
          advance('נרשמה פעולה מתקנת ✓');
        } }, 'שמירת הפעולה'))));
  }
  draw();
}

async function documentAction(ctx, f, t) {
  const r = await ui.formDialog('פעולה מתקנת', [{ key: 'a', label: `${f.name} · ${fmtT(t.value)}° · ${ui.fmtDateTime(t.at)}`, type: 'textarea', placeholder: TEMP_FIXES[0], required: true, autofocus: true }],
    { ok: 'שמירה', extra: h('div', { class: 'm-safety' }, h('div', { class: 'chips fix-chips' }, TEMP_FIXES.map(x => h('button', { type: 'button', class: 'chip', onClick: e => {
      const ta = e.currentTarget.closest('.modal').querySelector('textarea');
      ta.value = ta.value.trim() ? ta.value.trim() + ' · ' + x : x;
    } }, x)))) });
  if (!r) return false;
  ctx.store.update('temps', t.id, { action: r.a });
  toast('הפעולה המתקנת נרשמה ✓', { kind: 'ok' });
  return true;
}

function fridgeHistory(ctx, f) {
  const store = ctx.store;
  const list = (tempsByFridge(store)[f.id] || []).slice().reverse().slice(0, 40);
  const body = h('div', { class: 'm-safety hist' },
    h('div', { class: 'row', style: { justifyContent: 'center', margin: '4px 0 12px' } }, sparkline(f, (tempsByFridge(store)[f.id] || []), 300, 80)),
    list.length ? h('div', { class: 'list' }, list.map(t => {
      const ok = inRange(f, t.value);
      const canDel = ctx.isManager() || (t.by && t.by === myName(ctx) && Date.now() - new Date(t.at) < 6 * HOUR);
      return h('div', { class: 'li' },
        h('span', { class: 'hv num ' + (ok ? 'ok' : 'bad') }, fmtT(t.value) + '°'),
        h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, ui.fmtDayDate(wdOf(t.at)), ' · ', num(ui.fmtTime(t.at))),
          h('div', { class: 'li-sub' }, t.by || '—', !ok ? (t.action ? ' · פעולה: ' + t.action : ' · ⚠️ חסרה פעולה מתקנת') : '')),
        !ok && !t.action ? h('button', { class: 'btn sm danger ghost', onClick: async e => {
          const btn = e.currentTarget;
          if (await documentAction(ctx, f, t)) closeSheetOf(btn);
        } }, 'תיעוד') : null,
        canDel ? h('button', { class: 'icon-btn', 'aria-label': 'מחיקה', onClick: async e => {
          const btn = e.currentTarget;
          if (await ui.confirmDialog(`למחוק את הרישום ${fmtT(t.value)}°?`, { danger: true, ok: 'מחיקה' })) { store.remove('temps', t.id); btn.closest('.li').remove(); }
        } }, '🗑') : null);
    })) : ui.empty('🌡️', 'עוד אין רישומים.'));
  ui.modal({ title: `${fridgeEmoji(f)} ${f.name}`, body, actions: [{ label: 'רישום עכשיו', kind: 'primary', onClick: () => { setTimeout(() => openPad(ctx, f.id), 200); } }] });
}

async function editFridge(ctx, f) {
  const store = ctx.store;
  const v = await ui.formDialog(f ? 'עריכת מקרר' : 'מקרר / מקפיא חדש', [
    { key: 'name', label: 'שם', value: f && f.name, required: true, autofocus: !f, placeholder: 'מקרר הכנות' },
    { key: 'kind', label: 'סוג', type: 'select', value: f ? f.kind : 'fridge', options: [{ value: 'fridge', label: '🧊 מקרר' }, { value: 'freezer', label: '❄️ מקפיא' }] },
    { key: 'min', label: 'מינימום °C', type: 'number', value: f ? f.min : 0, half: true, dir: 'ltr' },
    { key: 'max', label: 'מקסימום °C', type: 'number', value: f ? f.max : 5, half: true, dir: 'ltr' },
  ], { extra: f ? delButton('מחיקת המקרר', `למחוק את "${f.name}"? הרישומים הישנים יישארו ביומן.`, () => store.remove('fridges', f.id)) : null });
  if (!v) return;
  let min = v.min ?? (v.kind === 'freezer' ? -25 : 0), max = v.max ?? (v.kind === 'freezer' ? -18 : 5);
  if (min > max) [min, max] = [max, min];
  const order = f ? f.order : Math.max(0, ...fridgesAll(store).map(x => x.order || 0)) + 1;
  store.put('fridges', { ...(f || {}), name: v.name, kind: v.kind, min, max, order, id: f && f.id });
  toast('נשמר', { kind: 'ok' });
}

function renderTemps(el, ctx) {
  const tp = tempStatus(ctx);
  if (!tp.rows.length) {
    mount(el, ui.empty('🧊', 'עוד לא הוגדרו מקררים ומקפיאים. מוסיפים פעם אחת — ומכאן רושמים בוקר וערב.',
      ctx.isManager() ? h('button', { class: 'btn primary', onClick: () => editFridge(ctx, null) }, '+ מקרר ראשון') : h('p', { class: 'muted' }, 'מנהל/ת יכול/ה להוסיף מקררים.')));
    return;
  }
  const slotName = tp.slot === 'am' ? 'בוקר' : 'ערב';
  const top = [];
  if (tp.alerts.length) top.push(h('div', { class: 'card alert' },
    h('div', { class: 'card-head' }, h('h3', '🚨 חריגה בטמפרטורה')),
    tp.alerts.map(r => h('button', { class: 'bad-li', onClick: () => r.last.action ? openPad(ctx, r.f.id) : documentAction(ctx, r.f, r.last) },
      h('b', r.f.name), ' ', num(deg(r.last.value)), h('span', { class: 'muted' }, ` · ${ui.relTime(r.last.at)} · ${r.last.action ? 'פעולה: ' + r.last.action : 'חסרה פעולה מתקנת'}`),
      h('span', { class: 'fix' }, r.last.action ? 'מדידה חוזרת ›' : 'מה עשינו? ›')))));
  if (tp.missing.length) top.push(h('div', { class: 'card warn remind' },
    h('div', { class: 'row' },
      h('span', { class: 'rem-ico' }, tp.slot === 'am' ? '☀️' : '🌙'),
      h('div', { class: 'grow' }, h('b', tp.noToday.length === tp.rows.length ? 'אין רישום טמפ׳ היום' : `הגיע הזמן לרישום ${slotName}`),
        h('div', { class: 'muted' }, tp.missing.length === 1 ? `${tp.missing[0].f.name} מחכה` : `${tp.missing.length} מקררים מחכים · ${tp.missing.map(r => r.f.name).join(', ')}`))),
    h('button', { class: 'btn primary block', style: { marginTop: '10px' }, onClick: () => openPad(ctx, tp.missing[0].f.id) }, `🌡️ סבב רישום (${tp.missing.length})`)));
  else top.push(h('div', { class: 'card good remind' }, h('div', { class: 'row' }, h('span', { class: 'rem-ico' }, '✅'),
    h('div', { class: 'grow' }, h('b', `רישום ${slotName} בוצע בכל המקררים`), h('div', { class: 'muted' }, tp.slot === 'am' ? 'נתראה ברישום הערב (אחרי 15:00)' : 'מחר בבוקר — סבב הבא')))));

  const cards = tp.rows.map(r => {
    const f = r.f, last = r.last;
    const ok = last && inRange(f, last.value);
    const stale = !last || Date.now() - new Date(last.at).getTime() > 12 * HOUR;
    const cls = !last ? 'none' : !ok && r.alert ? 'bad' : stale ? 'stale' : ok ? 'ok' : 'bad';
    return h('div', { class: 'card fr ' + cls },
      h('button', { class: 'fr-head', onClick: () => fridgeHistory(ctx, f) },
        h('span', { class: 'fr-emoji' }, fridgeEmoji(f)),
        h('span', { class: 'grow' }, h('b', f.name), h('span', { class: 'muted' }, ' תקין ', rangeEl(f))),
        ctx.isManager() ? h('span', { class: 'icon-btn ed', role: 'button', 'aria-label': 'עריכה', onClick: e => { e.stopPropagation(); editFridge(ctx, f); } }, '✎') : null),
      h('div', { class: 'fr-mid', onClick: () => fridgeHistory(ctx, f) },
        h('div', {},
          h('div', { class: 'fr-temp num' }, last ? fmtT(last.value).replace('-', '−') + '°' : '—'),
          h('div', { class: 'fr-when' }, last ? `${ui.relTime(last.at)} · ${last.by || ''}` : 'עוד לא נרשם')),
        sparkline(f, r.list)),
      last && !ok && last.action ? h('div', { class: 'fr-act' }, '🛠️ ', last.action) : null,
      last && !ok && !last.action ? h('div', { class: 'fr-act bad' }, '⚠️ חסרה פעולה מתקנת') : null,
      h('div', { class: 'fr-foot' },
        h('span', { class: 'slot' + (r.am ? ' on' : '') }, '☀️ בוקר ', r.am ? '✓' : '·'),
        h('span', { class: 'slot' + (r.pm ? ' on' : '') }, '🌙 ערב ', r.pm ? '✓' : '·'),
        h('button', { class: 'btn ' + (r.missingNow ? 'primary' : 'ghost') + ' sm rec', onClick: () => openPad(ctx, f.id) }, '🌡️ רישום')));
  });
  mount(el, top, h('div', { class: 'fr-grid' }, cards),
    ctx.isManager() ? h('button', { class: 'btn ghost block', style: { marginTop: '4px' }, onClick: () => editFridge(ctx, null) }, '+ מקרר / מקפיא') : null,
    h('p', { class: 'muted tip' }, 'רושמים פעמיים ביום: בפתיחה ובערב. טפיחה על מקרר מראה את כל ההיסטוריה.'));
}

// ======================================================================
//                         CORRECTIVE ACTIONS
// ======================================================================
async function editAction(ctx, a) {
  const store = ctx.store;
  const emps = ctx.employees();
  const v = await ui.formDialog(a ? 'עריכת ליקוי' : 'ליקוי / משימה חדשה', [
    { key: 'title', label: 'מה צריך לעשות', value: a && a.title, required: true, autofocus: !a, placeholder: 'תיקון אריחים במחסן' },
    { key: 'ref', label: 'סעיף', value: a && a.ref, half: true, dir: 'ltr', placeholder: '1.1.1' },
    { key: 'due', label: 'עד תאריך', type: 'date', value: a ? a.due : ui.addDays(ui.todayISO(), 14), half: true },
    { key: 'owner', label: 'אחראי/ת', type: 'select', value: a ? a.owner || '' : '', options: [{ value: '', label: '— בלי —' }, ...emps.map(e => ({ value: e.id, label: e.name }))] },
    { key: 'note', label: 'הערות', type: 'textarea', rows: 2, value: a && a.note },
  ], { extra: a && ctx.isManager() ? delButton('מחיקה', `למחוק את "${a.title}"?`, () => store.remove('actions', a.id)) : null });
  if (!v) return;
  store.put('actions', { status: 'open', ...(a || {}), ...v, owner: v.owner || null, id: a && a.id });
  toast('נשמר', { kind: 'ok' });
}
async function closeAction(ctx, a) {
  const v = await ui.formDialog('✓ סגירת ליקוי', [
    { key: 'doneAt', label: 'תאריך ביצוע', type: 'date', value: ui.todayISO() },
    { key: 'note', label: 'מה נעשה? (לא חובה)', type: 'textarea', rows: 2, value: a.note || '', placeholder: 'הוחלפו 6 אריחים, צולם' },
  ], { ok: '✓ בוצע' });
  if (!v) return;
  ctx.store.update('actions', a.id, { status: 'done', doneAt: v.doneAt || ui.todayISO(), doneBy: myName(ctx), note: v.note });
  ui.haptic(20);
  const left = actionsAll(ctx.store).filter(x => x.status !== 'done').length;
  if (!left) { confetti(); toast('🏆 כל הליקויים מהביקורת טופלו!', { kind: 'ok', ms: 4500 }); }
  else toast(`👏 נסגר. נשארו ${left}`, { kind: 'ok' });
}
async function pickOwner(ctx, a) {
  const emps = ctx.employees();
  const body = h('div', { class: 'm-safety owners' }, emps.length ? emps.map(e => h('button', { class: 'own-btn' + (a.owner === e.id ? ' on' : ''), onClick: ev => {
    ctx.store.update('actions', a.id, { owner: e.id }); closeSheetOf(ev.currentTarget); toast(`${e.name} אחראי/ת ✓`, { kind: 'ok' });
  } }, ui.avatar(e.name, e.color), h('span', e.name))) : ui.empty('👥', 'אין עובדים ברשימה'));
  ui.modal({ title: 'מי אחראי/ת?', body });
}

function renderActions(el, ctx) {
  const store = ctx.store;
  const all = actionsAll(store);
  const open = all.filter(a => a.status !== 'done');
  const done = all.filter(a => a.status === 'done').sort((a, b) => String(b.doneAt || '').localeCompare(String(a.doneAt || '')));
  const pct = all.length ? done.length / all.length : 0;
  const latest = open.map(a => a.due).filter(Boolean).sort().pop();
  const header = !all.length ? null : h('div', { class: 'card framed act-head' },
    h('div', { class: 'row' },
      h('span', { class: 'ah-ico' }, '🏛️'),
      h('div', { class: 'grow' }, h('b', 'ביקורת משרד הבריאות'), h('div', { class: 'muted' }, 'מחוז תל אביב · ', num(INSPECTION))),
      h('div', { class: 'ah-n' }, num(`${done.length}/${all.length}`), h('small', 'טופלו'))),
    h('div', { class: 'pbar' }, h('i', { style: { width: (pct * 100).toFixed(0) + '%' } })),
    h('div', { class: 'muted', style: { marginTop: '6px' } }, !all.length ? 'אין ליקויים ברשימה' : open.length ? `נשארו ${open.length} לסגירה${latest ? ' · האחרון עד ' + fullDate(latest) : ''}` : '🏆 הכול טופל — מוכנים לביקורת הבאה'));

  const cards = open.map(a => {
    const cd = countdown(a.due);
    const owner = a.owner ? store.get('employees', a.owner) : null;
    return h('div', { class: 'card act ' + (cd.kind === 'bad' ? 'urgent' : cd.kind === 'warn' ? 'soon' : '') },
      h('div', { class: 'row', style: { gap: '6px' } }, a.ref ? pill(h('span', 'סעיף ', num(a.ref)), 'info') : null, h('span', { class: 'grow' }), pill(cd.text, cd.kind)),
      h('h3', { class: 'act-t' }, a.title),
      h('div', { class: 'act-meta' },
        a.due ? h('span', '📅 עד ', ui.fmtDayDate(a.due).split(' ')[0], ' ', num(fullDate(a.due))) : null,
        h('button', { class: 'own', onClick: () => pickOwner(ctx, a) }, owner ? [ui.avatar(owner.name, owner.color), owner.name] : '👤 + אחראי/ת')),
      a.note ? h('div', { class: 'act-note' }, a.note) : null,
      h('div', { class: 'row wrap', style: { gap: '8px', marginTop: '10px' } },
        h('button', { class: 'btn primary sm', onClick: () => closeAction(ctx, a) }, '✓ בוצע'),
        h('button', { class: 'btn ghost sm', onClick: () => editAction(ctx, a) }, 'עריכה'),
        owner && owner.phone ? h('button', { class: 'btn wa sm', onClick: () => ui.openWhatsApp(owner.phone, `היי ${owner.name.split(' ')[0]} 🙂 תזכורת מהמאפייה:\n${a.title}${a.ref ? ` (סעיף ${a.ref})` : ''}\nעד ${a.due ? fullDate(a.due) : '—'} · ${cd.text}`) }, '📲 תזכורת') : null));
  });
  const doneEl = done.length ? h('details', { class: 'done-box' },
    h('summary', `✓ בוצעו (${done.length})`),
    h('div', { class: 'card' }, done.map(a => h('div', { class: 'li' },
      h('span', { class: 'check on' }, '✓'),
      h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, a.ref ? h('span', { class: 'muted' }, num(a.ref), ' · ') : null, a.title),
        h('div', { class: 'li-sub' }, 'בוצע', a.doneAt ? [' ', num(fullDate(a.doneAt))] : '', a.doneBy ? ` · ${a.doneBy}` : '', a.note ? ` · ${a.note}` : '')),
      h('button', { class: 'btn ghost sm', onClick: () => { store.update('actions', a.id, { status: 'open', doneAt: null, doneBy: null }); toast('הוחזר לפתוחים'); } }, 'החזרה'))))) : null;
  mount(el, header,
    h('button', { class: 'btn ghost block', style: { marginBottom: '12px' }, onClick: () => editAction(ctx, null) }, '+ ליקוי / משימה'),
    open.length ? cards : all.length ? h('div', { class: 'card good' }, h('div', { class: 'empty', style: { padding: '18px' } }, h('div', { class: 'empty-emoji' }, '🏆'), h('p', 'אין ליקויים פתוחים. כל הכבוד!'))) : ui.empty('🛠️', 'אין ליקויים פתוחים. כשמגיע דוח ביקורת — מכניסים כאן כל סעיף עם תאריך יעד.'),
    doneEl);
}

// ======================================================================
//                              PEST CONTROL
// ======================================================================
async function editVisit(ctx, v) {
  const store = ctx.store;
  const last = pestAll(store)[0];
  const date = v ? v.date : ui.todayISO();
  const r = await ui.formDialog(v ? 'עריכת ביקור' : '🐜 ביקור מדביר', [
    { key: 'date', label: 'תאריך הביקור', type: 'date', value: date, half: true },
    { key: 'nextDate', label: 'הביקור הבא', type: 'date', value: v ? v.nextDate : ui.addDays(date, 30), half: true },
    { key: 'company', label: 'חברת הדברה', value: v ? v.company : last ? last.company : '', required: true, placeholder: 'שם החברה / המדביר' },
    { key: 'phone', label: 'טלפון המדביר', type: 'tel', dir: 'ltr', value: v ? v.phone : last ? last.phone : '' },
    { key: 'findings', label: 'ממצאים', type: 'textarea', rows: 3, value: v ? v.findings : '', placeholder: 'לא נמצאה פעילות. הוחלפו פיתיונות בחדר הקמח.' },
  ], { extra: v && ctx.isManager() ? delButton('מחיקת הביקור', 'למחוק את הביקור מהתיק?', () => store.remove('pest', v.id)) : null });
  if (!r) return;
  store.put('pest', { portal: false, ...(v || {}), ...r, by: v ? v.by : myName(ctx), id: v && v.id });
  toast(v ? 'נשמר' : '🐜 הביקור נשמר בתיק ההדברה', { kind: 'ok' });
}

// the pest-control reports scanned into the documents folder, per visit (null when docs isn't installed)
function pestScans(ctx) {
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
function renderPest(el, ctx) {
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
      ps.last.phone ? h('button', { class: 'btn wa sm', onClick: () => ui.openWhatsApp(ps.last.phone, `שלום, כאן ${ctx.CONFIG.BAKERY} (יפת 262). נשמח לתאם את ביקור ההדברה הבא${ps.next ? ' (מתוכנן ל-' + fullDate(ps.next) + ')' : ''}. תודה!`) }, '📲 תיאום עם המדביר') : null)) : null;
  const portal = h('div', { class: 'card portal ' + (ps.notUploaded.length ? 'warn' : '') },
    h('div', { class: 'row', style: { alignItems: 'flex-start' } },
      h('span', { class: 'ps-ico' }, '📤'),
      h('div', { class: 'grow' }, h('b', 'דוחות הדברה לפורטל שירות המזון'),
        h('div', { class: 'muted' }, 'כל דוח חודשי של המדביר חייב לעלות לפורטל, ותיק ההדברה צריך להיות זמין לפקח (סעיף\u00a08.29).'),
        ps.visits.length ? h('div', { style: { marginTop: '6px' } }, ps.notUploaded.length ? pill(ps.notUploaded.length === 1 ? 'דוח אחד עוד לא הועלה' : `${ps.notUploaded.length} דוחות עוד לא הועלו`, 'warn') : pill('✓ הכול הועלה', 'ok')) : null)));
  const list = ps.visits.map(v => h('div', { class: 'card visit' },
    h('div', { class: 'row' },
      h('div', { class: 'v-date' }, h('b', { class: 'num' }, ui.fmtDate(v.date)), h('small', ui.DAYS[ui.dayOfWeek(v.date)])),
      h('div', { class: 'grow' }, h('b', v.company || 'מדביר'), h('div', { class: 'muted' }, v.findings || 'ללא ממצאים מיוחדים'),
        v.nextDate ? h('div', { class: 'muted' }, 'הבא: ', num(fullDate(v.nextDate))) : null),
      h('button', { class: 'icon-btn', 'aria-label': 'עריכה', onClick: () => editVisit(ctx, v) }, '✎')),
    h('button', { class: 'portal-tg' + (v.portal ? ' on' : ''), onClick: () => {
      store.update('pest', v.id, v.portal ? { portal: false, portalAt: null, portalBy: null } : { portal: true, portalAt: nowISO(), portalBy: myName(ctx) });
      if (!v.portal) toast('📤 סומן: הועלה לפורטל', { kind: 'ok' });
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

// ======================================================================
//                         REPORT FOR THE INSPECTOR
// ======================================================================
function firstDataDay(store) {
  let first = null;
  for (const l of store.list('checkLogs')) { const p = String(l.period || ''); const d = l.at ? wdOf(l.at) : p.length === 10 ? p : null; if (d && (!first || d < first)) first = d; }
  for (const t of store.list('temps')) { const d = wdOf(t.at); if (!first || d < first) first = d; }
  return first;
}
function reportData(ctx, days) {
  const store = ctx.store;
  const end = workDay();
  const want = ui.addDays(end, -(days - 1));
  const first = firstDataDay(store);
  const start = first && first > want ? first : want;
  const dates = [];
  if (first) for (let d = start; d <= end; d = ui.addDays(d, 1)) dates.push(d);
  const checks = checksTimeline(store);
  const allDaily = checks.filter(isDaily);
  const dailyOn = d => allDaily.filter(c => activeOn(c, d));
  const daily = dailyOn(end);
  const areas = [...new Set((dates.length ? dates : [end]).flatMap(d => dailyOn(d)).sort((a, b) => areaOf(a.area).i - areaOf(b.area).i).map(c => c.area || 'כללי'))];
  const matrix = dates.map(d => {
    const dl = dailyOn(d);
    const cells = areas.map(a => {
      const list = dl.filter(c => (c.area || 'כללי') === a);
      const ok = list.filter(c => okLog(store.get('checkLogs', `${d}_${c.id}`))).length;
      return list.length ? ok / list.length : null;
    });
    const logs = dl.map(c => ({ c, l: store.get('checkLogs', `${d}_${c.id}`) }));
    const missed = logs.filter(x => !okLog(x.l)).map(x => x.c);
    const bad = logs.filter(x => x.l && x.l.ok === false);
    const total = dl.length ? (dl.length - missed.length) / dl.length : 0;
    return { d, cells, missed, bad, total };
  });
  const byF = tempsByFridge(store);
  // fridges removed from the list keep their readings in the log for the days they were in use
  const liveF = new Set(fridgesAll(store).map(f => f.id));
  const fridges = store.list('fridges', { includeDeleted: true })
    .sort((a, b) => (liveF.has(b.id) - liveF.has(a.id)) || (a.order ?? 0) - (b.order ?? 0))
    .map(f => ({ f, gone: !liveF.has(f.id), list: (byF[f.id] || []).filter(t => { const d = wdOf(t.at); return d >= start && d <= end; }) }))
    .filter(x => !x.gone || x.list.length);
  const periodic = [];
  for (const c of checks.filter(c => !isDaily(c))) {
    const seen = new Set();
    for (const d of dates.length ? dates : [end]) {
      const p = periodFor(c.freq, d);
      if (seen.has(p) || !activeOn(c, d)) continue; seen.add(p);
      periodic.push({ c, p, l: store.get('checkLogs', `${p}_${c.id}`) });
    }
  }
  const pest = pestAll(store);
  const actions = actionsAll(store);
  matrix.forEach(r => { r.live = r.d === end && r.total < 1; });
  const closed = matrix.filter(r => !r.live);
  const avg = closed.length ? closed.reduce((s, r) => s + r.total, 0) / closed.length : matrix.length ? matrix[0].total : 0;
  const fullDays = closed.filter(r => r.total >= 1).length;
  const allT = fridges.flatMap(x => x.list.map(t => ({ ...t, f: x.f })));
  const oor = allT.filter(t => !inRange(t.f, t.value));
  return { start, end, dates, areas, matrix, closed, fridges, periodic, pest, actions, avg, fullDays, allT, oor, first, daily };
}

function readiness(ctx) {
  const store = ctx.store;
  const r = reportData(ctx, 30);
  const past = r.matrix.filter(x => x.d < r.end);
  const rows = past.length ? past : r.matrix;
  const checksS = rows.length ? rows.reduce((s, x) => s + x.total, 0) / rows.length : 0;
  const fr = fridgesAll(store);
  let slots = 0, have = 0;
  for (const d of rows.map(x => x.d)) for (const f of fr) {
    slots++; if ((tempsByFridge(store)[f.id] || []).some(t => wdOf(t.at) === d)) have++;
  }
  const tempsS = slots ? have / slots : 0;
  const undocumented = r.oor.filter(t => !t.action).length;
  const acts = r.actions; const overdue = acts.filter(a => a.status !== 'done' && countdown(a.due).d < 0).length;
  const openN = acts.filter(a => a.status !== 'done').length;
  // an open item that is still on schedule is fine to show an inspector ("in progress, due 30/1")
  const actS = acts.length ? Math.max(0, (acts.length - openN + (openN - overdue) * 0.8) / acts.length - overdue * 0.15) : 1;
  const ps = pestStatus(ctx);
  const pestS = !ps.last ? 0 : (ps.cd && ps.cd.d < 0 ? 0.4 : 1) * (ps.visits.length ? 1 - 0.5 * ps.notUploaded.length / ps.visits.length : 1);
  const items = [
    { k: 'בדיקות יומיות', s: checksS, go: 'safety', tip: !rows.length ? 'עוד אין סימונים — מתחילים היום' : checksS >= 0.9 ? `ממוצע ${Math.round(checksS * 100)}% — מעולה, ממשיכים ככה` : `ממוצע ${Math.round(checksS * 100)}% — כל משמרת מסמנת עד הסוף` },
    { k: 'רישום טמפרטורות', go: 'safety/temps', s: Math.max(0, tempsS - undocumented * 0.1), tip: !fr.length ? 'לא הוגדרו מקררים' : !have ? 'עוד אין רישומי טמפ׳' : undocumented ? `${undocumented} חריגות בלי פעולה מתקנת` : tempsS >= 0.9 ? 'כמעט כל הימים מתועדים' : `${slots - have} ימי-מקרר בלי רישום` },
    { k: 'ליקויים מהביקורת', s: actS, go: 'safety/actions', tip: overdue ? `${overdue} באיחור!` : openN ? `${openN} בטיפול, כולם בזמן` : acts.length ? 'הכול טופל 🏆' : 'אין ליקויים פתוחים' },
    { k: 'תיק הדברה', s: pestS, go: 'safety/pest', tip: !ps.last ? 'אין ביקור רשום' : ps.notUploaded.length ? (ps.notUploaded.length === 1 ? 'דוח אחד לא הועלה לפורטל' : `${ps.notUploaded.length} דוחות לא הועלו לפורטל`) : ps.cd && ps.cd.d < 0 ? 'ביקור באיחור' : 'מעודכן' },
  ];
  const docs = ctx.module('docs');
  let rd = null;
  try { rd = docs && docs.readiness ? docs.readiness(ctx) : null; } catch { rd = null; }
  if (Array.isArray(rd) && rd.length) {
    const miss = rd.filter(x => !x.ok);
    items.push({ k: 'תיק מסמכים', s: (rd.length - miss.length) / rd.length, go: 'docs',
      tip: !miss.length ? 'הכול סרוק ומוכן ✓' : `חסר: ${miss.slice(0, 2).map(x => x.label).join(', ')}${miss.length > 2 ? ` ועוד ${miss.length - 2}` : ''}` });
  }
  const score = items.reduce((s, x) => s + Math.min(1, Math.max(0, x.s)), 0) / items.length;
  return { score, items, has: !!r.first };
}

function buildReport(ctx, days) {
  const r = reportData(ctx, days);
  const me = ctx.me() || {};
  const T = (heads, rows, cls = '') => h('table', { class: 'rt ' + cls }, h('thead', h('tr', heads.map(x => h('th', x)))), h('tbody', rows));
  const pctTxt = p => p == null ? '' : Math.round(p * 100) + '%';
  const sec = (t, ...c) => h('section', { class: 'rs' }, h('h2', t), ...c);
  const doneTxt = l => okLog(l) ? `✓ ${l.by || ''} ${ui.fmtDateTime(l.at)}` : l && l.ok === false ? `✗ ${l.note || 'לא תקין'}` : '—';
  const scans = pestScans(ctx);
  return h('div', { class: 'rep' },
    h('header', { class: 'rh' },
      h('div', { class: 'rh-main' }, h('div', { class: 'rh-name' }, ctx.CONFIG.BAKERY || 'מאפיית הגבול'),
        h('div', { class: 'rh-sub' }, 'יומן מערכת איכות עצמית לפי עקרונות HACCP')),
      h('div', { class: 'rh-meta' },
        h('div', BIZ.address), h('div', 'רישיון יצרן מס׳ ', num(BIZ.licence)),
        h('div', 'תקופה: ', num(`${fullDate(r.start)} – ${fullDate(r.end)}`)),
        h('div', { class: 'small' }, 'הופק ', num(ui.fmtDateTime(nowISO())), me.name ? ` · ${me.name}` : ''))),
    !r.first ? h('p', { class: 'rnote' }, 'אין עדיין נתונים בתקופה. ברגע שמתחילים לסמן בדיקות ולרשום טמפרטורות — היומן מתמלא לבד.') : null,
    r.first && r.first > ui.addDays(r.end, -(days - 1)) ? h('p', { class: 'rnote' }, 'המערכת הדיגיטלית פועלת מ-', num(fullDate(r.first)), '.') : null,
    h('div', { class: 'rk' },
      h('div', h('b', pctTxt(r.avg)), h('span', 'ביצוע בדיקות יומיות')),
      h('div', h('b', num(`${r.fullDays}/${r.closed.length || r.matrix.length}`)), h('span', 'ימים מלאים')),
      h('div', h('b', num(String(r.allT.length))), h('span', 'רישומי טמפ׳')),
      h('div', h('b', num(String(r.oor.length))), h('span', 'חריגות (מתועדות ' + r.oor.filter(t => t.action).length + ')')),
      h('div', h('b', num(`${r.actions.filter(a => a.status === 'done').length}/${r.actions.length}`)), h('span', 'ליקויים טופלו'))),
    sec('1. בדיקות ניקיון ותברואה יומיות',
      r.matrix.length ? T(['תאריך', ...r.areas.map(a => areaOf(a).short), 'סה״כ', 'לא בוצע / לא תקין'],
        r.matrix.map(x => h('tr', { class: x.total >= 1 ? 'full' : x.live ? 'live' : x.total === 0 ? 'zero' : '' },
          h('td', { class: 'nw' }, ui.DAYS_SHORT[ui.dayOfWeek(x.d)], ' ', num(ui.fmtDate(x.d))),
          x.cells.map(p => h('td', { class: 'c ' + (p == null ? '' : p >= 1 ? 'ok' : p === 0 ? 'no' : 'part') }, p == null ? '' : p >= 1 ? '✓' : pctTxt(p))),
          h('td', { class: 'c b' }, pctTxt(x.total)),
          h('td', { class: 'miss' }, x.live ? (x.total === 0 ? 'היום · המשמרת עוד לא סימנה' : `היום · בתהליך (נשארו ${x.missed.length})`) : x.total === 0 ? 'לא סומנו בדיקות' : [
            (m => m.length > 4 ? m.slice(0, 3).map(c => c.title).join(' · ') + ` ועוד ${m.length - 3}` : m.map(c => c.title).join(' · '))(x.missed.filter(c => !x.bad.some(b => b.c.id === c.id))),
            x.bad.length ? h('span', { class: 'badn' }, (x.missed.length > x.bad.length ? ' · ' : '') + x.bad.map(b => `✗ ${b.c.title}: ${b.l.note || ''}`).join(' · ')) : null,
          ]))), 'matrix') : h('p', { class: 'rnote' }, 'אין נתונים.')),
    r.periodic.length ? sec('2. בדיקות שבועיות וחודשיות',
      T(['תקופה', 'בדיקה', 'סעיף', 'ביצוע'], r.periodic.map(x => h('tr', { class: okLog(x.l) ? '' : 'zero' },
        h('td', { class: 'nw' }, x.c.freq === 'weekly' ? ['שבוע ', num(ui.fmtDate(x.p))] : monthName(x.p)),
        h('td', x.c.title), h('td', { class: 'num' }, x.c.ref || ''), h('td', doneTxt(x.l)))))) : null,
    sec('3. רישום טמפרטורות (בוקר / ערב)',
      r.fridges.length ? r.fridges.map(({ f, list, gone }) => {
        const days = [...new Set(list.map(t => wdOf(t.at)))];
        const cell = ts => ts.length ? ts.map((t, i) => {
          const bad = !inRange(f, t.value);
          return h('span', { class: 'tv' + (bad ? ' bad' : '') }, i ? h('br') : null, h('b', { class: 'num' }, (bad ? '⚠ ' : '') + deg(t.value)), ' ', h('span', { class: 'num' }, ui.fmtTime(t.at)), ' · ', t.by || '');
        }) : '—';
        return h('div', { class: 'rf' },
          h('h3', `${f.name} `, h('small', '(תקין ', rangeEl(f), ` · ${list.length} רישומים${gone ? ' · הוסר מהרשימה' : ''})`)),
          days.length ? T(['תאריך', '☀ בוקר', '☾ ערב', 'חריגה — פעולה מתקנת'], days.map(d => {
            const ts = list.filter(t => wdOf(t.at) === d);
            const bad = ts.filter(t => !inRange(f, t.value));
            return h('tr', { class: bad.length ? 'oor' : '' },
              h('td', { class: 'nw' }, ui.DAYS_SHORT[ui.dayOfWeek(d)], ' ', num(ui.fmtDate(d))),
              h('td', cell(ts.filter(t => slotOf(t.at) === 'am'))),
              h('td', cell(ts.filter(t => slotOf(t.at) === 'pm'))),
              h('td', bad.map(t => `${deg(t.value)}: ${t.action || 'לא תועדה'}`).join(' · ')));
          }), 'temps') : h('p', { class: 'rnote' }, 'אין רישומים בתקופה.'));
      }) : h('p', { class: 'rnote' }, 'לא הוגדרו מקררים.')),
    sec('4. ליקויים מביקורת משרד הבריאות (' + INSPECTION + ') ופעולות מתקנות',
      r.actions.length ? T(['סעיף', 'ליקוי / פעולה', 'יעד', 'אחראי', 'סטטוס'], r.actions.map(a => h('tr', { class: a.status === 'done' ? '' : countdown(a.due).d < 0 ? 'oor' : '' },
        h('td', { class: 'num' }, a.ref || ''), h('td', a.title, a.note ? h('div', { class: 'small' }, a.note) : null),
        h('td', { class: 'num nw' }, a.due ? fullDate(a.due) : ''), h('td', a.owner ? ctx.empName(a.owner) : ''),
        h('td', { class: 'nw' }, a.status === 'done' ? ['✓ בוצע', a.doneAt ? [' ', num(fullDate(a.doneAt))] : '', a.doneBy ? ` · ${a.doneBy}` : ''] : countdown(a.due).d < 0 ? 'באיחור' : 'בטיפול')))) : h('p', { class: 'rnote' }, 'אין ליקויים פתוחים.')),
    sec('5. הדברה',
      r.pest.length ? T(['תאריך', 'חברה', 'ממצאים', 'ביקור הבא', 'הועלה לפורטל', ...(scans ? ['דוח המדביר'] : [])], r.pest.map(v => h('tr', {},
        h('td', { class: 'num nw' }, fullDate(v.date)), h('td', v.company || ''), h('td', v.findings || ''),
        h('td', { class: 'num nw' }, v.nextDate ? fullDate(v.nextDate) : ''), h('td', v.portal ? '✓' : '✗'),
        scans ? h('td', { class: 'nw' }, scans(v) ? '✓ סרוק בתיק' : '—') : null))) : h('p', { class: 'rnote' }, 'לא נרשמו ביקורי הדברה.')),
    docsSection(ctx, sec, T),
    h('footer', { class: 'rsig' },
      h('div', 'אחראי/ת בטיחות מזון: ', h('span', { class: 'ln' })),
      h('div', 'חתימה: ', h('span', { class: 'ln' })),
      h('div', 'תאריך: ', h('span', { class: 'ln sm' }))));
}

// 6. what's on file in the documents folder (licence, inspection, procedures...) with validity
function docsSection(ctx, sec, T) {
  const docs = ctx.module('docs');
  if (!docs || !docs.listFor) return null;
  const cats = [['license', 'רישוי'], ['health', 'משרד הבריאות'], ['haccp', 'HACCP ונהלים'], ['lab', 'מעבדה ומים'], ['staff', 'עובדים'], ['suppliers', 'ספקים']];
  const today = ui.todayISO();
  const rows = [];
  for (const [id, label] of cats) {
    let list = [];
    try { list = docs.listFor(ctx, { category: id }) || []; } catch { list = []; }
    for (const f of list) if (!f.replacedBy) rows.push({ f, label });
  }
  if (!rows.length) return null;
  return sec('6. מסמכים בתיק (סרוקים באפליקציה)',
    T(['תיקייה', 'מסמך', 'תאריך', 'בתוקף עד'], rows.map(({ f, label }) => {
      const exp = f.expires && f.expires < today;
      return h('tr', { class: exp ? 'oor' : '' },
        h('td', { class: 'nw' }, label), h('td', f.title || ''),
        h('td', { class: 'num nw' }, f.docDate ? fullDate(f.docDate) : ''),
        h('td', { class: 'nw' }, f.expires ? [num(fullDate(f.expires)), exp ? ' · פג תוקף' : ''] : '—'));
    })));
}

function waSummary(ctx, days) {
  const r = reportData(ctx, days);
  const open = r.actions.filter(a => a.status !== 'done');
  const next = open[0];
  const ps = pestStatus(ctx);
  return [
    `🧼 ${ctx.CONFIG.BAKERY} · סיכום בטיחות מזון`,
    `תקופה: ${ui.fmtDate(r.start)}–${ui.fmtDate(r.end)}`,
    `✅ בדיקות יומיות: ${Math.round(r.avg * 100)}% בממוצע · ${r.fullDays}/${r.closed.length || r.matrix.length} ימים מלאים`,
    `🌡️ טמפרטורות: ${r.allT.length} רישומים · ${r.oor.length ? `${r.oor.length} חריגות (${r.oor.filter(t => t.action).length} מתועדות)` : 'בלי חריגות'}`,
    `🛠️ ליקויים: ${r.actions.length - open.length}/${r.actions.length} טופלו${next ? ` · הקרוב: ${next.title}${next.due ? ' עד ' + ui.fmtDate(next.due) : ''}` : ''}`,
    `🐜 הדברה: ${ps.last ? `ביקור אחרון ${ui.fmtDate(ps.last.date)}${ps.next ? ' · הבא ' + ui.fmtDate(ps.next) : ''}${ps.notUploaded.length ? ` · ${ps.notUploaded.length} לא הועלו לפורטל` : ''}` : 'לא נרשם ביקור'}`,
  ].join('\n');
}

function renderReport(el, ctx) {
  const rd = readiness(ctx);
  const sc = Math.round(rd.score * 100);
  const ready = h('div', { class: 'card ready no-print ' + (sc >= 85 ? 'good' : sc >= 60 ? '' : 'warn') },
    h('div', { class: 'row' }, ui.ring(rd.score, sc + '%', 76),
      h('div', { class: 'grow' }, h('b', { class: 'rd-t' }, 'אם הפקח מגיע מחר'),
        h('div', { class: 'muted' }, sc >= 85 ? 'אנחנו מוכנים 💪' : sc >= 60 ? 'כמעט שם — עוד קצת' : rd.has ? 'יש מה לסדר — הנה מה' : 'מתחילים לסמן, והדוח מתמלא לבד'))),
    h('div', { class: 'rd-items' }, rd.items.map(it => {
      const s = Math.max(0, Math.min(1, it.s));
      return h(it.go ? 'button' : 'div', { class: 'rd-i' + (it.go ? ' go' : ''), type: it.go ? 'button' : null, onClick: it.go ? () => ctx.nav(it.go) : null }, h('span', { class: 'rd-k' }, s >= 0.9 ? '✅' : s >= 0.6 ? '🟡' : '🔴', ' ', it.k),
        h('span', { class: 'rd-bar' }, h('i', { style: { width: (s * 100).toFixed(0) + '%' } })), h('span', { class: 'rd-tip muted' }, it.tip));
    })));
  const ctrl = h('div', { class: 'card no-print rep-ctrl' },
    h('div', { class: 'row wrap', style: { gap: '8px' } }, h('b', 'תקופה:'),
      [7, 14, 30].map(n => h('button', { class: 'chip' + (S.range === n ? ' on' : ''), onClick: () => { S.range = n; renderReport(el, ctx); } }, `${n} ימים`))),
    h('div', { class: 'row wrap', style: { gap: '8px', marginTop: '12px' } },
      h('button', { class: 'btn primary grow', onClick: () => window.print() }, '🖨️ הדפסה / PDF'),
      h('button', { class: 'btn wa grow', onClick: () => ui.shareText(waSummary(ctx, S.range), 'סיכום בטיחות מזון') }, '📲 סיכום לווצאפ')),
    ctx.module('docs') ? h('button', { class: 'btn ghost block', style: { marginTop: '8px' }, onClick: () => ctx.nav('docs/pack') }, '🕵️ תיק מסמכים לפקח — PDF אחד') : null,
    h('p', { class: 'muted', style: { marginTop: '8px', fontSize: '13px' } }, 'בהדפסה בוחרים "שמירה כ-PDF" — ומקבלים קובץ מסודר לתת לפקח.'));
  // On a phone the A4 page is shown whole, like a sheet of paper; a tap enlarges it.
  const rep = buildReport(ctx, S.range);
  const wrapEl = h('div', { class: 'rep-wrap' + (S.repFull ? ' full' : '') }, rep);
  const zoomBtn = h('button', { class: 'chip zoom-t no-print', type: 'button', onClick: () => { S.repFull = !S.repFull; renderReport(el, ctx); } });
  const fit = () => {
    const w = wrapEl.clientWidth - 28;
    const small = w > 0 && w < 600;
    zoomBtn.hidden = !small;
    zoomBtn.textContent = S.repFull ? '↔ התאמה למסך' : '🔍 הגדלה';
    rep.style.zoom = small && !S.repFull ? (w / 600).toFixed(3) : '';
  };
  rep.addEventListener('click', () => { if (!zoomBtn.hidden) { S.repFull = !S.repFull; renderReport(el, ctx); } });
  mount(el, ready, ctrl, h('div', { class: 'rep-bar no-print' }, h('span', { class: 'muted' }, 'תצוגה מקדימה של הדף המודפס'), zoomBtn), wrapEl);
  fit(); requestAnimationFrame(fit); // the tab body may not be on the page yet on first paint
}

// ======================================================================
//                           CHECK SETTINGS
// ======================================================================
async function editCheck(ctx, c) {
  const store = ctx.store;
  const v = await ui.formDialog(c ? 'עריכת בדיקה' : 'בדיקה חדשה', [
    { key: 'title', label: 'מה בודקים', value: c && c.title, required: true, autofocus: !c, placeholder: 'רצפת חדר הקמח נקייה' },
    { key: 'area', label: 'אזור', type: 'select', value: c ? c.area : AREAS[0].id, options: AREAS.map(a => ({ value: a.id, label: `${a.emoji} ${a.id}` })) },
    { key: 'freq', label: 'תדירות', type: 'select', value: c ? c.freq || 'daily' : 'daily', half: true, options: Object.entries(FREQ).map(([value, label]) => ({ value, label })) },
    { key: 'when', label: 'מתי', type: 'select', value: c ? c.when || 'any' : 'any', half: true, options: Object.entries(WHEN).map(([value, label]) => ({ value, label })) },
    { key: 'ref', label: 'סעיף בדוח (לא חובה)', value: c && c.ref, dir: 'ltr', placeholder: '1.1.2', half: true },
  ], { extra: c ? delButton('מחיקת הבדיקה', `למחוק את "${c.title}"? הסימונים הישנים יישארו ביומן.`, () => store.remove('checks', c.id)) : null });
  if (!v) return;
  const order = c && c.area === v.area ? c.order : Math.max(0, ...store.list('checks').filter(x => x.area === v.area).map(x => x.order || 0)) + 1;
  store.put('checks', { ...(c || { createdAt: nowISO() }), ...v, order, id: c && c.id });
  toast('נשמר', { kind: 'ok' });
}

function renderSetup(el, ctx) {
  const checks = checksAll(ctx.store);
  const mgr = ctx.isManager();
  const byArea = AREAS.map(a => a.id).concat([...new Set(checks.map(c => c.area))].filter(a => !AREA[a]));
  mount(el,
    mgr ? h('button', { class: 'btn primary block', style: { marginBottom: '6px' }, onClick: () => editCheck(ctx, null) }, '+ בדיקה חדשה')
      : h('div', { class: 'card' }, h('p', { class: 'muted' }, 'רק מנהלים יכולים לשנות את רשימת הבדיקות.')),
    h('p', { class: 'muted tip' }, `${checks.length} בדיקות · ${checks.filter(isDaily).length} יומיות · ${checks.filter(c => c.freq === 'weekly').length} שבועיות · ${checks.filter(c => c.freq === 'monthly').length} חודשיות`),
    !checks.length ? ui.empty('📋', 'אין עדיין בדיקות.') : null,
    byArea.map(a => {
      const list = checks.filter(c => (c.area || 'כללי') === a);
      if (!list.length) return null;
      return ui.section(`${areaOf(a).emoji} ${a}`, h('div', { class: 'card ck-card' }, list.map(c => h('button', { class: 'set-li', disabled: !mgr, onClick: () => editCheck(ctx, c) },
        h('span', { class: 'grow' }, h('span', { class: 'set-t' }, c.title),
          h('span', { class: 'set-p' }, pill(FREQ[c.freq || 'daily'], c.freq === 'monthly' ? 'gold' : c.freq === 'weekly' ? 'info' : ''), c.when && c.when !== 'any' ? pill(WHEN[c.when]) : null, c.ref ? pill(h('span', 'סעיף ', num(c.ref))) : null)),
        mgr ? h('span', { class: 'arr' }, '✎') : null))));
    }));
}

// ======================================================================
//                                CSS
// ======================================================================
function injectCSS() {
  if (document.getElementById('css-' + MID)) return;
  const st = document.createElement('style');
  st.id = 'css-' + MID;
  st.textContent = `
.m-safety .check.on{animation:none}
.m-safety .check.on.just{animation:mSafPop .42s cubic-bezier(.3,1.6,.5,1)}
@keyframes mSafPop{0%{transform:scale(.6)}55%{transform:scale(1.25)}100%{transform:scale(1)}}
.m-safety .check.x{background:var(--bad);border-color:var(--bad);font-weight:900}
.m-safety .hint-line{font-size:12.5px;color:var(--muted);text-align:center;margin:-2px 0 10px}
.m-safety .tip{font-size:13px;text-align:center;margin:8px 0 14px}

/* hero */
.m-safety .hero-ck{padding:16px;overflow:hidden}
.m-safety .hero-ck .ring-label{font-size:19px;font-family:var(--serif);font-weight:900}
.m-safety .hero-k{font:900 25px/1.15 var(--serif);color:var(--brown);margin-bottom:3px}
.m-safety .hero-ck.good::after{content:"✨";position:absolute;top:10px;inset-inline-end:14px;font-size:22px;animation:mSafTw 2.4s ease-in-out infinite}
@keyframes mSafTw{50%{transform:scale(1.25) rotate(12deg);opacity:.7}}
.m-safety .who-did{font-size:12.5px;color:var(--muted);font-weight:600}
.m-safety .stat-links{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:14px}
.m-safety .sl{display:flex;flex-direction:column;align-items:center;gap:2px;padding:9px 4px;border-radius:12px;background:var(--paper);border:1px solid var(--line);font:700 12.5px/1.2 var(--sans);color:var(--brown-2);min-height:54px;justify-content:center;text-align:center}
.m-safety .sl span{font-size:19px}
.m-safety .sl.bad{background:var(--bad-bg);color:var(--bad);border-color:rgba(168,58,44,.3)}
.m-safety .sl.warn{background:var(--warn-bg);color:var(--warn)}
.m-safety .sl.ok{color:var(--ok)}
.m-safety .sl:active{transform:scale(.96)}

.m-safety .bad-li{display:flex;align-items:baseline;flex-wrap:wrap;gap:2px;width:100%;text-align:start;padding:9px 0;border-top:1px dashed var(--line);min-height:44px}
.m-safety .bad-li .fix{margin-inline-start:auto;color:var(--bad);font-weight:800;font-size:13px;white-space:nowrap}

/* filters + groups */
.m-safety .filt{margin:0 0 12px;flex-wrap:nowrap}
.m-safety .filt .chip{flex:1;justify-content:center;min-height:42px;white-space:nowrap;padding:0 8px;gap:5px}
.m-safety .cnt{min-width:20px;height:20px;padding:0 6px;border-radius:10px;background:var(--gold);color:#fff;font:800 11.5px/20px var(--sans);text-align:center}
.m-safety .cnt.ok{background:var(--ok)}
.m-safety .grp{margin-bottom:6px}
.m-safety .grp-head{display:flex;align-items:center;gap:8px;width:100%;padding:8px 4px;min-height:44px;color:var(--brown);text-align:start}
.m-safety .grp-emoji{font-size:20px}
.m-safety .grp-name{font:700 18px/1.2 var(--serif);white-space:nowrap}
.m-safety .grp-bar{display:flex;flex:1;height:5px;border-radius:3px;background:var(--line);overflow:hidden;margin:0 4px}
.m-safety .grp-bar i{display:block;height:100%;background:linear-gradient(270deg,var(--gold),var(--ok));border-radius:3px;transition:width .4s cubic-bezier(.2,.8,.2,1)}
.m-safety .grp.all .grp-bar i{background:var(--ok)}
.m-safety .grp.all .grp-head{opacity:.85}
.m-safety .chev{font-size:18px;transition:transform .2s;color:var(--muted)}
.m-safety .chev.up{transform:rotate(180deg)}
.m-safety .ck-card{padding:2px 6px}
.m-safety .ck{display:flex;align-items:center;gap:12px;padding:12px 6px;min-height:62px;border-bottom:1px dashed var(--line);cursor:pointer;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;border-radius:10px;transition:background .15s}
.m-safety .ck:last-child{border-bottom:none}
.m-safety .ck:active{background:var(--line)}
.m-safety .ck:focus-visible{outline:2px solid var(--gold);outline-offset:-2px}
.m-safety .ck .check{width:34px;height:34px;border-radius:10px;font-size:19px}
.m-safety .ck-main{flex:1;min-width:0}
.m-safety .ck-title{font-weight:700;line-height:1.3}
.m-safety .ck.done .ck-title{color:var(--muted);font-weight:600}
.m-safety .ck.bad{background:var(--bad-bg)}
.m-safety .ck-sub{display:flex;flex-wrap:wrap;gap:4px 10px;font-size:12.5px;color:var(--muted);margin-top:2px;font-weight:600}
.m-safety .ck-sub .by{color:var(--ok)} .m-safety .ck-sub .by.bad{color:var(--bad)}
.m-safety .ck-sub .when.close{color:var(--info)} .m-safety .ck-sub .when.open{color:var(--warn)}
.m-safety .ck-note{font-size:13px;color:var(--brown-2);margin-top:3px;background:var(--paper);padding:4px 8px;border-radius:8px;display:inline-block}
.m-safety .more{width:40px;height:40px;flex:none;border-radius:50%;font:900 20px/1 var(--sans);color:var(--muted)}
.m-safety .more:active{background:var(--line-2)}
.m-safety .per{font:600 13px var(--sans);color:var(--muted)}
.m-safety .doc-link{display:flex;align-items:center;gap:12px;width:100%;text-align:start;margin:4px 0 14px;border-style:dashed;border-color:var(--line-2);background:var(--paper)}
.m-safety .doc-link b{display:block;color:var(--brown)}
.m-safety .doc-link .muted{font-size:13px}
.m-safety .doc-emoji{font-size:28px}
.m-safety .arr{font-size:22px;color:var(--gold-d);font-weight:800}
.m-safety .doc-link:active{transform:scale(.98)}

/* check sheet */
.m-safety.sheet-ck .bad-note{background:var(--bad-bg);color:var(--bad);border-radius:12px;padding:10px 12px;margin-bottom:12px;font-size:14px}
.m-safety.sheet-ck .chips .chip{min-height:38px}

/* confetti */
.m-safety.confetti{position:fixed;inset:0;pointer-events:none;z-index:300;overflow:hidden}
.m-safety.confetti i{position:absolute;top:-20px;display:block;animation-name:mSafFall;animation-timing-function:cubic-bezier(.25,.6,.5,1);animation-fill-mode:forwards;opacity:.95}
@keyframes mSafFall{0%{transform:translate(0,0) rotate(0)}100%{transform:translate(var(--dx),105vh) rotate(var(--rot));opacity:.7}}
.m-safety.confetti .burst{position:absolute;top:38%;left:50%;font-size:90px;transform:translate(-50%,-50%) scale(.2);animation:mSafBurst 1.3s cubic-bezier(.2,1.4,.4,1) forwards}
@keyframes mSafBurst{40%{transform:translate(-50%,-50%) scale(1.15);opacity:1}100%{transform:translate(-50%,-60%) scale(1.4);opacity:0}}

/* temps */
.m-safety .remind .rem-ico{font-size:30px}
.m-safety .fr-grid{display:grid;grid-template-columns:1fr;gap:0 12px}
@media (min-width:620px){.m-safety .fr-grid{grid-template-columns:1fr 1fr}}
.m-safety .fr{padding:12px 14px 12px;border-inline-start:5px solid var(--line-2)}
.m-safety .fr.ok{border-inline-start-color:var(--ok)}
.m-safety .fr.bad{border-inline-start-color:var(--bad);background:linear-gradient(0deg,var(--card),var(--bad-bg))}
.m-safety .fr.stale{border-inline-start-color:var(--warn)}
.m-safety .fr-head{display:flex;align-items:center;gap:8px;width:100%;text-align:start;min-height:40px}
.m-safety .fr-head b{font:700 18px/1.2 var(--serif);color:var(--brown);margin-inline-end:6px}
.m-safety .fr-head .muted{font-size:13px}
.m-safety .fr-emoji{font-size:22px}
.m-safety .ed{width:36px;height:36px;font-size:16px;color:var(--muted)}
.m-safety .fr-mid{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:4px 0 6px;cursor:pointer}
.m-safety .fr-temp{font:900 42px/1 var(--serif);color:var(--brown);text-align:start}
.m-safety .fr.ok .fr-temp{color:var(--ok)} .m-safety .fr.bad .fr-temp{color:var(--bad)} .m-safety .fr.stale .fr-temp{color:var(--warn)}
.m-safety .fr-when{font-size:12.5px;color:var(--muted);font-weight:600;margin-top:4px}
.m-safety .spark{flex:none;overflow:visible}
.m-safety .spark .band{fill:var(--ok);opacity:.13}
.m-safety .spark .line{fill:none;stroke:var(--gold);stroke-width:2;stroke-linejoin:round;stroke-linecap:round}
.m-safety .spark .none{stroke:var(--line-2);stroke-width:2;stroke-dasharray:3 4}
.m-safety .spark .okp{fill:var(--ok)} .m-safety .spark .oor{fill:var(--bad)}
.m-safety .spark .last{stroke:var(--card);stroke-width:2}
.m-safety .fr-act{font-size:13px;color:var(--brown-2);background:var(--paper);border-radius:8px;padding:5px 9px;margin-bottom:6px}
.m-safety .fr-act.bad{color:var(--bad);background:var(--bad-bg);font-weight:700}
.m-safety .fr-foot{display:flex;align-items:center;gap:8px}
.m-safety .slot{font-size:12.5px;font-weight:700;color:var(--muted);background:var(--paper);border-radius:999px;padding:5px 10px}
.m-safety .slot.on{color:var(--ok);background:var(--ok-bg)}
.m-safety .rec{margin-inline-start:auto;min-height:42px;padding:0 16px;font-size:15px}

/* number pad */
.m-safety.padw{display:flex;flex-direction:column;gap:10px;padding-bottom:4px}
.m-safety .pad-flash{background:var(--ok-bg);color:var(--ok);font-weight:700;font-size:14px;text-align:center;border-radius:12px;padding:8px 10px;animation:mSafFlash .4s ease}
@keyframes mSafFlash{from{opacity:0;transform:translateY(-6px)}}
.m-safety .pad-fr{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;margin:0 -16px;padding:2px 16px 4px}
.m-safety .pad-fr::-webkit-scrollbar{display:none}
.m-safety .pad-fr .chip{flex:none;min-height:40px;display:block;line-height:37px;max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.m-safety .pad-fr .chip.done:not(.on){color:var(--ok);border-color:rgba(61,122,74,.35)}
.m-safety .pad-top{display:grid;grid-template-columns:52px 1fr;grid-template-rows:auto auto;align-items:center;gap:0 8px}
.m-safety .pad-disp{grid-column:2;grid-row:1;text-align:center;font:900 64px/1.05 var(--serif);color:var(--brown);border-radius:18px;background:var(--paper);padding:8px 0 4px;border:2px solid var(--line);transition:color .15s,border-color .15s,background .15s}
.m-safety .pad-disp.empty{color:var(--line-2)}
.m-safety .pad-disp.ok{color:var(--ok);border-color:rgba(61,122,74,.45);background:var(--ok-bg)}
.m-safety .pad-disp.bad{color:var(--bad);border-color:rgba(168,58,44,.5);background:var(--bad-bg)}
.m-safety .pad-disp.shake{animation:mSafShake .35s}
@keyframes mSafShake{20%,60%{transform:translateX(-8px)}40%,80%{transform:translateX(8px)}}
.m-safety .bksp{grid-column:1;grid-row:1;width:52px;height:52px;border-radius:14px;font-size:24px;color:var(--brown-2);background:var(--paper);border:1px solid var(--line)}
.m-safety .pad-range{grid-column:1/3;grid-row:2;display:flex;justify-content:center;gap:10px;font-size:14px;color:var(--muted);margin-top:6px}
.m-safety .pad-range b{color:var(--brown)}
.m-safety .same{align-self:center;font-size:13.5px;font-weight:700;color:var(--gold-d);padding:6px 12px;border-radius:999px;background:var(--paper);border:1px dashed var(--line-2);min-height:36px}
.m-safety .same.ghost{border:none;background:none;color:var(--muted)}
.m-safety .keys{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.m-safety .key{height:60px;border-radius:16px;background:var(--paper);border:1px solid var(--line);font:800 28px/1 var(--sans);color:var(--ink);box-shadow:0 2px 0 var(--line);transition:transform .06s,background .1s}
.m-safety .key:active{transform:translateY(2px) scale(.97);background:var(--line);box-shadow:none}
.m-safety .key.minus{font-size:22px;color:var(--info)}
.m-safety .key.minus.hot{background:var(--info-bg)}
.m-safety.padw .btn.big{margin-top:2px}
.m-safety .alertw{text-align:center;padding:4px 0}
.m-safety .al-ico{font-size:44px;animation:mSafPulse 1s ease-in-out 3}
@keyframes mSafPulse{50%{transform:scale(1.2)}}
.m-safety .al-t{font:900 24px/1.2 var(--serif);color:var(--bad)}
.m-safety .al-v{font:900 60px/1.1 var(--serif);color:var(--bad);margin:4px 0}
.m-safety .al-s{font-weight:700;color:var(--brown-2)}
.m-safety .al-q{margin:14px 0 8px;font-weight:700}
.m-safety .alertw .chips{justify-content:center;margin-bottom:10px}
.m-safety .alertw .chip.on{background:var(--bad);border-color:var(--bad);color:#fff}
.m-safety.hist .hv{font:900 22px/1 var(--serif);min-width:58px;text-align:center}
.m-safety.hist .hv.ok{color:var(--ok)} .m-safety.hist .hv.bad{color:var(--bad)}
.m-safety.hist .spark{width:100%;height:80px}

/* actions */
.m-safety .act-head .ah-ico{font-size:30px}
.m-safety .ah-n{text-align:center;font:900 28px/1 var(--serif);color:var(--brown)}
.m-safety .ah-n small{display:block;font:700 11px var(--sans);color:var(--muted)}
.m-safety .pbar{display:flex;height:8px;border-radius:4px;background:var(--line);overflow:hidden;margin-top:12px}
.m-safety .pbar i{display:block;height:100%;border-radius:4px;background:linear-gradient(270deg,var(--gold),var(--ok));transition:width .5s}
.m-safety .act{border-inline-start:5px solid var(--info)}
.m-safety .act.soon{border-inline-start-color:var(--warn)}
.m-safety .act.urgent{border-inline-start-color:var(--bad)}
.m-safety .act-t{margin:8px 0 6px!important;font-size:18px!important}
.m-safety .act-meta{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;font-size:14px;color:var(--brown-2);font-weight:600}
.m-safety .own{display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:0 12px 0 4px;border-radius:999px;border:1.5px dashed var(--line-2);font-weight:700;color:var(--brown-2)}
.m-safety .own .avatar{width:28px;height:28px;font-size:11px}
.m-safety .act-note{font-size:13.5px;color:var(--muted);margin-top:6px}
.m-safety .done-box summary{cursor:pointer;font-weight:800;color:var(--ok);padding:12px 4px;min-height:44px;list-style:none}
.m-safety .done-box summary::-webkit-details-marker{display:none}
.m-safety .done-box summary::before{content:"▸ ";display:inline-block;transition:transform .2s}
.m-safety .done-box[open] summary::before{transform:rotate(90deg)}
.m-safety .done-box .li-title{color:var(--muted);font-weight:600}
.m-safety.owners{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;padding-bottom:8px}
.m-safety .own-btn{display:flex;flex-direction:column;align-items:center;gap:6px;padding:12px 4px;border-radius:14px;border:1.5px solid var(--line);font-weight:700}
.m-safety .own-btn.on{border-color:var(--gold);background:var(--paper)}
.m-safety .own-btn .avatar{width:44px;height:44px}

/* pest */
.m-safety .ps-ico{font-size:30px}
.m-safety .visit .v-date{flex:none;width:58px;text-align:center;background:var(--paper);border-radius:12px;padding:8px 4px}
.m-safety .visit .v-date b{display:block;font:900 20px/1 var(--serif);color:var(--brown)}
.m-safety .visit .v-date small{font-size:11.5px;color:var(--muted);font-weight:700}
.m-safety .portal-tg{display:flex;align-items:center;gap:10px;width:100%;margin-top:10px;padding:8px 10px;border-radius:12px;background:var(--paper);min-height:48px;font-weight:700;text-align:start;color:var(--brown-2)}
.m-safety .scan-btn{display:flex;align-items:center;justify-content:center;width:100%;margin-top:8px;min-height:44px;border-radius:12px;border:1.5px dashed var(--line-2);font-weight:700;font-size:14px;color:var(--brown-2)}
.m-safety .scan-btn.on{border-style:solid;color:var(--info);border-color:var(--info)}
.m-safety .portal-tg.on{background:var(--ok-bg);color:var(--ok)}

/* report */
.m-safety .ready .rd-t{font:900 21px/1.2 var(--serif);color:var(--brown)}
.m-safety .rd-items{margin-top:12px;display:flex;flex-direction:column;gap:8px}
.m-safety .rd-i{display:grid;grid-template-columns:1fr 70px;grid-template-rows:auto auto;gap:2px 10px;align-items:center}
.m-safety button.rd-i{width:calc(100% + 16px);margin:0 -8px;padding:6px 8px;min-height:44px;border:0;border-radius:12px;background:none;color:inherit;font:inherit;text-align:start;cursor:pointer}
.m-safety button.rd-i:active{background:var(--line)}
.m-safety button.rd-i .rd-tip::after{content:' ‹';font-weight:700;color:var(--muted)}
.m-safety .rd-k{font-weight:700;font-size:14.5px}
.m-safety .rd-bar{display:flex;height:6px;border-radius:3px;background:var(--line);overflow:hidden}
.m-safety .rd-bar i{display:block;height:100%;background:var(--gold)}
.m-safety .rd-tip{grid-column:1/3;font-size:12.5px}
.m-safety .rep-wrap{overflow-x:auto;margin:0 -14px 10px;padding:4px 14px 14px}
.m-safety .rep{--ink:#1b1b1b;--muted:#555;background:#fff;color:#1b1b1b;border-radius:6px;box-shadow:0 10px 30px -12px rgba(0,0,0,.45);padding:22px 18px;min-width:600px;font-size:12.5px;line-height:1.4;font-family:var(--sans)}
.m-safety .rep .rh{display:flex;justify-content:space-between;gap:16px;border-bottom:2.5px solid #1b1b1b;padding-bottom:10px;margin-bottom:10px}
.m-safety .rep .rh-name{font:900 28px/1.05 var(--serif);color:#1b1b1b}
.m-safety .rep .rh-sub{font-weight:700;margin-top:4px}
.m-safety .rep .rh-meta{text-align:end;font-size:12px}
.m-safety .rep .small{font-size:10.5px;color:#555}
.m-safety .rep .rnote{color:#555;font-style:italic;margin:6px 0}
.m-safety .rep .rk{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin:10px 0 4px}
.m-safety .rep .rk>div{border:1px solid #bbb;border-radius:6px;padding:6px;text-align:center}
.m-safety .rep .rk b{display:block;font:900 20px/1.1 var(--serif)}
.m-safety .rep .rk span{font-size:10.5px;color:#444}
.m-safety .rep .rs{margin-top:14px}
.m-safety .rep h2{font:800 15px/1.2 var(--sans);margin-bottom:6px;border-bottom:1px solid #1b1b1b;padding-bottom:3px}
.m-safety .rep h3{font:700 13px/1.2 var(--sans);margin:10px 0 4px}
.m-safety .rep h3 small{font-weight:500;color:#555}
.m-safety .rep .rt{width:100%;border-collapse:collapse;font-size:11.5px}
.m-safety .rep .rt th{background:#eee;font-weight:800;text-align:start;padding:4px 5px;border:1px solid #999}
.m-safety .rep .rt td{padding:3px 5px;border:1px solid #bbb;vertical-align:top}
.m-safety .rep .rt td.c{text-align:center;width:44px}
.m-safety .rep .rt td.c.ok{color:#226633;font-weight:800}
.m-safety .rep .rt td.c.no{color:#a33}
.m-safety .rep .rt td.c.part{color:#8a5a10;font-weight:700}
.m-safety .rep .rt .b{font-weight:800}
.m-safety .rep .rt .nw{white-space:nowrap}
.m-safety .rep .rt td.miss{font-size:10.5px;color:#444}
.m-safety .rep .rt .badn{color:#a33;font-weight:700}
.m-safety .rep .rt tr.zero td{color:#777}
.m-safety .rep .rt tr.live td{color:#8a7a68;font-style:italic}
.m-safety .rep .rt tr.oor td{background:#fbe6e2;font-weight:700}
.m-safety .rep .rt.temps td{font-size:10.5px}
.m-safety .rep .rt.temps td:first-child{width:60px}
.m-safety .rep .tv.bad b{text-decoration:underline}
.m-safety .rep .rsig{display:flex;gap:18px;flex-wrap:wrap;margin-top:24px;padding-top:12px;border-top:1px solid #1b1b1b;font-weight:700}
.m-safety .rep .rsig .ln{display:inline-block;width:150px;border-bottom:1px solid #1b1b1b;height:14px;vertical-align:bottom}
.m-safety .rep .rsig .ln.sm{width:90px}
.m-safety .rep .num{direction:ltr;unicode-bidi:isolate}

/* settings */
.m-safety .set-li{display:flex;align-items:center;gap:10px;width:100%;text-align:start;padding:11px 4px;min-height:56px;border-bottom:1px dashed var(--line)}
.m-safety .set-li:last-child{border-bottom:none}
.m-safety .set-li:disabled{opacity:1;pointer-events:none}
.m-safety .set-t{display:block;font-weight:700}
.m-safety .set-p{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}

/* touch targets: the kit's .sm buttons are 34px, too small for floury fingers */
.m-safety .btn.sm{min-height:40px}
.m-safety .rep-ctrl .chip,.m-safety .zoom-t{min-height:40px}
.m-safety .all-done{display:flex;align-items:center;gap:12px;width:100%;text-align:start;padding:14px 16px}
.m-safety .all-done b{display:block;color:var(--ok);font:800 17px/1.25 var(--serif)}
.m-safety .all-done .muted{font-size:13px}
.m-safety .ad-ico{width:38px;height:38px;flex:none;border-radius:50%;background:var(--ok);color:#fff;display:flex;align-items:center;justify-content:center;font:900 20px/1 var(--sans);animation:mSafPop .5s cubic-bezier(.3,1.6,.5,1)}
.m-safety .hide-done{display:flex;margin:0 auto 8px}
.m-safety .fix-chips{margin-top:10px}
.m-safety .rep-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:4px 2px 8px;font-size:13px}
.m-safety .rep-wrap:not(.full) .rep{cursor:zoom-in}
.m-safety .rep-wrap.full .rep{cursor:zoom-out}

/* widgets */
.m-safety.w-click{cursor:pointer}
.m-safety.w-click:active{transform:scale(.99)}
.m-safety .w-li{display:flex;align-items:center;gap:8px;padding:6px 0;border-top:1px dashed var(--line);font-size:14.5px}
.m-safety .w-li .grow{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.m-safety .w-sub{font-size:13px;color:var(--muted)}

@media (prefers-color-scheme:dark){
  .m-safety .rep{background:#f7f3ec}
  .m-safety .key{box-shadow:0 2px 0 rgba(0,0,0,.4)}
  .m-safety .cnt{color:#2a1a0c}
  .m-safety .tab.on .badge{background:#2a1a0c;color:#f0d9ae}
  .m-safety .ring svg circle:first-child{stroke:var(--line-2)}
}
@media print{
  @page{size:A4;margin:11mm}
  .m-safety .tab-body>:not(.rep-wrap){display:none!important}
  .m-safety .rep-wrap{overflow:visible;margin:0;padding:0}
  .m-safety .rep{zoom:1!important;box-shadow:none;border-radius:0;padding:0;min-width:0;background:#fff!important;color:#000!important;font-size:10pt}
  .m-safety .rep *{color:#000!important}
  .m-safety .rep .rt th{background:#eee!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .m-safety .rep .rt tr.oor td{background:#f1f1f1!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .m-safety .rep .rt thead{display:table-header-group}
  .m-safety .rep .rt tr{break-inside:avoid}
  .m-safety .rep .rs h2,.m-safety .rep h3{break-after:avoid}
  .m-safety .rep .rsig{break-inside:avoid}
}
`;
  document.head.appendChild(st);
}

// ======================================================================
//                               MODULE
// ======================================================================
const TAB_RENDER = { today: renderToday, temps: renderTemps, actions: renderActions, pest: renderPest, report: renderReport, setup: renderSetup };

function tabItems(ctx) {
  let st, tp, acts, ps;
  try { st = todayStatus(ctx); tp = tempStatus(ctx); acts = actionsAll(ctx.store).filter(a => a.status !== 'done'); ps = pestStatus(ctx); } catch { return []; }
  const urgentActs = acts.filter(a => countdown(a.due).kind === 'bad').length;
  const items = [
    { id: 'today', label: '✅ היום', badge: st.remaining.length || null },
    { id: 'temps', label: '🌡️ טמפ׳', badge: (tp.alerts.length ? '!' : tp.missing.length) || null },
    { id: 'actions', label: '🛠️ ליקויים', badge: urgentActs || null },
    { id: 'pest', label: '🐜 הדברה', badge: (ps.cd && ps.cd.d <= 3) || (ps.notUploaded.length && ps.visits.length) ? '!' : null },
    { id: 'report', label: '🖨️ דוח לפקח' },
  ];
  if (ctx.isManager()) items.push({ id: 'setup', label: '⚙️ בדיקות' });
  return items;
}

// the checks that belong to this part of the day come first (closing checks at night)
const nowFirst = list => { const w = slotOf(Date.now()) === 'am' ? 'open' : 'close'; return list.slice().sort((a, b) => (b.when === w) - (a.when === w)); };
function wCard(cls, onClick, ...children) {
  return h('div', { class: 'card m-safety w-click ' + cls, role: 'button', tabindex: '0', onClick, onKeydown: e => { if (e.key === 'Enter') onClick(); } }, ...children);
}

export default {
  id: MID,
  title: 'בטיחות מזון',

  render(root, ctx) {
    injectCSS();
    const tab = TAB_RENDER[ctx.params[0]] ? ctx.params[0] : 'today';
    const wrap = h('div', { class: 'm-safety' });
    root.appendChild(wrap);
    const body = h('div', { class: 'tab-body' });
    let tabsEl = null;
    const paint = () => {
      const keep = tabsEl ? tabsEl.scrollLeft : S.tabsScroll;
      tabsEl = ui.tabs(tabItems(ctx), tab, id => { S.tabsScroll = tabsEl.scrollLeft; ctx.nav(id === 'today' ? 'safety' : 'safety/' + id); });
      tabsEl.classList.add('no-print');
      try { TAB_RENDER[tab](body, ctx); }
      catch (e) { console.error(e); mount(body, ui.card(h('h3', 'אופס, משהו נשבר כאן'), h('p', { class: 'muted' }, String(e && e.message || e)))); }
      mount(wrap, tabsEl, body);
      tabsEl.scrollLeft = keep;
    };
    const off = ui.live(ctx.store, ['checks', 'checkLogs', 'fridges', 'temps', 'pest', 'actions', 'employees', 'files'], wrap, paint);
    const on = tabsEl && tabsEl.querySelector('.tab.on');
    if (on && !S.tabsScroll) { const r = on.getBoundingClientRect(); if (r.left < 0 || r.right > innerWidth) tabsEl.scrollLeft += r.left < 0 ? r.left - 14 : r.right - innerWidth + 14; }
    // refresh "x minutes ago", reminders and day rollover once a minute
    const tick = setInterval(() => {
      if (document.hidden || !wrap.isConnected) return;
      const a = document.activeElement;
      if (a && wrap.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) return;
      if (document.querySelector('.modal-back')) return;
      const y = scrollY; paint(); scrollTo(0, y);
    }, 60000);
    return () => { off(); clearInterval(tick); };
  },

  widgets(ctx) {
    try {
      injectCSS();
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
              ui.openWhatsApp(ps.last.phone, `שלום, כאן ${ctx.CONFIG.BAKERY} (יפת 262). נשמח לתאם את ביקור ההדברה${ps.next ? ` (${ps.cd.d < 0 ? 'היה מתוכנן' : 'מתוכנן'} ל-${fullDate(ps.next)})` : ''}. תודה!`);
            } }, '📲 תיאום') : null)) });
      }
      return out;
    } catch (e) { console.error('safety widgets', e); return []; }
  },

  quick() {
    return [
      { emoji: '✅', label: 'בדיקות היום', run: ctx => ctx.nav('safety') },
      { emoji: '🌡️', label: 'רישום טמפ׳', run: ctx => openPad(ctx) },
    ];
  },

  badge(ctx) {
    try {
      const st = todayStatus(ctx), tp = tempStatus(ctx);
      const hr = new Date().getHours();
      let n = tp.alerts.length + st.bad.length;
      if (hr >= 18 || hr < DAY_START_H) n += st.remaining.filter(c => !st.bad.some(b => b.c.id === c.id)).length;
      return n || null;
    } catch { return null; }
  },

  // for other modules
  openTempPad: (ctx, fridgeId) => openPad(ctx, fridgeId),
  todayStatus,
  // { visits, last, next, cd:{d,text,kind}|null, notUploaded, due } — docs uses it to time its pest-scan reminder
  pestStatus,
  // true while safety's own home card about the pest visit is showing (so docs doesn't add a second one)
  pestCardShown: ctx => { try { const ps = pestStatus(ctx); return !!(ps.cd && ps.cd.d <= 3); } catch { return false; } },
};
