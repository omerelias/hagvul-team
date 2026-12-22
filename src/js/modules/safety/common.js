// What every part of the safety area shares: the fixed lists, the bakery's clock, and reading the data.
import * as ui from '../../ui/index.js';
const { h, toast } = ui;

export const DAY_START_H = 5; // the last shift ends after midnight, so a "work day" runs 05:00 -> 05:00
export const AREAS = [
  { id: 'חדר קמח', emoji: '🌾', short: 'קמח' },
  { id: 'מחסן יבשים', emoji: '📦', short: 'יבשים' },
  { id: 'מקררים ומקפיאים', emoji: '🧊', short: 'קירור' },
  { id: 'ייצור ובצקים', emoji: '🥟', short: 'ייצור' },
  { id: 'חדר שטיפה', emoji: '🫧', short: 'שטיפה' },
  { id: 'שירותים', emoji: '🚻', short: 'שירותים' },
  { id: 'חדר אוכל', emoji: '🍽️', short: 'ח׳ אוכל' },
  { id: 'כללי', emoji: '📋', short: 'כללי' },
];
export const AREA = Object.fromEntries(AREAS.map((a, i) => [a.id, { ...a, i }]));
export const areaOf = name => AREA[name] || { id: name || 'כללי', emoji: '📋', short: name || 'כללי', i: 99 };
export const FREQ = { daily: 'כל יום', weekly: 'פעם בשבוע', monthly: 'פעם בחודש' };
export const WHEN = { open: 'פתיחה', close: 'סגירה', any: 'במהלך היום' };
export const TEMP_FIXES = ['הועבר למקרר אחר', 'הדלת נשארה פתוחה — נסגרה', 'כוונן התרמוסטט', 'מדידה חוזרת בעוד 30 דק׳', 'הוזמן טכנאי', 'מוצרים נזרקו'];
export const CHECK_FIXES = ['נוקה עכשיו', 'הושלם מלאי', 'דווח למנהל', 'הוזמן תיקון', 'יטופל במשמרת הבאה'];

// module state that survives tab switches
// filter: null = pick by time of day on first open (opening checks in the morning, closing at night)
export const S = { over: new Map(), filter: null, range: 30, just: null, openAreas: new Set(), tabsScroll: 0, showDone: false, repFull: false };

// ---------- time helpers ----------
export const HOUR = 3600e3;
export const wdOf = ts => ui.isoDate(new Date(new Date(ts).getTime() - DAY_START_H * HOUR));
export const workDay = () => wdOf(Date.now());
export const isEvening = () => { const hr = new Date().getHours(); return hr >= 17 || hr < DAY_START_H; };
export const slotOf = ts => { const hr = new Date(ts).getHours(); return hr >= DAY_START_H && hr < 15 ? 'am' : 'pm'; };
export const periodFor = (freq, day = workDay()) => freq === 'weekly' ? ui.weekStart(day) : freq === 'monthly' ? day.slice(0, 7) : day;
export const logId = (c, day) => `${periodFor(c.freq, day)}_${c.id}`;
export const monthName = ym => { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('he-IL', { month: 'long' }); };
// a date as typed in the settings; anything that isn't a date is shown as it is
export const looseDate = v => /^\d{4}-\d\d-\d\d$/.test(v || '') ? fullDate(v) : v || '';
export const fullDate = iso => ui.fmtDate(iso, { day: 'numeric', month: 'numeric', year: 'numeric' });
export const fmtT = v => { const n = Math.round(Number(v) * 10) / 10; return (Object.is(n, -0) ? 0 : n).toString(); };
export const nowISO = () => new Date().toISOString();
export const myName = ctx => (ctx.me() || {}).name || '';
export const deg = v => fmtT(v).replace('-', '−') + '°';
export const rangeEl = f => [h('span', { class: 'num' }, deg(f.min)), ' עד ', h('span', { class: 'num' }, deg(f.max))];

// ---------- data helpers ----------
export const sortChecks = list => list.sort((a, b) => areaOf(a.area).i - areaOf(b.area).i || (a.order ?? 0) - (b.order ?? 0) || String(a.title).localeCompare(String(b.title), 'he'));
export const checksAll = store => sortChecks(store.list('checks'));
export const isDaily = c => !c.freq || c.freq === 'daily';
export const getLog = (store, c, day) => store.get('checkLogs', logId(c, day));
export const okLog = l => !!l && l.ok !== false;
export const fridgesAll = store => store.list('fridges').sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.name).localeCompare(String(b.name), 'he'));
export const inRange = (f, v) => Number(v) >= Number(f.min) && Number(v) <= Number(f.max);
export const fridgeEmoji = f => f.kind === 'freezer' ? '❄️' : '🧊';
export function tempsByFridge(store) {
  const by = {};
  for (const t of store.list('temps')) (by[t.fridgeId] ||= []).push(t);
  for (const k in by) by[k].sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return by;
}
export const actionsAll = store => store.list('actions').sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')) || String(a.ref || '').localeCompare(String(b.ref || ''), 'he', { numeric: true }));
export const pestAll = store => store.list('pest').sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

// ---------- who may take back what (the same rules as hagvul_rule on the server) ----------
export const MARK_HOURS = 24, READING_HOURS = 6;
// Whoever wrote it, for a while; a manager always. Judged by byId only: rows from before personal sign-in
// have a name but no byId, and for those the server listens only to a manager.
export const isMine = (ctx, doc) => !!doc.byId && doc.byId === (ctx.me() || {}).id;
export const canCancel = (ctx, doc, hours) => ctx.isManager() || (isMine(ctx, doc) && Date.now() - Math.max(Date.parse(doc.at), Date.parse(doc.savedAt || doc.at)) < hours * HOUR);
export const canEditNote = (ctx, log) => canCancel(ctx, log, MARK_HOURS);
// what has to be done, a visit's details: whoever wrote it, or a manager (closing, taking on, portal: anyone)
export const canEdit = (ctx, doc) => ctx.isManager() || isMine(ctx, doc);

// ---------- saving ----------
// Changes some fields. Says so (and returns null) when someone deleted the document meanwhile.
export function change(store, col, id, patch) {
  const doc = store.update(col, id, patch);
  if (!doc) toast('מישהו מחק את זה בינתיים', { kind: 'warn' });
  return doc;
}
// After an edit form: sends only what this person changed, so what others changed meanwhile stays.
export function saveEdit(store, col, was, values) {
  const patch = {};
  for (const k in values) if (String(values[k] ?? '') !== String(was[k] ?? '')) patch[k] = values[k];
  return change(store, col, was.id, patch);
}
// the bakery's address in a message to someone outside
export const placeText = ctx => { const a = ctx.business().address; return `${ctx.CONFIG.BAKERY}${a ? ` (${a})` : ''}`; };
