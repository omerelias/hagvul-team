// "תיקונים ביומן": marks and readings that were cancelled or changed after they were written down.
// The list comes from the server's history, which nobody can edit, so it needs the internet. A plain first
// mark, a new reading, and writing what was done about a reading are the log itself, not corrections to it.
import * as ui from '../../ui/index.js';
import { DAY_START_H, monthName, fullDate, deg } from './common.js';
import { num } from './dom.js';
const { h, mount } = ui;

const LIMIT = 2000; // the most the server gives in one go, newest first

const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const clock = ts => ts ? num(ui.fmtDateTime(ts)) : null;
const dots = parts => parts.filter(p => p != null && p !== '').flatMap((p, i) => i ? [' · ', p] : [p]);

// History rows (newest first; `before`/`after` hold only the fields that changed) -> [{at, who, what, did, was}]
export function corrections(ctx, rows) {
  const store = ctx.store, byId = col => new Map(store.list(col, { includeDeleted: true }).map(d => [d.id, d]));
  const checks = byId('checks'), fridges = byId('fridges'), temps = byId('temps');
  const check = id => { // '<period>_<checkId>'
    const at = id.indexOf('_'), p = id.slice(0, at), c = checks.get(id.slice(at + 1));
    return [c ? c.title : 'בדיקה שהוסרה', ' · ', p.length === 7 ? monthName(p) : c && c.freq === 'weekly' ? ['שבוע ', num(ui.fmtDate(p))] : num(ui.fmtDate(p))];
  };
  const fridge = r => { const t = r.before && r.before.fridgeId ? r.before : temps.get(r.id), f = t && fridges.get(t.fridgeId); return ['טמפ׳ · ', f ? f.name : 'מקרר']; };
  const out = [], cancelled = new Map();
  for (const r of rows.slice().reverse()) {
    const b = r.before || {}, a = r.after || {}, mark = r.col === 'checkLogs';
    const x = { key: r.seq, at: r.at, who: r.emp_name || '—', what: mark ? check(r.id) : fridge(r) };
    if (r.act === 'new') { // marked again, or the cancelling was undone
      const c = cancelled.get(r.col + r.id);
      if (c) { c.x.did = [c.x.did, a.at === c.at ? ' · הוחזר: ' : ' · סומן שוב: ', x.who, ' ', clock(r.at)]; cancelled.delete(r.col + r.id); }
      continue;
    }
    if (r.act === 'del') {
      x.did = mark ? 'הסימון בוטל' : 'הרישום נמחק';
      x.was = dots([mark ? (b.ok === false ? '✗ לא תקין' : '✓ בוצע') : num(deg(b.value)), b.by, clock(b.at), mark ? b.note : b.action]);
      cancelled.set(r.col + r.id, { x, at: b.at });
    } else if (!mark) {
      if (!b.action) continue;
      x.did = a.action ? ['הפעולה המתקנת שונתה: ', a.action] : 'הפעולה המתקנת נמחקה';
      x.was = [b.action];
    } else if (b.prev && b.prev.at && b.prev.at === a.at) { // the mark over it was cancelled, and a colleague's earlier one is back
      x.did = ['הסימון בוטל, וחזר מה שרשם/ה ', a.by || b.prev.by || '—', b.prev.ok === false ? ': לא תקין' : ''];
      x.was = dots([b.ok === false ? '✗ לא תקין' : '✓ בוצע', b.by, clock(b.at), b.note]);
    } else if (has(b, 'ok') || has(a, 'ok') || has(a, 'at')) {
      // a field that isn't in `before` didn't change: no `by` there = it was the same person
      const wasBad = b.ok === false, turned = has(b, 'ok') && (a.ok === false) !== wasBad;
      x.did = !turned ? 'סומן מחדש' : wasBad ? 'תוקן וסומן תקין' : dots(['שונה ללא תקין', a.note]);
      x.was = dots([turned ? (wasBad ? '✗ לא תקין' : '✓ בוצע') : null, b.by || x.who, clock(b.at), b.note]);
    } else if (has(b, 'note') || has(a, 'note')) {
      x.did = a.note ? ['ההערה שונתה: ', a.note] : 'ההערה נמחקה';
      x.was = [b.note || 'בלי הערה'];
    } else continue;
    out.push(x);
  }
  return out.reverse();
}

// ---------- the section in the report ----------
// The report is drawn again on every change around it, so the last answer is kept and shown at once.
const R = { sig: '', from: '', state: 'none', list: [], note: null, el: null, busy: null };

