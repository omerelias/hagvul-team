// The "אילוצים" tab: everyone marks when they can't or would rather work. A manager sees first who answered (avail-team.js).
import * as ui from '../../ui/index.js';
import { answers, nextMissing } from './avail-team.js';
import { S, getTypes, isPub } from './data.js';
import { weekShifts } from './knows.js';
import { hrsEl, shiftIcon, weekNav, withC } from './parts.js';
import { openShiftSheet } from './shift-sheets.js';
import { at, bakeryToday, dm, firstName, hoursIn, weekDays } from './time.js';

const { h, icon, mount, toast, avatar, empty } = ui;

// Edits that weren't handed in yet are kept per week and person, also on the phone itself: moving between weeks,
// closing the app or getting a new version never loses them. They belong to whoever wrote them, so the key ends
// with that person, and signing out removes them (store.js).
const LS = 'hg2:draft:avail:';
const place = (ctx, d) => LS + d.key + ':' + ((ctx.me() || {}).id || '');
function keepDraft(ctx, d) {
  try {
    if (d.dirty) localStorage.setItem(place(ctx, d), JSON.stringify({ marks: d.marks, from: d.from, note: d.note, base: d.base }));
    else localStorage.removeItem(place(ctx, d));
  } catch { /* storage is full or blocked: it stays in memory */ }
}
function savedDraft(at) {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(LS) && k.slice(LS.length, LS.length + 10) < ui.addDays(ui.weekStart(), -7)) localStorage.removeItem(k); // weeks that are over
    return JSON.parse(localStorage.getItem(at) || 'null');
  } catch { return null; }
}
// base: when the version it started from was handed in ('' = nothing was handed in yet); from: the marks it started from
function getDraft(ctx, ws, empId) {
  const key = `${ws}_${empId}`, at = place(ctx, { key });
  const doc = ctx.store.get('avail', key) || {};
  let d = S.drafts.get(at);
  const kept = d ? null : savedDraft(at);
  if (kept) { d = { key, ws, empId, marks: { ...(kept.marks || {}) }, from: kept.from || null, note: String(kept.note || ''), base: kept.base || '', dirty: true }; S.drafts.set(at, d); }
  if (!d || !d.dirty) { d = { key, ws, empId, marks: { ...(doc.marks || {}) }, from: { ...(doc.marks || {}) }, note: doc.note || '', base: doc.submittedAt || '', dirty: false }; S.drafts.set(at, d); }
  return d;
}
const MARK = { '': ['', 'אפשר'], no: ['x', 'אי אפשר'], prefer: ['star', 'עדיף'] };
const state = (kind, text, sign) => h('span', { class: 'mn-st ' + kind }, sign && icon(sign), text);
const NEXT = { '': 'no', no: 'prefer', prefer: '' };
let mineOpen = false; // a manager's own grid is folded until asked for

// Handing in. Returns how to take it back. from: a mark somebody else changed since then, and this person didn't, stays.
function handIn(ctx, ws, empId, { marks, from, note }) {
  const id = `${ws}_${empId}`, was = ctx.store.get('avail', id), now = (was || {}).marks || {};
  if (from) for (const k of new Set([...Object.keys(now), ...Object.keys(from)])) if ((now[k] || '') !== (from[k] || '') && (marks[k] || '') === (from[k] || '')) { if (now[k]) marks[k] = now[k]; else delete marks[k]; }
  ctx.store.put('avail', { ...was, id, weekStart: ws, empId, marks, note, submittedAt: new Date().toISOString(), submittedBy: (ctx.me() || {}).name || '' });
  ui.haptic(20);
  return () => ctx.store.update('avail', id, { marks: (was || {}).marks || {}, note: (was || {}).note || '', submittedAt: (was || {}).submittedAt || '' });
}
// "no limits" in one tap, here and from the home screen. A note that was already written goes along.
export function noLimits(ctx, ws, empId) {
  const dr = getDraft(ctx, ws, empId), kept = { marks: dr.marks, from: dr.from, note: dr.note, base: dr.base, dirty: dr.dirty };
  const back = handIn(ctx, ws, empId, { marks: {}, from: dr.from, note: dr.note.trim() });
  dr.dirty = false; keepDraft(ctx, dr);
  toast('קיבלנו: אין מגבלות. תודה', { kind: 'ok', ms: 6000, action: 'ביטול', onAction: () => { back(); Object.assign(dr, kept); keepDraft(ctx, dr); } });
}
// what this person handed in for the week before, moved to this week (kinds and days that still exist)
function lastWeek(ctx, ws, empId, keys) {
  const d = ctx.store.get('avail', `${ui.addDays(ws, -7)}_${empId}`);
  if (!d || !d.submittedAt) return null;
  const marks = {};
  for (const [k, v] of Object.entries(d.marks || {})) { const n = ui.addDays(k.slice(0, 10), 7) + k.slice(10); if (keys.has(n) && v) marks[n] = v; }
  return Object.keys(marks).length ? marks : null;
}