// from: the first work day of the report's period
export function correctionsSection(ctx, from) {
  R.el = h('div', { class: 'corr' });
  const s = signature(ctx, from);
  if (R.from !== from) Object.assign(R, { from, state: 'none', list: [], note: null });
  if (ctx.store.mode === 'local') R.state = 'demo';
  else if (R.sig !== s || R.state === 'failed') { R.sig = s; load(ctx, from, s); }
  fill();
  return R.el;
}
// true = tried and couldn't
export const correctionsMissing = () => R.state === 'failed';
// for printing: null when nothing is on its way, else resolves when it is (or when it's clear it won't be)
export function correctionsReady(ms = 4000) {
  if (!R.busy) return null;
  return Promise.race([R.busy, new Promise(res => setTimeout(() => { if (R.state === 'none') { R.state = 'failed'; fill(); } res(); }, ms))]);
}

// changes when a mark or a reading did, here or on another phone
function signature(ctx, from) {
  let n = 0, last = '';
  for (const c of ['checkLogs', 'temps']) for (const d of ctx.store.list(c, { includeDeleted: true })) { n++; if (String(d._at) > last) last = String(d._at); }
  return [from, n, last].join('|');
}
function load(ctx, from, sig) {
  const store = ctx.store, start = ui.parseISO(from); start.setHours(DAY_START_H, 0, 0, 0);
  const job = R.busy = (async () => {
    try {
      if (store.pending) await store.sync(); // what was just changed here belongs in the list too
      const { changes: rows, since } = await store.changes(['checkLogs', 'temps'], { from: start.toISOString(), limit: LIMIT, fixes: true });
      if (R.sig !== sig) return; // a newer question is on its way
      Object.assign(R, { state: 'ok', list: corrections(ctx, rows), note: gap(store, start, rows, since) });
    } catch (e) { if (R.sig !== sig) return; console.warn('corrections not loaded', e); R.state = 'failed'; }
    fill();
  })().finally(() => { if (R.busy === job) R.busy = null; });
}
// The history may start later than the period (it wasn't always kept, and one answer has a limit): then say from when.
function gap(store, start, rows, since) {
  if (rows.length >= LIMIT) return ['מוצגים התיקונים מ-', num(fullDate(ui.isoDate(Date.parse(rows[rows.length - 1].at)))), '. קודמים יותר שמורים בשרת.'];
  const first = Math.min(Infinity, ...['checkLogs', 'temps'].flatMap(c => store.list(c)).map(d => Date.parse(d.at)).filter(t => t >= start.getTime()));
  const from = since ? Date.parse(since) : Infinity;
  if (first === Infinity || from - first < 864e5) return null;
  return from === Infinity ? ['על הרישומים בתקופה הזאת לא נשמר יומן תיקונים.'] : ['יומן התיקונים נשמר מ-', num(fullDate(ui.isoDate(from))), '.'];
}
function fill() {
  if (!R.el) return;
  const p = (...t) => h('p', { class: 'rnote' }, ...t);
  if (R.state === 'demo') return void mount(R.el, p('בהדגמה אין יומן תיקונים.'));
  if (R.state === 'none') return void mount(R.el, p('טוען את רשימת התיקונים…'));
  if (R.state === 'failed' && !R.list.length) return void mount(R.el, p('רשימת התיקונים לא נטענה: צריך חיבור לאינטרנט. התיקונים עצמם שמורים בשרת.'));
  mount(R.el,
    R.state === 'failed' ? p('אין חיבור כרגע: ייתכן שחסרים כאן התיקונים האחרונים.') : null,
    R.list.length ? h('table', { class: 'rt corr-t' },
      h('thead', h('tr', ['מתי', 'מי', 'רישום', 'מה תוקן', 'מה היה קודם'].map(t => h('th', t)))),
      h('tbody', R.list.map(x => h('tr', h('td', { class: 'nw' }, clock(x.at)), h('td', { class: 'nw' }, x.who), h('td', x.what), h('td', x.did), h('td', x.was)))))
      : R.note ? null : p('לא היו תיקונים בתקופה.'),
    R.note ? p(R.note) : null);
}

// ---------- the same, for one check, in its sheet ----------
export function checkCorrections(ctx, id) {
  const el = h('div', { class: 'ck-hist' });
  if (ctx.store.mode === 'local') return el;
  ctx.store.changes(['checkLogs'], { id, limit: 50, fixes: true }).then(({ changes: rows }) => {
    const list = corrections(ctx, rows);
    if (list.length) mount(el, h('b', 'תיקונים'), list.map(x => h('div', { class: 'ck-hist-li' }, clock(x.at), ' · ', x.who, ' · ', x.did, h('div', { class: 'muted' }, 'היה: ', x.was))));
  }, () => mount(el, h('span', { class: 'muted' }, 'אין חיבור, אז לא רואים כאן אם היו תיקונים.')));
  return el;
}