export function viewAvail(el, ctx, paint) {
  const mgr = ctx.isManager(), me = ctx.me() || {};
  if (!S.availWs) S.availWs = ui.addDays(ui.weekStart(), 7);
  const ws = S.availWs, types = getTypes(ctx);
  const who = (mgr && S.availFor && ctx.store.get('employees', S.availFor)) || me, own = who.id === me.id;
  const move = n => { S.availWs = ui.addDays(ws, 7 * n); paint(); };
  el.append(weekNav(ws, null, () => move(-1), () => move(1), () => { S.availWs = ui.weekStart(); paint(); }));
  if (!types.length) {
    el.append(empty('clock', 'קודם צריך להגדיר משמרות.', mgr ? h('button', { class: 'btn primary', onClick: () => ctx.nav('schedule/types') }, 'להגדרת משמרות') : null));
    return;
  }
  if (isPub(ctx, ws)) el.append(h('div', { class: 'card mn-pub' }, h('div', null, h('b', 'הסידור של השבוע הזה כבר פורסם'), h('div', { class: 'muted' }, mgr ? 'אפשר לעדכן אילוצים, אבל הסידור לא משתנה מזה לבד.' : 'משהו לא מסתדר? לוחצים על המשמרת שלך כאן למטה ומבקשים החלפה.')),
    own && !mgr ? h('button', { class: 'btn ghost mn-tap', onClick: () => { S.ws = ws; S.view = 'mine'; ctx.nav('schedule/week/' + ws); } }, 'המשמרות שלי') : null));
  const pick = id => {
    S.availFor = id === me.id ? null : id; mineOpen = id === me.id;
    paint(); requestAnimationFrame(() => { const t = document.querySelector('.mn-av-top'); if (t) t.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); });
  };
  const form = grid(ctx, ws, who, types, paint, pick);
  if (!mgr) { el.append(form); return; }
  if (!own) {
    const next = nextMissing(ctx, ws, who.id);
    el.append(h('div', { class: 'sch-banner info mn-av-top' }, avatar(who.name, who.color), h('span', { class: 'grow' }, 'ממלאים בשם ', h('b', who.name)),
      h('button', { class: 'btn ghost sm mn-tap', onClick: () => { S.availFor = null; paint(); } }, 'לרשימה'),
      next ? h('button', { class: 'btn ghost sm mn-tap', onClick: () => pick(next.id) }, 'דילוג') : null), form);
    return;
  }
  const sent = (ctx.store.get('avail', `${ws}_${me.id}`) || {}).submittedAt;
  const mine = h('details', { class: 'card mn-fold mn-av-top', open: mineOpen, onToggle: () => { mineOpen = mine.open; } },
    h('summary', h('b', { class: 'grow' }, 'האילוצים שלי'), sent ? state('ok', 'הוגש', 'check') : state('', 'עוד לא הוגש')), form);
  el.append(answers(ctx, ws, pick, paint), mine);
}

function grid(ctx, ws, who, types, paint, pick) {
  const me = ctx.me() || {}, own = who.id === me.id, days = weekDays(ws), today = bakeryToday(), pub = isPub(ctx, ws);
  const dr = getDraft(ctx, ws, who.id), doc = ctx.store.get('avail', dr.key), sent = !!(doc && doc.submittedAt);
  // in a published week: where this person works
  const works = new Map(pub ? (weekShifts(ctx, ws)[who.id] || []).map(x => [x.a.date + '|' + x.a.shiftId, x]) : []);
  const older = dr.dirty && sent && doc.submittedAt !== dr.base ? h('div', { class: 'sch-banner warn' }, h('span', { class: 'grow' }, `בינתיים הוגשה גרסה אחרת (${ui.fmtDateTime(doc.submittedAt)}). כאן מופיע מה שלא נשלח מהטלפון הזה.`),
    h('button', { class: 'btn ghost sm mn-tap', onClick: () => { dr.dirty = false; keepDraft(ctx, dr); paint(); } }, 'להציג את מה שהוגש')) : null;
  const stat = h('div', { class: 'sch-av-stat' });
  const after = h('p', { class: 'mn-av-after' }, h('b', 'קיבלנו, תודה.'), pub ? ' הסידור כבר פורסם, אז לשינוי במשמרת מבקשים החלפה.' : ' זה יילקח בחשבון כשבונים את הסידור. כשהוא יפורסם, המשמרות שלך יופיעו במסך הבית. עד אז אפשר לשנות כאן.');
  const paintStat = () => {
    const vals = Object.values(dr.marks), no = vals.filter(v => v === 'no').length, pr = vals.filter(v => v === 'prefer').length;
    mount(stat, dr.dirty ? state('warn', sent ? 'יש שינויים שלא נשלחו' : 'עוד לא נשלח') : sent ? state('ok', `הוגש ${ui.fmtDateTime(doc.submittedAt)}`, 'check') : pub || own && ctx.isManager() ? null : state('', 'עוד לא הוגש'),
      no || pr ? h('span', { class: 'muted' }, [no && `אי אפשר: ${no}`, pr && `עדיף: ${pr}`].filter(Boolean).join(' · ')) : null);
    after.hidden = !own || !sent || dr.dirty;
  };
  const dirty = () => { dr.dirty = true; keepDraft(ctx, dr); paintStat(); };
  const box = h('div', { class: 'sch-av' }), cells = {}, keys = new Set();
  box.style.setProperty('--n', types.length);
  const paintCell = k => {
    const v = dr.marks[k] || '', b = cells[k];
    b.className = 'sch-av-cell' + (v ? ' ' + v : '') + (b.disabled ? ' past' : '');
    mount(b, v ? icon(MARK[v][0], 'sch-av-e') : null, h('small', MARK[v][1]));
    b.setAttribute('aria-label', `${b.dataset.at}: ${MARK[v][1]}`);
  };
  box.append(h('div', { class: 'sch-av-corner' }), ...types.map(st => withC(h('div', { class: 'sch-av-h' }, h('span', { class: 'sch-av-k' }, shiftIcon(st), h('b', st.name)), hrsEl(hoursIn(st, days)[0].st)), st.color)));
  for (const d of days) {
    const gone = d < today, row = types.map(st => d + '|' + st.id).filter(k => !works.has(k));
    box.append(h('button', { class: 'sch-av-day' + (gone ? ' past' : ''), 'aria-label': `יום ${ui.DAYS[ui.dayOfWeek(d)]}, כל היום`, disabled: gone, onClick: () => {
      const allNo = row.every(k => dr.marks[k] === 'no');
      for (const k of row) { if (allNo) delete dr.marks[k]; else dr.marks[k] = 'no'; paintCell(k); }
      ui.haptic(10); dirty();
    } }, h('b', ui.DAYS_SHORT[ui.dayOfWeek(d)]), h('small', { class: 'num' }, dm(d))));
    for (const st of types) {
      const k = d + '|' + st.id, x = works.get(k), label = `${ui.DAYS[ui.dayOfWeek(d)]}, ${st.name}`;
      if (x) { box.append(withC(h('button', { class: 'sch-av-cell mn-av-mine' + (gone ? ' past' : ''), 'aria-label': `${label}: ${own ? 'המשמרת שלך' : 'במשמרת'}`, onClick: () => openShiftSheet(ctx, d, at(st, d)) }, h('span', { class: 'sch-av-e' }, shiftIcon(x.st)), h('small', own ? 'שלך' : 'במשמרת')), st.color)); continue; }
      const b = cells[k] = h('button', { class: 'sch-av-cell', disabled: gone, dataset: { at: label }, onClick: () => {
        const v = NEXT[dr.marks[k] || ''];
        if (v) dr.marks[k] = v; else delete dr.marks[k];
        paintCell(k); b.classList.add('tap'); ui.haptic(8); dirty();
      } });
      if (!gone) keys.add(k);
      paintCell(k); box.append(b);
    }
  }
  paintStat();
  const note = h('textarea', { rows: 2, placeholder: 'משהו שחשוב לדעת? למשל: ביום שני יש לי מבחן, בחמישי רק עד 20:00', onInput: ev => { dr.note = ev.target.value; dirty(); } });
  note.value = dr.note;
  const submit = () => {
    handIn(ctx, ws, who.id, { marks: { ...dr.marks }, from: dr.from, note: dr.note.trim() });
    dr.dirty = false; keepDraft(ctx, dr);
    if (own) { toast('קיבלנו, תודה', { kind: 'ok' }); return; }
    // in someone's name: straight on to the next one who did not answer
    const next = nextMissing(ctx, ws, who.id);
    toast(`נשמר בשם ${firstName(who.name)}. ${next ? `עכשיו ${firstName(next.name)}` : 'אין עוד למי למלא'}`, { kind: 'ok' });
    if (next) pick(next.id); else { S.availFor = null; paint(); window.scrollTo(0, 0); }
  };
  const before = sent ? null : lastWeek(ctx, ws, who.id, keys);
  return h('div', { class: ctx.isManager() && own ? 'mn-av-form' : 'card mn-av-form' }, older,
    h('div', { class: 'card-head' }, h('h3', own ? 'מתי נוח לך?' : `האילוצים של ${firstName(who.name)}`), stat),
    sent || pub ? null : h('div', { class: 'mn-av-quick' },
      h('button', { class: 'btn ghost', onClick: () => { if (own) noLimits(ctx, ws, who.id); else { dr.marks = {}; submit(); } } }, own ? 'אין לי מגבלות' : 'אין מגבלות'),
      before ? h('button', { class: 'btn ghost', onClick: () => { dr.marks = { ...before }; dirty(); for (const k in cells) paintCell(k); toast('מילאנו כמו בשבוע שעבר. נשאר רק להגיש'); } }, 'כמו בשבוע שעבר') : null),
    h('p', { class: 'muted sch-av-help' }, 'כל לחיצה על משבצת מחליפה: אפשר, אי אפשר, עדיף. לחיצה על היום מסמנת את כולו.'),
    box,
    h('label', { class: 'field sch-av-note' }, h('span', { class: 'field-label' }, 'הערה'), note),
    h('button', { class: 'btn primary big', onClick: submit }, sent ? 'עדכון ההגשה' : 'הגשה'), after);
}
