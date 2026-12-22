// סידור עבודה — weekly shift schedule for the bakery (06:00–03:00, shifts may cross midnight).
// Collections: shiftTypes, assign, avail, weeks, swaps (see CONTRACT.md).
import * as ui from '../../ui/index.js';

const { h, mount, toast, modal, confirmDialog, avatar, section, card, empty, pill } = ui;

const ID = 'schedule';
const COLS = ['assign', 'shiftTypes', 'weeks', 'avail', 'swaps', 'employees'];
const REST_H = 8;          // minimum rest between two shifts
const MAX_DEFAULT = 6;     // shifts a week when the employee has no maxShifts
const PREF_W = 0.12;       // how much a 'prefer' mark is worth vs. balanced load
const CONT_W = 0.015;      // tiny bonus for keeping the same shift through the week
const PALETTE = ['#b07a2a', '#3f6a75', '#4e5a8a', '#8a3b52', '#6b7a3a', '#a2542c', '#2f7a5a', '#8f6a24', '#7a4a22', '#5a3417'];
const JOBS = ['אופה', 'בצקים', 'קופה', 'דלפק', 'ניקיון', 'משלוחים', 'אחראי משמרת'];
const DEFAULT_TYPES = [
  { id: 'sht-morning', name: 'בוקר', start: '06:00', end: '14:00', color: '#b07a2a', need: [3, 3, 3, 3, 3, 4, 3], jobs: [], order: 1 },
  { id: 'sht-evening', name: 'ערב', start: '14:00', end: '22:00', color: '#3f6a75', need: [2, 2, 2, 3, 3, 3, 4], jobs: [], order: 2 },
  { id: 'sht-night', name: 'לילה', start: '22:00', end: '03:00', color: '#4e5a8a', need: [2, 2, 2, 3, 4, 4, 4], jobs: [], order: 3 },
];

// view state survives re-renders and tab switches
const S = { ws: null, day: 0, view: null, swipe: 0, gridX: null, availWs: null, availFor: null, drafts: new Map(), hMode: 'week', hAnchor: null, recent: new Map() };

// ---------- time ----------
const pad = n => String(n).padStart(2, '0');
const toMin = t => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '')); return m ? (+m[1]) * 60 + (+m[2]) : 0; };
const crosses = st => toMin(st.end) <= toMin(st.start);
const durH = st => (st ? ((((toMin(st.end) - toMin(st.start)) + 1440) % 1440) || 1440) / 60 : 0);
const isNight = st => crosses(st) || toMin(st.start) >= 20 * 60;
function interval(date, st) {
  const d = ui.parseISO(date), y = d.getFullYear(), mo = d.getMonth(), da = d.getDate();
  const s = new Date(y, mo, da, 0, toMin(st.start));
  let e = new Date(y, mo, da, 0, toMin(st.end));
  if (e <= s) e = new Date(y, mo, da + 1, 0, toMin(st.end));
  return [s.getTime(), e.getTime()];
}
const upcoming = (date, st) => interval(date, st)[0] > Date.now();
const shiftEmoji = st => { const hr = toMin(st.start) / 60; return hr >= 4 && hr < 11 ? '☀️' : hr >= 11 && hr < 18 ? '🌇' : '🌙'; };
const fmtH = n => { const r = Math.round(n * 10) / 10; return Number.isInteger(r) ? String(r) : r.toFixed(1); };
const plural = (n, one, many) => (n === 1 ? one : `${n} ${many}`);
const firstName = n => String(n || '').trim().split(/\s+/)[0] || '?';
const dm = iso => { const d = ui.parseISO(iso); return `${d.getDate()}.${d.getMonth() + 1}`; };
const monthName = d => d.toLocaleDateString('he-IL', { month: 'long' });
function rangeLabel(ws) {
  const a = ui.parseISO(ws), b = ui.parseISO(ui.addDays(ws, 6));
  return a.getMonth() === b.getMonth() ? `${a.getDate()}–${b.getDate()} ב${monthName(a)}` : `${a.getDate()} ב${monthName(a)} – ${b.getDate()} ב${monthName(b)}`;
}
function bakeryToday() { const d = new Date(); if (d.getHours() < 5) d.setDate(d.getDate() - 1); return ui.isoDate(d); }
const weekDays = ws => [0, 1, 2, 3, 4, 5, 6].map(i => ui.addDays(ws, i));
function weekLabel(ws) {
  const cur = ui.weekStart();
  return ws === cur ? 'השבוע' : ws === ui.addDays(cur, 7) ? 'שבוע הבא' : ws === ui.addDays(cur, -7) ? 'שבוע שעבר' : '';
}
function durText(ms) {
  const m = Math.max(1, Math.round(ms / 60000));
  if (m < 60) return `${m} דק׳`;
  const hh = Math.floor(m / 60), mm = m % 60;
  if (hh < 10) return mm >= 5 ? `${hh} שע׳ ו-${mm} דק׳` : `${hh} שע׳`;
  if (hh < 36) return `${hh} שע׳`;
  return `${Math.round(hh / 24)} ימים`;
}
function hrsEl(st) {
  return h('span', { class: 'num sch-hrs' }, `${st.start}–${st.end}`, crosses(st) ? h('sup', { title: 'למחרת' }, '+1') : null);
}
const withC = (el, color) => { el.style.setProperty('--c', color || PALETTE[0]); return el; };
const smAvatar = (name, color) => { const a = avatar(name, color); a.classList.add('sm'); return a; };

// ---------- data ----------
function getTypes(ctx) {
  return ctx.store.list('shiftTypes').filter(t => t.name && t.start && t.end)
    .sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || toMin(a.start) - toMin(b.start));
}
// every shift type ever made (deleted ones too): old assignments keep their hours
function typesEver(ctx) {
  const out = {};
  for (const t of ctx.store.list('shiftTypes', { includeDeleted: true })) if (t.start && t.end) out[t.id] = { ...t, name: t.name || 'משמרת' };
  for (const t of ctx.store.list('shiftTypes')) out[t.id] = t;
  return out;
}
const needOf = (st, date) => Math.max(0, Math.round(Number((st.need || [])[ui.dayOfWeek(date)]) || 0));
const maxOf = e => { const v = e && e.maxShifts; if (v === '' || v == null) return MAX_DEFAULT; const n = Number(String(v).replace(',', '.')); return isNaN(n) ? MAX_DEFAULT : Math.max(0, Math.floor(n)); };
const assignKey = (date, shiftId, empId) => `${date}_${shiftId}_${empId}`;
const weekDoc = (ctx, ws) => ctx.store.get('weeks', ws);
const isPub = (ctx, ws) => !!(weekDoc(ctx, ws) || {}).published;
const canSee = (ctx, ws) => ctx.isManager() || isPub(ctx, ws);
const liveSwap = s => s.status === 'open' || s.status === 'taken';
// a swap is still relevant while its shift has not ended
function swapAhead(ctx, s) {
  const st = ctx.store.get('shiftTypes', s.shiftId);
  return st ? interval(s.date, st)[1] > Date.now() : s.date >= ui.todayISO();
}

function buildData(ctx, ws) {
  const types = getTypes(ctx);
  const tById = Object.fromEntries(types.map(t => [t.id, t]));
  const days = weekDays(ws);
  const from = ui.addDays(ws, -1), to = ui.addDays(ws, 7);
  const range = ctx.store.list('assign').filter(a => a.date >= from && a.date <= to && tById[a.shiftId]);
  const week = range.filter(a => a.date >= ws && a.date <= days[6]);
  const all = ctx.allEmployees();
  const eById = Object.fromEntries(all.map(e => [e.id, e]));
  const avail = {};
  for (const d of ctx.store.list('avail')) if (d.weekStart === ws) avail[d.empId] = d;
  const emps = ctx.employees();
  const activeIds = new Set(emps.map(e => e.id));
  // cell = people on the team; ghost = assignments of someone who left (shown struck out, not counted)
  const cell = {}, ghost = {}, byEmp = {};
  for (const a of week) ((activeIds.has(a.empId) ? cell : ghost)[a.date + '|' + a.shiftId] ||= []).push(a);
  for (const a of range) (byEmp[a.empId] ||= []).push(a);
  for (const k in cell) cell[k].sort((a, b) => (eById[a.empId]?.name || '').localeCompare(eById[b.empId]?.name || '', 'he'));
  const swaps = {};
  for (const s of ctx.store.list('swaps')) if (liveSwap(s) && s.date >= ws && s.date <= days[6]) swaps[s.assignId] = s;
  return { ws, days, types, tById, range, week, emps, activeIds, all, eById, avail, cell, ghost, byEmp, swaps };
}

// How well does employee e fit shift st on date? (for the picker)
function evalCand(D, e, date, st) {
  const mine = D.byEmp[e.id] || [];
  const assigned = mine.some(a => a.date === date && a.shiftId === st.id);
  const others = mine.filter(a => !(a.date === date && a.shiftId === st.id));
  const weekMine = others.filter(a => a.date >= D.ws && a.date <= D.days[6]);
  const hours = weekMine.reduce((s, a) => s + durH(D.tById[a.shiftId]), 0) + (assigned ? durH(st) : 0);
  const shifts = weekMine.length + (assigned ? 1 : 0);
  const max = maxOf(e);
  const av = D.avail[e.id];
  const mark = ((av || {}).marks || {})[date + '|' + st.id] || null;
  const issues = [];
  if (mark === 'no') issues.push({ k: 'no', t: 'ביקש/ה לא לעבוד במשמרת הזו' });
  const same = others.find(a => a.date === date);
  if (same) issues.push({ k: 'day', t: `כבר ב${D.tById[same.shiftId].name} באותו יום` });
  const [s0, e0] = interval(date, st);
  for (const a of others) {
    if (a.date === date) continue;
    const ost = D.tById[a.shiftId];
    const [s1, e1] = interval(a.date, ost);
    const gap = s0 >= e1 ? s0 - e1 : s1 >= e0 ? s1 - e0 : -1;
    if (gap >= REST_H * 3600e3) continue;
    const dn = ui.DAYS[ui.dayOfWeek(a.date)];
    issues.push({ k: 'rest', t: gap < 0 ? `חופף ל${ost.name} של ${dn}` : s1 < s0 ? `רק ${fmtH(gap / 3600e3)} שע׳ מנוחה אחרי ${ost.name} של ${dn}` : `רק ${fmtH(gap / 3600e3)} שע׳ מנוחה לפני ${ost.name} של ${dn}` });
  }
  if (!assigned && shifts >= max) issues.push({ k: 'max', t: max === 0 ? 'לא משובץ/ת בדרך כלל' : `כבר ${shifts}/${max} משמרות השבוע` });
  if (st.jobs && st.jobs.length && !(e.jobs || []).some(j => st.jobs.includes(j))) issues.push({ k: 'job', t: `המשמרת צריכה: ${st.jobs.join(' / ')}` });
  return { e, assigned, hours, shifts, max, mark, submitted: !!(av && av.submittedAt), issues, ok: !issues.length };
}

function assign(ctx, date, st, e) {
  const id = assignKey(date, st.id, e.id);
  const doc = { id, date, shiftId: st.id, empId: e.id };
  const job = st.jobs && st.jobs.length ? (e.jobs || []).find(j => st.jobs.includes(j)) : null;
  if (job) doc.job = job;
  ctx.store.put('assign', doc);
  S.recent.set(id, Date.now());
  return doc;
}
function unassign(ctx, a) {
  ctx.store.remove('assign', a.id);
  for (const sw of ctx.store.list('swaps')) if (sw.assignId === a.id && liveSwap(sw)) ctx.store.update('swaps', sw.id, { status: 'cancelled' });
}
const plainAssign = a => { const d = { id: a.id, date: a.date, shiftId: a.shiftId, empId: a.empId }; if (a.job) d.job = a.job; return d; };
// a sheet closes itself on a route change (the phone's back button), so navigate first and open it once the new screen is up
function navThen(ctx, path, fn) {
  if (location.hash === '#/' + path) { fn(); return; }
  window.addEventListener('hashchange', () => setTimeout(fn, 0), { once: true });
  ctx.nav(path);
}
const appLink = path => location.origin + location.pathname + '#/' + path;

// ---------- auto scheduler ----------
// Deterministic greedy (most constrained slot first, cheapest person by load²) + a repair pass
// for slots nobody could take + up to 3 balancing passes. Hard rules: 'no' marks, one shift a
// day, maxShifts, 8h rest, required jobs. Soft: 'prefer', balanced load, same shift all week.
function plan(ctx, ws, rebuild) {
  const D = buildData(ctx, ws);
  const today = ui.todayISO();
  const fillFrom = ws > today ? ws : today;
  const fillDays = D.days.filter(d => d >= fillFrom);
  // people who left the team give their upcoming seats back, in both modes
  const removes = D.week.filter(a => upcoming(a.date, D.tById[a.shiftId]) && (rebuild || !D.activeIds.has(a.empId)));
  const gone = new Set(removes.map(a => a.id));
  const cands = D.emps.filter(e => maxOf(e) > 0)
    .sort((a, b) => a.name.localeCompare(b.name, 'he') || (a.id < b.id ? -1 : 1));
  const ent = {}; // empId -> [{date, shiftId, s, e, h, isNew, inWeek}]
  const cnt = {};
  const mk = (date, shiftId, isNew) => { const st = D.tById[shiftId]; const [s, e] = interval(date, st); return { date, shiftId, s, e, h: durH(st), isNew, inWeek: date >= ws && date <= D.days[6] }; };
  const L = id => ent[id] || (ent[id] = []);
  const ck = (d, s) => d + '|' + s;
  for (const a of D.range) {
    if (gone.has(a.id)) continue;
    L(a.empId).push(mk(a.date, a.shiftId, false));
    if (a.date >= ws && a.date <= D.days[6]) cnt[ck(a.date, a.shiftId)] = (cnt[ck(a.date, a.shiftId)] || 0) + 1;
  }
  const wk = id => L(id).filter(x => x.inWeek);
  const hrs = id => wk(id).reduce((s, x) => s + x.h, 0);
  const mark = (id, date, sid) => (((D.avail[id] || {}).marks) || {})[ck(date, sid)] || null;
  const REST = REST_H * 3600e3;
  function why(e, date, st) {
    const list = L(e.id);
    if (list.some(x => x.date === date)) return 'day';
    if (mark(e.id, date, st.id) === 'no') return 'no';
    if (st.jobs && st.jobs.length && !(e.jobs || []).some(j => st.jobs.includes(j))) return 'job';
    if (wk(e.id).length >= maxOf(e)) return 'max';
    const [s0, e0] = interval(date, st);
    for (const x of list) { const gap = s0 >= x.e ? s0 - x.e : x.s >= e0 ? x.s - e0 : -1; if (gap < REST) return 'rest'; }
    return null;
  }
  function cost(e, date, st) {
    const H = hrs(e.id), c = maxOf(e) * 8, d = durH(st);
    let v = ((H + d) / c) ** 2 - (H / c) ** 2;
    if (mark(e.id, date, st.id) === 'prefer') v -= PREF_W;
    v -= CONT_W * wk(e.id).filter(x => x.shiftId === st.id).length;
    return v;
  }
  const add = (e, date, st) => { const x = mk(date, st.id, true); L(e.id).push(x); cnt[ck(date, st.id)] = (cnt[ck(date, st.id)] || 0) + 1; return x; };
  const del = (e, x) => { const l = L(e.id); const i = l.indexOf(x); if (i >= 0) { l.splice(i, 1); cnt[ck(x.date, x.shiftId)]--; } };
  const putBack = (e, x) => { L(e.id).push(x); cnt[ck(x.date, x.shiftId)] = (cnt[ck(x.date, x.shiftId)] || 0) + 1; };

  const open = [];
  for (const date of fillDays) for (const st of D.types) {
    if (!upcoming(date, st)) continue;
    const miss = needOf(st, date) - (cnt[ck(date, st.id)] || 0);
    for (let k = 0; k < miss; k++) open.push({ date, st });
  }
  const totalOpen = open.length;
  const missing = [];
  // 1) greedy, round by round: the emptiest shift gets the next person (so when there are not
  //    enough people every shift still gets someone and the gaps are spread over the week);
  //    a slot whose candidates are about to run out jumps the queue; then fewest candidates first
  while (open.length) {
    let bi = 0, bl = null, bk = null;
    const seats = {};
    for (const o of open) seats[ck(o.date, o.st.id)] = (seats[ck(o.date, o.st.id)] || 0) + 1;
    for (let i = 0; i < open.length; i++) {
      const o = open[i], c = ck(o.date, o.st.id);
      const l = cands.filter(e => !why(e, o.date, o.st));
      const key = [l.length <= seats[c] ? 0 : 1, (cnt[c] || 0) / (needOf(o.st, o.date) || 1), l.length];
      const better = !bk || key[0] < bk[0] || (key[0] === bk[0] && (key[1] < bk[1] - 1e-9 || (Math.abs(key[1] - bk[1]) < 1e-9 && key[2] < bk[2])));
      if (better) { bi = i; bl = l; bk = key; }
    }
    const o = open.splice(bi, 1)[0];
    if (!bl.length) { missing.push(o); continue; }
    let best = bl[0], bc = cost(best, o.date, o.st);
    for (const e of bl.slice(1)) { const c = cost(e, o.date, o.st); if (c < bc - 1e-9) { best = e; bc = c; } }
    add(best, o.date, o.st);
  }
  // 2) repair: move someone from a new slot into the empty one, if another person can cover theirs
  for (let mi = missing.length - 1; mi >= 0; mi--) {
    const m = missing[mi];
    let done = false;
    outer: for (const x of cands) {
      for (const a of L(x.id).filter(v => v.isNew)) {
        del(x, a);
        if (!why(x, m.date, m.st)) {
          const nx = add(x, m.date, m.st);
          const ast = D.tById[a.shiftId];
          const ys = cands.filter(y => y.id !== x.id && !why(y, a.date, ast));
          if (ys.length) {
            ys.sort((p, q) => cost(p, a.date, ast) - cost(q, a.date, ast));
            add(ys[0], a.date, ast);
            done = true; break outer;
          }
          del(x, nx);
        }
        putBack(x, a);
      }
    }
    if (done) missing.splice(mi, 1);
  }
  // 3) balance: hand a new slot to someone cheaper (fairer / preferred), while it strictly improves
  for (let round = 0; round < 3; round++) {
    let improved = false;
    for (const x of cands) {
      for (const a of L(x.id).filter(v => v.isNew)) {
        const st = D.tById[a.shiftId];
        del(x, a);
        let by = null, bc = cost(x, a.date, st) - 1e-6;
        for (const y of cands) {
          if (y.id === x.id || why(y, a.date, st)) continue;
          const c = cost(y, a.date, st);
          if (c < bc) { by = y; bc = c; }
        }
        if (by) { add(by, a.date, st); improved = true; } else putBack(x, a);
      }
    }
    if (!improved) break;
  }

  // 4) wishes: someone who asked for a slot gets it, by trading one of their new non-preferred
  //    slots with whoever holds it (or taking an empty seat there and leaving theirs to another)
  function tryPref(x, d, pst) {
    const [s0, e0] = interval(d, pst);
    const clash = L(x.id).filter(e => e.date === d || (s0 >= e.e ? s0 - e.e : e.s >= e0 ? e.s - e0 : -1) < REST);
    if (clash.some(e => !e.isNew || mark(x.id, e.date, e.shiftId) === 'prefer')) return false;
    const options = clash.length ? [clash] : L(x.id).filter(e => e.isNew && mark(x.id, e.date, e.shiftId) !== 'prefer').map(e => [e]);
    for (const dr of options) {
      dr.forEach(e => del(x, e));
      if (why(x, d, pst)) { dr.forEach(e => putBack(x, e)); continue; }
      const hole = missing.findIndex(m => m.date === d && m.st.id === pst.id);
      let y = null, ye = null;
      if (hole < 0) {
        y = cands.find(c => c.id !== x.id && mark(c.id, d, pst.id) !== 'prefer' && L(c.id).some(e => e.isNew && e.date === d && e.shiftId === pst.id));
        if (!y) { dr.forEach(e => putBack(x, e)); continue; }
        ye = L(y.id).find(e => e.isNew && e.date === d && e.shiftId === pst.id);
        del(y, ye);
      }
      const nx = add(x, d, pst);
      const added = [], holes = [];
      for (const e of dr) {
        const st = D.tById[e.shiftId];
        const zs = cands.filter(z => z.id !== x.id && !why(z, e.date, st)).sort((p, q) => (y && p.id === y.id ? -1 : 0) - (y && q.id === y.id ? -1 : 0) || cost(p, e.date, st) - cost(q, e.date, st));
        if (zs.length) added.push([zs[0], add(zs[0], e.date, st)]); else holes.push({ date: e.date, st });
      }
      if (holes.length <= (hole >= 0 ? 1 : 0)) {
        if (hole >= 0) missing.splice(hole, 1);
        missing.push(...holes);
        return true;
      }
      added.forEach(([z, en]) => del(z, en));
      del(x, nx);
      if (y) putBack(y, ye);
      dr.forEach(e => putBack(x, e));
    }
    return false;
  }
  for (const x of cands) {
    for (const [k, v] of Object.entries(((D.avail[x.id] || {}).marks) || {})) {
      if (v !== 'prefer') continue;
      const [d, sid] = k.split('|');
      const pst = D.tById[sid];
      if (!pst || d < fillFrom || d > D.days[6] || !upcoming(d, pst)) continue;
      if (L(x.id).some(e => e.date === d && e.shiftId === sid)) continue;
      if (!needOf(pst, d)) continue;
      tryPref(x, d, pst);
    }
  }

  // results
  const order = Object.fromEntries(D.types.map((t, i) => [t.id, i]));
  let adds = [];
  for (const e of cands) for (const x of L(e.id)) if (x.isNew) {
    const st = D.tById[x.shiftId];
    const job = st.jobs && st.jobs.length ? (e.jobs || []).find(j => st.jobs.includes(j)) : null;
    adds.push({ id: assignKey(x.date, x.shiftId, e.id), date: x.date, shiftId: x.shiftId, empId: e.id, job, pref: mark(e.id, x.date, x.shiftId) === 'prefer' });
  }
  const addIds = new Set(adds.map(a => a.id));
  const netRemoves = removes.filter(r => !addIds.has(r.id));
  const remIds = new Set(removes.map(r => r.id));
  const kept = adds.filter(a => remIds.has(a.id)).length;
  adds = adds.filter(a => !remIds.has(a.id))
    .sort((a, b) => a.date.localeCompare(b.date) || order[a.shiftId] - order[b.shiftId]);
  // why nobody could take it, with counts (the two biggest blockers), e.g. "5 כבר עובדים באותו יום · 3 במקסימום"
  const REASON = {
    day: n => `${n === 1 ? 'אחד' : n} כבר ${n === 1 ? 'עובד' : 'עובדים'} באותו יום`, no: n => `${n === 1 ? 'אחד' : n} ${n === 1 ? 'ביקש' : 'ביקשו'} לא`,
    job: n => `${n === 1 ? 'אחד' : n} בלי התפקיד`, max: n => `${n === 1 ? 'אחד' : n} במקסימום משמרות`, rest: n => `${n === 1 ? 'אחד' : n} בלי 8 שע׳ מנוחה`,
  };
  const mg = {};
  for (const m of missing) {
    const k = ck(m.date, m.st.id);
    if (!mg[k]) {
      const c = {};
      for (const e of cands) { const r = why(e, m.date, m.st); if (r) c[r] = (c[r] || 0) + 1; }
      const top = Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 2);
      mg[k] = { date: m.date, st: m.st, n: 0, reason: !cands.length ? 'אין עובדים בצוות' : top.length ? top.map(([r, n]) => REASON[r](n)).join(' · ') : 'אין מספיק אנשים' };
    }
    mg[k].n++;
  }
  let prefT = 0, prefH = 0;
  for (const e of cands) {
    for (const [k, v] of Object.entries(((D.avail[e.id] || {}).marks) || {})) {
      if (v !== 'prefer') continue;
      const [d, sid] = k.split('|');
      if (d < fillFrom || d > D.days[6] || !D.tById[sid]) continue;
      prefT++;
      if (L(e.id).some(x => x.date === d && x.shiftId === sid)) prefH++;
    }
  }
  const load = cands.map(e => ({ e, h: hrs(e.id), n: wk(e.id).length, max: maxOf(e), added: adds.filter(a => a.empId === e.id).length }))
    .sort((a, b) => b.h - a.h || a.e.name.localeCompare(b.e.name, 'he'));
  const missingSlots = missing.length;
  return { D, adds, removes: netRemoves, kept, missing: Object.values(mg).sort((a, b) => a.date.localeCompare(b.date) || order[a.st.id] - order[b.st.id]), missingSlots, totalOpen, prefT, prefH, load, fillFrom, cands };
}

function applyPlan(ctx, P) {
  for (const r of P.removes) unassign(ctx, r);
  const ids = [];
  P.adds.forEach((a, i) => {
    const doc = { id: a.id, date: a.date, shiftId: a.shiftId, empId: a.empId };
    if (a.job) doc.job = a.job;
    ctx.store.put('assign', doc);
    S.recent.set(a.id, Date.now() + Math.min(i, 40) * 35);
    ids.push(a.id);
  });
  const removed = P.removes.map(plainAssign);
  ui.haptic(20);
  toast(P.adds.length ? `${P.adds.length === 1 ? 'נוסף שיבוץ אחד' : `נוספו ${P.adds.length} שיבוצים`} ✨` : 'הסידור עודכן', {
    kind: 'ok', ms: 7000, action: 'ביטול',
    onAction: () => { ids.forEach(id => ctx.store.remove('assign', id)); removed.forEach(r => ctx.store.put('assign', r)); toast('בוטל, הכול חזר כמו שהיה'); },
  });
}

function openAuto(ctx, ws) {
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

// ---------- WhatsApp text ----------
function waText(ctx, ws, note) {
  const D = buildData(ctx, ws);
  const bakery = (ctx.CONFIG && ctx.CONFIG.BAKERY) || 'מאפיית הגבול';
  const L = [`🥖 *${bakery} · סידור עבודה*`, `🗓️ ${weekLabel(ws) ? weekLabel(ws) + ' · ' : ''}${dm(ws)}-${dm(D.days[6])}`, ''];
  if (note) L.push(`📝 ${note}`, '');
  // hours once at the top, so every day line is just "shift: names" (reads cleanly right to left)
  // (a plain hyphen keeps "06:00-14:00" in order inside Hebrew text, an en dash would flip it)
  L.push('⏰ *השעות*', ...D.types.map(st => `${shiftEmoji(st)} ${st.name} ${st.start}-${st.end}`), '');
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

function openPublish(ctx, ws) {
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
  const save = () => {
    ctx.store.put('weeks', { ...wk, id: ws, published: true, publishedAt: new Date().toISOString(), publishedBy: (ctx.me() || {}).name || '', note: note.value.trim() });
  };
  modal({
    title: wk.published ? '📣 שליחת עדכון לצוות' : '📣 פרסום הסידור',
    body: h('div', { class: 'm-schedule sch-pub' },
      miss ? h('div', { class: 'card warn sch-pub-warn' }, `⚠️ ${miss === 1 ? 'עוד מקום אחד חסר' : `עוד ${miss} מקומות חסרים`} בסידור. אפשר לפרסם עכשיו ולהשלים אחר כך.`) : h('div', { class: 'card good sch-pub-warn' }, '✓ כל המשמרות מאוישות. כל הכבוד!'),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'הודעה לצוות'), note),
      h('div', { class: 'sch-wa-k' }, 'כך זה ייראה בקבוצה:'), pre),
    actions: [
      { label: wk.published ? 'עדכון בלבד' : 'פרסום', kind: 'primary', onClick: () => { save(); ui.haptic(20); toast(wk.published ? 'עודכן ✓' : 'הסידור פורסם 🎉 כל הצוות רואה אותו', { kind: 'ok' }); } },
      { label: 'שליחה לקבוצה בווצאפ', kind: 'wa', onClick: () => { save(); ui.openWhatsApp('', pre.textContent); toast('הסידור פורסם ונשלח 🎉', { kind: 'ok' }); } },
    ],
  });
}

// ---------- picker (manager) ----------
function openPicker(ctx, date, st) {
  const body = h('div', { class: 'm-schedule sch-picker' });
  const ws = ui.weekStart(date);
  const meId = (ctx.me() || {}).id;
  const paint = () => {
    const D = buildData(ctx, ws);
    const cur = D.tById[st.id] || st;
    const cellList = [...(D.cell[date + '|' + st.id] || []), ...(D.ghost[date + '|' + st.id] || [])];
    const seen = new Set();
    const list = [];
    for (const e of D.emps) { list.push(evalCand(D, e, date, cur)); seen.add(e.id); }
    for (const a of cellList) if (!seen.has(a.empId)) list.push({ ...evalCand(D, D.eById[a.empId] || { id: a.empId, name: '?' }, date, cur), gone: true });
    const score = c => (c.mark === 'prefer' ? 30 : 0) - (c.mark === 'no' ? 100 : 0) - c.issues.filter(i => i.k !== 'no').length * 40 - c.hours;
    list.sort((a, b) => score(b) - score(a) || a.e.name.localeCompare(b.e.name, 'he'));
    const inShift = list.filter(c => c.assigned), free = list.filter(c => !c.assigned && c.ok), rest = list.filter(c => !c.assigned && !c.ok);
    const n = needOf(cur, date), have = inShift.filter(c => !c.gone).length;
    const toggle = async c => {
      if (c.assigned) {
        const a = cellList.find(x => x.empId === c.e.id);
        if (a) { unassign(ctx, a); ui.haptic(); }
        return;
      }
      if (c.mark === 'no' && !(await confirmDialog(`${firstName(c.e.name)} ביקש/ה לא לעבוד ב${cur.name} ביום ${ui.DAYS[ui.dayOfWeek(date)]}. לשבץ בכל זאת?`, { ok: 'לשבץ בכל זאת' }))) return;
      assign(ctx, date, cur, c.e);
      ui.haptic(12);
      const other = c.issues.filter(i => i.k !== 'no');
      if (other.length) toast(`שובץ/ה. שימו לב: ${other[0].t}`, { kind: 'warn' });
    };
    const fill = () => {
      let k = n - have;
      for (const c of free) { if (k-- <= 0) break; assign(ctx, date, cur, c.e); }
      ui.haptic(18);
    };
    const row = c => {
      const e = c.e;
      const markEl = c.mark === 'prefer' ? pill('🟢 מעדיף', 'ok') : c.mark === 'no' ? pill('🔴 לא יכול', 'bad') : c.submitted ? pill('⚪ גמיש', '') : h('span', { class: 'sch-nosub' }, 'לא הגיש/ה אילוצים');
      const issues = c.issues.filter(i => i.k !== 'no');
      return h('button', { class: 'sch-cand' + (c.assigned ? ' on' : '') + (c.ok || c.assigned ? '' : ' blocked'), onClick: () => toggle(c) },
        avatar(e.name, e.color),
        h('div', { class: 'li-main' },
          h('div', { class: 'li-title' }, e.name, e.id === meId ? h('small', { class: 'sch-you' }, ' (את/ה)') : null, c.gone ? h('small', { class: 'sch-gone-tag' }, ' · כבר לא בצוות') : (e.jobs || []).length ? h('small', { class: 'sch-jobs' }, ' · ' + e.jobs.join(', ')) : null),
          h('div', { class: 'sch-cand-sub' }, markEl, h('span', { class: 'muted' }, `${fmtH(c.hours)} שע׳ השבוע · `, h('span', { class: 'num' }, `${c.shifts}/${c.max}`), ' משמרות')),
          issues.map(i => h('div', { class: 'sch-issue' }, '⚠️ ', i.t))),
        h('span', { class: 'sch-tg', 'aria-hidden': 'true' }, c.assigned ? '✓' : '+'));
    };
    const myA = cellList.find(a => a.empId === meId);
    mount(body,
      withC(h('div', { class: 'sch-pk-head' },
        h('div', { class: 'sch-pk-hrs' }, hrsEl(cur), h('span', { class: 'muted' }, ` · ${fmtH(durH(cur))} שע׳`)),
        h('div', { class: 'sch-pk-need' }, h('div', { class: 'sch-segbar' }, Array.from({ length: Math.max(n, have) }, (_, i) => h('i', { class: i < have ? (i < n ? 'f' : 'x') : '' }))),
          h('b', { class: 'num' }, `${have}/${n}`)),
        have < n && free.length && interval(date, cur)[1] > Date.now() ? h('button', { class: 'btn gold sm', onClick: fill }, `✨ מילוי ${Math.min(n - have, free.length)}`) : null), cur.color),
      inShift.length ? [h('div', { class: 'sch-pk-sec' }, 'במשמרת'), inShift.map(row)] : null,
      free.length ? [h('div', { class: 'sch-pk-sec' }, 'פנויים ומתאימים'), free.map(row)] : null,
      rest.length ? [h('div', { class: 'sch-pk-sec' }, 'עם הסתייגות'), rest.map(row)] : null,
      !list.length ? empty('👥', 'עוד אין עובדים בצוות.') : null,
      h('div', { class: 'row wrap sch-pk-foot' },
        h('button', { class: 'btn ghost sm', onClick: () => ctx.editEmployee(null) }, '+ עובד/ת חדש/ה'),
        myA && upcoming(date, cur) ? h('button', { class: 'btn ghost sm', onClick: () => { m.close(); openShiftSheet(ctx, date, cur); } }, '🔁 בקשת החלפה למשמרת שלי') : null));
  };
  const off = ctx.store.on(['assign', 'employees', 'avail', 'shiftTypes'], paint);
  paint();
  const m = modal({ title: `${shiftEmoji(st)} ${st.name} · יום ${ui.DAYS[ui.dayOfWeek(date)]} ${dm(date)}`, body, onClose: off, actions: [{ label: 'סיום', kind: 'primary' }] });
}

// ---------- shift details + swap request (everyone) ----------
function openShiftSheet(ctx, date, st) {
  const body = h('div', { class: 'm-schedule sch-sheet' });
  const me = ctx.me() || {};
  let noteVal = '';
  const paint = () => {
    const D = buildData(ctx, ui.weekStart(date));
    const list = D.cell[date + '|' + st.id] || [];
    const mineA = list.find(a => a.empId === me.id);
    const sw = mineA && D.swaps[mineA.id];
    const [s, e] = interval(date, st);
    const now = Date.now();
    const parts = [
      h('div', { class: 'sch-pk-hrs' }, hrsEl(st), h('span', { class: 'muted' }, ` · ${fmtH(durH(st))} שע׳`),
        now >= s && now < e ? h('span', { class: 'sch-live' }, 'עכשיו') : null),
      h('div', { class: 'list' }, list.length ? list.map(a => {
        const emp = D.eById[a.empId] || { name: '?' };
        return h('div', { class: 'li' }, avatar(emp.name, emp.color),
          h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, emp.name, emp.id === me.id ? ' (את/ה)' : ''), a.job ? h('div', { class: 'li-sub' }, a.job) : null),
          D.swaps[a.id] ? pill('🔁 מחפש/ת החלפה', 'warn') : null,
          emp.phone && emp.id !== me.id ? h('button', { class: 'btn wa sm', onClick: () => ui.openWhatsApp(emp.phone, `היי ${firstName(emp.name)} 👋`) }, 'ווצאפ') : null);
      }) : h('p', { class: 'muted' }, 'עוד אף אחד לא משובץ למשמרת הזו.')),
    ];
    if (mineA && upcoming(date, st)) {
      if (sw && sw.status === 'open') {
        parts.push(h('div', { class: 'card warn sch-swap-box' }, h('b', '🔁 ביקשת החלפה'), h('p', { class: 'muted' }, 'הבקשה מחכה למי שייקח. נעדכן כשמישהו מתנדב/ת.'),
          h('div', { class: 'row wrap' },
            h('button', { class: 'btn wa sm', onClick: () => ui.openWhatsApp('', swapAsk(ctx, D, sw)) }, 'לבקש בקבוצה'),
            h('button', { class: 'btn ghost sm', onClick: () => { ctx.store.update('swaps', sw.id, { status: 'cancelled' }); toast('הבקשה בוטלה'); } }, 'ביטול הבקשה'))));
      } else if (sw && sw.status === 'taken') {
        parts.push(h('div', { class: 'card good sch-swap-box' }, h('b', `🙌 ${ctx.empName(sw.toEmp)} לוקח/ת את המשמרת`), h('p', { class: 'muted' }, 'מחכה לאישור מנהל. עד האישור, המשמרת עדיין שלך.')));
      } else {
        const ta = h('textarea', { rows: 2, placeholder: 'סיבה / הערה (לא חובה)', onInput: ev => { noteVal = ev.target.value; } });
        ta.value = noteVal;
        parts.push(h('div', { class: 'card sch-swap-box' }, h('b', 'לא מסתדר לך?'), h('p', { class: 'muted' }, 'מבקשים החלפה, וכל הצוות רואה אותה באפליקציה.'), ta,
          h('button', { class: 'btn primary block', onClick: () => requestSwap(ctx, mineA, noteVal.trim()) }, '🔁 בקשת החלפה')));
      }
    }
    mount(body, parts);
  };
  const off = ctx.store.on(['assign', 'swaps', 'employees'], paint);
  paint();
  modal({ title: `${shiftEmoji(st)} ${st.name} · יום ${ui.DAYS[ui.dayOfWeek(date)]} ${dm(date)}`, body, onClose: off });
}

// ---------- swaps ----------
function swapAsk(ctx, D, sw) {
  const st = D.tById[sw.shiftId] || {};
  return `🔁 מי יכול/ה להחליף אותי?\n${shiftEmoji(st)} ${st.name} · יום ${ui.DAYS[ui.dayOfWeek(sw.date)]} ${dm(sw.date)} · ${st.start}-${st.end}${sw.note ? `\n📝 ${sw.note}` : ''}\nלוקחים באפליקציה 🙏 ${appLink('schedule/swaps')}`;
}
function requestSwap(ctx, a, note) {
  const exists = ctx.store.list('swaps').find(s => s.assignId === a.id && liveSwap(s));
  if (exists) { toast('כבר יש בקשה פתוחה למשמרת הזו'); return; }
  const sw = ctx.store.put('swaps', { assignId: a.id, date: a.date, shiftId: a.shiftId, fromEmp: a.empId, toEmp: null, status: 'open', note: note || '', createdAt: new Date().toISOString() });
  const D = buildData(ctx, ui.weekStart(a.date));
  ui.haptic(15);
  toast('הבקשה פורסמה לצוות 🔁', { kind: 'ok', ms: 6000, action: 'לשלוח בקבוצה', onAction: () => ui.openWhatsApp('', swapAsk(ctx, D, sw)) });
}
const inThatShift = (ctx, sw, empId) => !!empId && !!ctx.store.get('assign', assignKey(sw.date, sw.shiftId, empId));
async function takeSwap(ctx, sw) {
  const me = ctx.me();
  if (!me) return;
  const D = buildData(ctx, ui.weekStart(sw.date));
  const st = D.tById[sw.shiftId];
  const fresh = ctx.store.get('swaps', sw.id);
  if (!fresh || fresh.status !== 'open') { toast(fresh && fresh.status === 'taken' ? 'מישהו כבר לקח את המשמרת הזו 🙌' : 'הבקשה הזו כבר נסגרה'); return; }
  if (!st || !ctx.store.get('assign', sw.assignId)) { ctx.store.update('swaps', sw.id, { status: 'cancelled' }); toast('המשמרת הזו כבר לא קיימת', { kind: 'warn' }); return; }
  if (inThatShift(ctx, sw, me.id)) { toast('את/ה כבר במשמרת הזו 🙂', { kind: 'warn' }); return; }
  const c = evalCand(D, me, sw.date, st);
  // the taker reads it about themselves ("you marked", not "he/she asked")
  const hard = c.issues.filter(i => i.k !== 'max').map(i => (i.k === 'no' ? 'סימנת "לא יכול" במשמרת הזו' : i.k === 'day' ? i.t.replace(/^כבר ב/, 'את/ה כבר ב') : i.t));
  if (hard.length && !(await confirmDialog(`שימו לב: ${hard.join(' · ')}. לקחת בכל זאת?`, { ok: 'לקחת בכל זאת' }))) return;
  const now = ctx.store.get('swaps', sw.id);
  if (!now || now.status !== 'open') { toast('מישהו הקדים אותך 🙌'); return; }
  ctx.store.update('swaps', sw.id, { status: 'taken', toEmp: me.id, takenAt: new Date().toISOString() });
  ui.haptic(15);
  if (ctx.isManager()) { approveSwap(ctx, { ...now, toEmp: me.id, status: 'taken' }, { checked: true }); return; }
  const from = ctx.store.get('employees', sw.fromEmp) || {};
  toast('איזה מלאך 😇 מחכה לאישור מנהל', {
    kind: 'ok', ms: 6000, action: `לעדכן את ${firstName(from.name)}`,
    onAction: () => ui.openWhatsApp(from.phone, `היי ${firstName(from.name)}, לקחתי לך את ה${st.name} ביום ${ui.DAYS[ui.dayOfWeek(sw.date)]} ${dm(sw.date)} 🙌`),
  });
}
async function approveSwap(ctx, sw, { checked = false } = {}) {
  const a = ctx.store.get('assign', sw.assignId);
  if (!a || !sw.toEmp) { ctx.store.update('swaps', sw.id, { status: 'cancelled' }); toast('המשמרת כבר לא קיימת, הבקשה נסגרה', { kind: 'warn' }); return; }
  const toE = ctx.store.get('employees', sw.toEmp);
  if (!toE || toE.active === false) { rejectSwap(ctx, sw); return; }
  if (inThatShift(ctx, sw, sw.toEmp)) { ctx.store.update('swaps', sw.id, { status: 'open', toEmp: null }); toast(`${firstName(toE.name)} כבר במשמרת הזו, הבקשה חזרה להיות פתוחה`, { kind: 'warn' }); return; }
  if (!checked) {
    const D = buildData(ctx, ui.weekStart(a.date));
    const st0 = D.tById[a.shiftId];
    const issues = st0 ? evalCand(D, toE, a.date, st0).issues : [];
    if (issues.length && !(await confirmDialog(`שימו לב, ל${firstName(toE.name)}: ${issues.map(i => i.t).join(' · ')}. לאשר בכל זאת?`, { ok: 'לאשר בכל זאת' }))) return;
  }
  ctx.store.remove('assign', a.id);
  const nid = assignKey(a.date, a.shiftId, sw.toEmp);
  const doc = { id: nid, date: a.date, shiftId: a.shiftId, empId: sw.toEmp };
  if (a.job) doc.job = a.job;
  ctx.store.put('assign', doc);
  S.recent.set(nid, Date.now());
  ctx.store.update('swaps', sw.id, { status: 'approved', approvedBy: (ctx.me() || {}).name || '', approvedAt: new Date().toISOString(), newAssignId: nid });
  const st = ctx.store.get('shiftTypes', a.shiftId) || {};
  const to = ctx.store.get('employees', sw.toEmp) || {};
  ui.haptic(20);
  toast('ההחלפה אושרה ✓', {
    kind: 'ok', ms: 6000, action: `לעדכן את ${firstName(to.name)}`,
    onAction: () => ui.openWhatsApp(to.phone, `✓ ההחלפה אושרה: את/ה ב${st.name} ביום ${ui.DAYS[ui.dayOfWeek(a.date)]} ${dm(a.date)} (${st.start}-${st.end}). תודה! 🥖`),
  });
}
function rejectSwap(ctx, sw) { ctx.store.update('swaps', sw.id, { status: 'open', toEmp: null }); toast('הבקשה חזרה להיות פתוחה'); }

function swapCard(ctx, sw, actions, { compact = false } = {}) {
  const st = ctx.store.get('shiftTypes', sw.shiftId) || { name: '?', start: '', end: '' };
  const from = ctx.store.get('employees', sw.fromEmp) || { name: '?' };
  const to = sw.toEmp ? ctx.store.get('employees', sw.toEmp) || { name: '?' } : null;
  return withC(h('div', { class: 'sch-swap' + (compact ? ' compact' : '') },
    h('div', { class: 'sch-emoji' }, shiftEmoji(st)),
    h('div', { class: 'li-main' },
      h('div', { class: 'li-title' }, `${st.name} · יום ${ui.DAYS[ui.dayOfWeek(sw.date)]} `, h('span', { class: 'num' }, dm(sw.date))),
      h('div', { class: 'li-sub' }, hrsEl(st), h('span', { class: 'sch-swap-who' }, firstName(from.name), to ? [' ← ', h('b', firstName(to.name))] : ' מחפש/ת מחליף/ה')),
      sw.note ? h('div', { class: 'sch-swap-note' }, '📝 ', sw.note) : null),
    h('div', { class: 'sch-swap-acts' }, actions)), st.color);
}

// ---------- shift types ----------
function createDefaults(ctx) {
  for (const t of DEFAULT_TYPES) if (!ctx.store.get('shiftTypes', t.id)) ctx.store.put('shiftTypes', t);
  toast('בוקר, ערב ולילה מוכנים 🥖 אפשר לשבץ', { kind: 'ok' });
}
function editType(ctx, st) {
  const isNew = !st;
  st = st || { name: '', start: '06:00', end: '14:00', color: PALETTE[getTypes(ctx).length % PALETTE.length], need: [2, 2, 2, 2, 2, 2, 2], jobs: [], order: getTypes(ctx).length + 1 };
  const f = ui.form([
    { key: 'name', label: 'שם המשמרת', value: st.name, required: true, autofocus: isNew, placeholder: 'למשל: בוקר, לילה, בצקים' },
    { key: 'start', label: 'התחלה', type: 'time', value: st.start, half: true, dir: 'ltr' },
    { key: 'end', label: 'סיום', type: 'time', value: st.end, half: true, dir: 'ltr', hint: 'סיום לפני ההתחלה = נגמר אחרי חצות' },
  ]);
  f.inputs.name.input.maxLength = 24;
  let color = st.color || PALETTE[0];
  const sw = h('div', { class: 'sch-swatches' });
  const paintSw = () => mount(sw, PALETTE.map(c => withC(h('button', { type: 'button', class: 'sch-sw' + (c === color ? ' on' : ''), 'aria-label': c, onClick: () => { color = c; paintSw(); } }), c)));
  paintSw();
  const needIns = ui.DAYS_SHORT.map((d, i) => h('input', { type: 'text', inputmode: 'numeric', class: 'sch-need-in', value: String((st.need || [])[i] ?? 0), 'aria-label': `כמה צריך ביום ${ui.DAYS[i]}` }));
  const jobs = new Set(st.jobs || []);
  const jobEl = h('div', { class: 'chips-pick' }, JOBS.map(j => h('button', { type: 'button', class: 'chip' + (jobs.has(j) ? ' on' : ''), onClick: ev => { jobs.has(j) ? jobs.delete(j) : jobs.add(j); ev.currentTarget.classList.toggle('on'); } }, j)));
  const body = h('div', { class: 'm-schedule sch-type-form' }, f.el,
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'צבע'), sw),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'כמה אנשים צריך בכל יום'),
      h('div', { class: 'sch-need-grid' }, ui.DAYS_SHORT.map((d, i) => h('label', { class: 'sch-need-cell' }, h('span', d), needIns[i])))),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'תפקיד נדרש (לא חובה)'), jobEl, h('small', { class: 'hint' }, 'אם מסמנים, השיבוץ האוטומטי יבחר רק מי שיש לו/ה אחד מהתפקידים')));
  const actions = [{ label: 'ביטול', kind: 'ghost' }, {
    label: 'שמירה', kind: 'primary', onClick: () => {
      if (!f.validate()) return false;
      const v = f.values();
      if (!/^\d{1,2}:\d{2}$/.test(v.start) || !/^\d{1,2}:\d{2}$/.test(v.end)) { toast('שעה לא תקינה', { kind: 'warn' }); return false; }
      if (toMin(v.start) === toMin(v.end)) { toast('ההתחלה והסיום באותה שעה. משמרת של 24 שעות? 🙂', { kind: 'warn' }); return false; }
      const need = needIns.map(i => Math.max(0, Math.min(30, parseInt(i.value, 10) || 0)));
      const doc = { ...st, name: v.name, start: v.start.padStart(5, '0'), end: v.end.padStart(5, '0'), color, need, jobs: [...jobs] };
      ctx.store.put('shiftTypes', doc);
      toast(isNew ? 'משמרת חדשה נוספה ✓' : 'נשמר ✓', { kind: 'ok' });
    },
  }];
  if (!isNew) actions.unshift({ label: 'מחיקה', kind: 'danger ghost', onClick: async () => { await deleteType(ctx, st); } });
  modal({ title: isNew ? 'משמרת חדשה' : `עריכת ${st.name}`, body, actions });
}
async function deleteType(ctx, st) {
  const today = ui.todayISO();
  const fut = ctx.store.list('assign').filter(a => a.shiftId === st.id && a.date >= today);
  const ok = await confirmDialog(`למחוק את משמרת "${st.name}"?${fut.length ? ` ${fut.length} שיבוצים עתידיים יימחקו איתה.` : ''} ההיסטוריה נשמרת בשעות.`, { danger: true, ok: 'מחיקה' });
  if (!ok) return;
  fut.forEach(a => unassign(ctx, a));
  ctx.store.remove('shiftTypes', st.id);
  toast('נמחק');
}
function moveType(ctx, types, i, dir) {
  const j = i + dir;
  if (j < 0 || j >= types.length) return;
  const arr = types.slice();
  [arr[i], arr[j]] = [arr[j], arr[i]];
  arr.forEach((t, k) => { if (t.order !== k + 1) ctx.store.update('shiftTypes', t.id, { order: k + 1 }); });
  ui.haptic(8);
}

// ---------- views ----------
function tabBar(ctx, tab) {
  const me = ctx.me() || {};
  const mgr = ctx.isManager();
  const today = ui.todayISO();
  const swaps = ctx.store.list('swaps').filter(s => swapAhead(ctx, s));
  const swapN = mgr ? swaps.filter(liveSwap).length : swaps.filter(s => s.status === 'open' && s.fromEmp !== me.id && !inThatShift(ctx, s, me.id)).length;
  const nextWs = ui.addDays(ui.weekStart(), 7);
  const mySub = (ctx.store.get('avail', `${nextWs}_${me.id}`) || {}).submittedAt;
  const items = [
    { id: 'week', label: 'סידור' },
    { id: 'avail', label: 'אילוצים', badge: !mySub && getTypes(ctx).length ? '!' : null },
    { id: 'swaps', label: 'החלפות', badge: swapN || null },
    { id: 'hours', label: 'שעות' },
  ];
  if (mgr) items.push({ id: 'types', label: 'משמרות' });
  return ui.tabs(items, tab, id => ctx.nav(id === 'week' ? 'schedule' : 'schedule/' + id));
}

function weekNav(ws, label, onPrev, onNext, onToday, extra) {
  const cur = ui.weekStart();
  return h('div', { class: 'sch-wk' },
    h('button', { class: 'sch-arrow', 'aria-label': 'שבוע קודם', onClick: onPrev }, '›'),
    h('div', { class: 'sch-wk-mid' },
      h('div', { class: 'sch-wk-range' }, label || rangeLabel(ws)),
      h('div', { class: 'sch-wk-sub' }, weekLabel(ws) ? h('span', null, weekLabel(ws)) : null, extra || null,
        ws !== cur && onToday ? h('button', { class: 'chip sch-today-chip', onClick: onToday }, 'השבוע') : null)),
    h('button', { class: 'sch-arrow', 'aria-label': 'שבוע הבא', onClick: onNext }, '‹'));
}

function viewWeek(el, ctx, paint) {
  const mgr = ctx.isManager();
  const me = ctx.me() || {};
  const ws = S.ws;
  const D = buildData(ctx, ws);
  const wk = weekDoc(ctx, ws) || {};
  const pub = !!wk.published;
  const go = n => { S.ws = ui.addDays(S.ws, 7 * n); S.swipe = n; S.gridX = null; paint(); };
  const toToday = () => { const t = bakeryToday(); S.ws = ui.weekStart(t); S.day = ui.dayOfWeek(t); S.gridX = null; paint(); };
  const status = D.types.length && (mgr || pub) ? (pub ? pill('✓ פורסם', 'ok') : pill('טיוטה', 'warn')) : null;
  el.append(weekNav(ws, null, () => go(-1), () => go(1), toToday, status));

  if (!D.types.length) {
    el.append(mgr
      ? empty('🕰️', 'עוד אין משמרות מוגדרות. נתחיל מהבסיס?', h('div', { class: 'sch-empty-acts' },
        h('button', { class: 'btn primary big', onClick: () => createDefaults(ctx) }, '☀️ בוקר · 🌇 ערב · 🌙 לילה'),
        h('button', { class: 'btn ghost', onClick: () => editType(ctx, null) }, 'משמרת בהתאמה אישית')))
      : empty('🕰️', 'המשמרות עוד לא הוגדרו. בקרוב הסידור יופיע כאן!'));
    return;
  }
  if (!mgr && !pub) {
    const nextPub = isPub(ctx, ui.addDays(ws, 7));
    el.append(h('div', { class: 'card framed sch-oven' },
      h('div', { class: 'sch-oven-emoji' }, '🔥'),
      h('h3', 'הסידור עוד לא פורסם'),
      h('p', { class: 'muted' }, 'הוא עוד בתנור. ברגע שיצא, הוא יופיע כאן ותקבלו הודעה בקבוצה.'),
      h('div', { class: 'row wrap sch-oven-acts' },
        h('button', { class: 'btn primary', onClick: () => ctx.nav('schedule/avail') }, '✋ להגשת אילוצים'),
        nextPub ? h('button', { class: 'btn ghost', onClick: () => go(1) }, 'לשבוע הבא ›') : null)));
    return;
  }

  if (mgr) {
    const changed = pub && wk.publishedAt && ctx.store.list('assign', { includeDeleted: true }).some(a => a.date >= ws && a.date <= D.days[6] && a._at > wk.publishedAt);
    el.append(h('div', { class: 'sch-actions' },
      h('button', { class: 'btn gold', onClick: () => openAuto(ctx, ws) }, '✨ שיבוץ אוטומטי'),
      pub ? h('button', { class: 'btn wa', onClick: () => openPublish(ctx, ws) }, '📲 לקבוצה')
        : h('button', { class: 'btn primary', onClick: () => openPublish(ctx, ws) }, '📣 פרסום הסידור'),
      h('button', { class: 'sch-more', 'aria-label': 'עוד פעולות', onClick: () => openMore(ctx, ws, paint) }, '⋯')));
    if (changed) el.append(h('div', { class: 'sch-banner warn' }, '✏️ היו שינויים אחרי הפרסום', h('button', { class: 'btn sm wa', onClick: () => openPublish(ctx, ws) }, 'לשלוח עדכון')));
    if (!pub) el.append(h('div', { class: 'sch-banner' }, '👀 טיוטה · העובדים עוד לא רואים את השבוע הזה'));
  }
  if (wk.note) el.append(h('div', { class: 'sch-banner note' }, '📝 ', wk.note));

  const mine = D.week.filter(a => a.empId === me.id).sort((a, b) => a.date.localeCompare(b.date));
  const viewToggle = h('div', { class: 'sch-seg' },
    h('button', { class: S.view === 'day' ? 'on' : '', onClick: () => { S.view = 'day'; localStorage.setItem('hg:sch:view', 'day'); paint(); } }, 'לפי יום'),
    h('button', { class: S.view === 'grid' ? 'on' : '', onClick: () => { S.view = 'grid'; localStorage.setItem('hg:sch:view', 'grid'); paint(); } }, 'כל השבוע'));
  el.append(h('div', { class: 'sch-bar-row' },
    mine.length ? h('div', { class: 'sch-mine' }, '🙋 ',
      h('b', null, plural(mine.length, 'משמרת אחת', 'משמרות')), ` · ${fmtH(mine.reduce((s, a) => s + durH(D.tById[a.shiftId]), 0))} שע׳`)
      : h('div', { class: 'sch-mine muted' }, mgr ? '' : 'השבוע אין לך משמרות 🌴'),
    viewToggle));

  el.append(S.view === 'grid' ? gridView(ctx, D) : dayView(ctx, D, paint));

  if (mgr && !D.week.length) {
    el.append(h('div', { class: 'card framed sch-hint' },
      h('div', { class: 'sch-hint-emoji' }, '✨'),
      h('div', { class: 'grow' }, h('b', 'השבוע עוד ריק'), h('div', { class: 'muted' }, 'השיבוץ האוטומטי ממלא אותו בשניות, לפי האילוצים, ומחלק שעות בהגינות.')),
      h('button', { class: 'btn gold sm', onClick: () => openAuto(ctx, ws) }, 'לשבץ')));
  }
}

function dayView(ctx, D, paint) {
  const mgr = ctx.isManager();
  const meId = (ctx.me() || {}).id;
  const today = ui.todayISO();
  const strip = h('div', { class: 'sch-strip', role: 'tablist' }, D.days.map((d, i) => {
    let dot = null;
    if (mgr) {
      let need = 0, have = 0;
      for (const st of D.types) { if (interval(d, st)[1] <= Date.now()) continue; const n = needOf(st, d), c = (D.cell[d + '|' + st.id] || []).length; need += n; have += Math.min(c, n); }
      if (need) dot = h('i', { class: have >= need ? 'ok' : 'bad' });
    } else if (D.week.some(a => a.date === d && a.empId === meId)) dot = h('i', { class: 'me' });
    return h('button', {
      class: 'sch-day' + (i === S.day ? ' on' : '') + (d === today ? ' today' : '') + (d < today ? ' past' : ''), role: 'tab', 'aria-selected': i === S.day ? 'true' : 'false',
      onClick: () => { if (i === S.day) return; S.swipe = i > S.day ? 1 : -1; S.day = i; ui.haptic(5); paint(); },
    }, h('span', ui.DAYS_SHORT[i]), h('b', null, String(ui.parseISO(d).getDate())), dot);
  }));
  const date = D.days[S.day];
  const list = h('div', { class: 'sch-dayview' + (S.swipe > 0 ? ' in-next' : S.swipe < 0 ? ' in-prev' : '') });
  S.swipe = 0;
  list.append(h('div', { class: 'sch-day-title' }, `יום ${ui.DAYS[S.day]} `, h('span', { class: 'num' }, dm(date)), date === today ? pill('היום', 'gold') : null));
  let anything = false;
  for (const st of D.types) {
    const c = shiftCard(ctx, D, date, st);
    if (c) { list.append(c); anything = true; }
  }
  if (!anything) list.append(empty('😴', 'אין משמרות ביום הזה.'));
  const wrap = h('div', { class: 'sch-daywrap' }, strip, list);
  let x0 = null, y0 = 0;
  wrap.addEventListener('touchstart', e => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; }, { passive: true });
  wrap.addEventListener('touchend', e => {
    if (x0 == null) return;
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    x0 = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const n = dx > 0 ? 1 : -1; // RTL: the next day sits to the left, so a swipe to the right brings it in
    let i = S.day + n;
    if (i > 6) { S.ws = ui.addDays(S.ws, 7); i = 0; }
    if (i < 0) { S.ws = ui.addDays(S.ws, -7); i = 6; }
    S.day = i; S.swipe = n; ui.haptic(6); paint();
  }, { passive: true });
  return wrap;
}

function personChip(ctx, D, a, { short = false, i = 0 } = {}) {
  const e = D.eById[a.empId] || { name: '?' };
  const meId = (ctx.me() || {}).id;
  const t = S.recent.get(a.id);
  const pop = t && Date.now() - t < 2500;
  if (t && !pop) S.recent.delete(a.id);
  const gone = !D.activeIds.has(a.empId);
  const el = h('span', { class: 'sch-chip' + (a.empId === meId ? ' me' : '') + (pop ? ' pop' : '') + (gone ? ' gone' : ''), title: gone ? 'כבר לא בצוות' : e.name },
    smAvatar(e.name, e.color), h('span', { class: 'sch-chip-n' }, short ? firstName(e.name) : e.name),
    a.job && !short ? h('small', a.job) : null,
    D.swaps[a.id] ? h('span', { class: 'sch-chip-sw', title: 'מחפש/ת החלפה' }, '🔁') : null);
  if (pop) el.style.animationDelay = Math.max(0, t - Date.now()) + 'ms';
  return el;
}

function shiftCard(ctx, D, date, st) {
  const mgr = ctx.isManager();
  const meId = (ctx.me() || {}).id;
  const list = D.cell[date + '|' + st.id] || [];
  const ghosts = mgr ? D.ghost[date + '|' + st.id] || [] : [];
  const n = needOf(st, date), have = list.length;
  if (!n && !have && !mgr) return null;
  const [s, e] = interval(date, st);
  const now = Date.now();
  const live = now >= s && now < e, past = e <= now;
  const mine = list.some(a => a.empId === meId);
  const open = () => (mgr ? openPicker(ctx, date, st) : openShiftSheet(ctx, date, st));
  const holes = Math.max(0, n - have);
  const c = h('div', {
    class: 'card sch-shift' + (live ? ' live' : '') + (past ? ' past' : '') + (mine ? ' mine' : '') + (!n && !have ? ' off' : ''),
    role: 'button', tabindex: '0', onClick: open, onKeydown: ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); } },
  },
  h('div', { class: 'sch-shift-top' },
    h('div', { class: 'sch-emoji' }, shiftEmoji(st)),
    h('div', { class: 'grow' },
      h('div', { class: 'sch-shift-name' }, st.name, live ? h('span', { class: 'sch-live' }, 'עכשיו') : null, mine ? h('span', { class: 'sch-mine-tag' }, 'את/ה כאן') : null),
      h('div', { class: 'sch-shift-sub' }, hrsEl(st), h('span', { class: 'muted' }, ` · ${fmtH(durH(st))} שע׳`))),
    n || have ? h('div', { class: 'sch-need ' + (past ? 'done' : have < n ? 'under' : have > n ? 'over' : 'full'), title: `${have} מתוך ${n}` }, h('span', { class: 'num' }, `${have}/${n}`)) : h('span', { class: 'muted sch-off' }, 'סגור')),
  have || holes || ghosts.length ? h('div', { class: 'sch-people' },
    list.map((a, i) => personChip(ctx, D, a, { i })),
    ghosts.map(a => personChip(ctx, D, a)),
    Array.from({ length: past ? 0 : holes }, () => h('span', { class: 'sch-chip hole' }, h('span', { class: 'sch-hole-av' }, '+'), mgr ? 'לשבץ' : 'חסר'))) : null);
  return withC(c, st.color);
}

function gridView(ctx, D) {
  const mgr = ctx.isManager();
  const meId = (ctx.me() || {}).id;
  const today = ui.todayISO();
  const table = h('table', { class: 'sch-grid' },
    h('thead', h('tr', h('th', { class: 'sch-corner' }, 'משמרת'),
      D.days.map((d, i) => h('th', { class: d === today ? 'today' : '' }, h('span', ui.DAYS_SHORT[i]), h('b', null, String(ui.parseISO(d).getDate())))))),
    h('tbody', D.types.map(st => h('tr',
      withC(h('th', { class: 'sch-gst' }, h('div', { class: 'sch-gst-n' }, shiftEmoji(st), ' ', st.name), hrsEl(st)), st.color),
      D.days.map(d => {
        const list = D.cell[d + '|' + st.id] || [];
        const n = needOf(st, d), have = list.length;
        const open = () => (mgr ? openPicker(ctx, d, st) : openShiftSheet(ctx, d, st));
        const ended = !upcoming(d, st) && interval(d, st)[1] <= Date.now();
        return h('td', { class: [d === today ? 'today' : '', !n && !have ? 'off' : ended ? '' : have < n ? 'under' : 'full', ended ? 'past' : ''].join(' '), onClick: open },
          h('div', { class: 'sch-gcell' },
            [...list, ...(mgr ? D.ghost[d + '|' + st.id] || [] : [])].map(a => {
              const e = D.eById[a.empId] || { name: '?' };
              return withC(h('span', { class: 'sch-gname' + (a.empId === meId ? ' me' : '') + (D.swaps[a.id] ? ' sw' : '') + (D.activeIds.has(a.empId) ? '' : ' gone'), title: e.name }, firstName(e.name)), e.color || ui.colorFor(e.name));
            }),
            Array.from({ length: ended ? 0 : Math.max(0, n - have) }, () => h('span', { class: 'sch-gname hole' }, '＋')),
            n || have ? h('span', { class: 'sch-gneed num' }, `${have}/${n}`) : h('span', { class: 'sch-gneed' }, '—')));
      })))));
  const wrap = h('div', { class: 'sch-grid-wrap' }, table);
  wrap.addEventListener('scroll', () => { S.gridX = wrap.scrollLeft; }, { passive: true });
  requestAnimationFrame(() => {
    if (S.gridX != null) { wrap.scrollLeft = S.gridX; return; }
    const th = table.querySelector('thead th.today');
    if (th && wrap.scrollWidth > wrap.clientWidth) {
      const w = wrap.getBoundingClientRect(), t = th.getBoundingClientRect();
      const stick = (table.querySelector('.sch-corner') || th).getBoundingClientRect().width;
      wrap.scrollLeft += (t.left + t.width / 2) - (w.left + (w.width - stick) / 2);
    }
    S.gridX = wrap.scrollLeft;
  });
  return wrap;
}

function openMore(ctx, ws, paint) {
  const pub = isPub(ctx, ws);
  const items = [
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
  if (!(await confirmDialog(`למחוק ${list.length} שיבוצים${ws <= today ? ' מהמשמרת הבאה והלאה' : ''}?`, { danger: true, ok: 'ניקוי' }))) return;
  const back = list.map(plainAssign);
  list.forEach(a => unassign(ctx, a));
  toast('השבוע נוקה', { ms: 6000, action: 'ביטול', onAction: () => back.forEach(a => ctx.store.put('assign', a)) });
}
async function editNote(ctx, ws) {
  const wk = weekDoc(ctx, ws) || {};
  const v = await ui.formDialog('הערה לשבוע', [{ key: 'note', label: 'הערה', type: 'textarea', value: wk.note || '', placeholder: 'למשל: יום שישי סוגרים ב-15:00' }]);
  if (!v) return;
  ctx.store.put('weeks', { ...wk, id: ws, published: !!wk.published, note: v.note });
  toast('נשמר ✓', { kind: 'ok' });
}

// ----- constraints -----
// unsent edits are kept per week and person, so moving between weeks never loses them
function getDraft(ctx, ws, empId) {
  const key = `${ws}_${empId}`;
  const doc = ctx.store.get('avail', key);
  let d = S.drafts.get(key);
  if (!d || !d.dirty) { d = { key, ws, empId, marks: { ...((doc || {}).marks || {}) }, note: (doc || {}).note || '', dirty: false }; S.drafts.set(key, d); }
  return d;
}
const MARK = { '': ['⚪', 'אפשר'], no: ['🔴', 'לא יכול'], prefer: ['🟢', 'מעדיף'] };
const NEXT = { '': 'no', no: 'prefer', prefer: '' };

function viewAvail(el, ctx, paint) {
  const mgr = ctx.isManager();
  const me = ctx.me() || {};
  if (!S.availWs) S.availWs = ui.addDays(ui.weekStart(), 7);
  const ws = S.availWs;
  const who = (mgr && S.availFor && ctx.store.get('employees', S.availFor)) || me;
  const types = getTypes(ctx);
  const days = weekDays(ws);
  const move = n => { S.availWs = ui.addDays(ws, 7 * n); paint(); };
  el.append(weekNav(ws, null, () => move(-1), () => move(1), () => { S.availWs = ui.weekStart(); paint(); }));
  if (!types.length) {
    el.append(empty('🕰️', 'קודם צריך להגדיר משמרות.', mgr ? h('button', { class: 'btn primary', onClick: () => ctx.nav('schedule/types') }, 'להגדרת משמרות') : null));
    return;
  }
  if (who.id !== me.id) {
    el.append(h('div', { class: 'sch-banner info' }, avatar(who.name, who.color), h('span', { class: 'grow' }, 'ממלאים בשם ', h('b', who.name)),
      h('button', { class: 'btn ghost sm', onClick: () => { S.availFor = null; paint(); } }, 'חזרה אליי')));
  }
  const dr = getDraft(ctx, ws, who.id);
  const doc = ctx.store.get('avail', dr.key);
  const stat = h('div', { class: 'sch-av-stat' });
  const paintStat = () => {
    const vals = Object.values(dr.marks);
    const no = vals.filter(v => v === 'no').length, pr = vals.filter(v => v === 'prefer').length;
    mount(stat,
      dr.dirty ? pill(doc && doc.submittedAt ? '✏️ יש שינויים שלא נשלחו' : '✏️ עוד לא נשלח', 'warn')
        : doc && doc.submittedAt ? pill(`✓ הוגש ${ui.fmtDateTime(doc.submittedAt)}`, 'ok') : pill('עוד לא הוגש', 'warn'),
      h('span', { class: 'muted' }, `🔴 ${no} · 🟢 ${pr}`));
  };
  paintStat();
  const dirty = () => { dr.dirty = true; paintStat(); };
  const grid = h('div', { class: 'sch-av' });
  grid.style.setProperty('--n', types.length);
  const cells = {};
  const paintCell = (b, k) => {
    const v = dr.marks[k] || '';
    b.className = 'sch-av-cell' + (v ? ' ' + v : '') + (b.disabled ? ' past' : '');
    mount(b, h('span', { class: 'sch-av-e' }, MARK[v][0]), h('small', MARK[v][1]));
    b.setAttribute('aria-label', MARK[v][1]);
  };
  grid.append(h('div', { class: 'sch-av-corner' }), ...types.map(st => withC(h('div', { class: 'sch-av-h' }, h('span', shiftEmoji(st)), h('b', st.name), hrsEl(st)), st.color)));
  const today = bakeryToday();
  for (const d of days) {
    const i = ui.dayOfWeek(d);
    const gone = d < today;
    grid.append(h('button', {
      class: 'sch-av-day' + (gone ? ' past' : ''), title: 'לחיצה: כל היום "לא יכול"', disabled: gone,
      onClick: () => {
        const keys = types.map(st => d + '|' + st.id);
        const allNo = keys.every(k => dr.marks[k] === 'no');
        keys.forEach(k => { if (allNo) delete dr.marks[k]; else dr.marks[k] = 'no'; paintCell(cells[k], k); });
        ui.haptic(10); dirty();
      },
    }, h('b', ui.DAYS_SHORT[i]), h('small', { class: 'num' }, dm(d))));
    for (const st of types) {
      const k = d + '|' + st.id;
      const b = h('button', { class: 'sch-av-cell', disabled: gone, onClick: () => {
        const v = NEXT[dr.marks[k] || ''];
        if (v) dr.marks[k] = v; else delete dr.marks[k];
        paintCell(b, k); b.classList.add('tap'); ui.haptic(8); dirty();
      } });
      cells[k] = b; paintCell(b, k); if (gone) b.classList.add('past'); grid.append(b);
    }
  }
  const note = h('textarea', { rows: 3, placeholder: 'משהו שחשוב לדעת? למשל: ביום שני יש לי מבחן, בחמישי רק עד 20:00…', onInput: ev => { dr.note = ev.target.value; dirty(); } });
  note.value = dr.note;
  const submit = () => {
    ctx.store.put('avail', { id: dr.key, weekStart: ws, empId: who.id, marks: { ...dr.marks }, note: dr.note.trim(), submittedAt: new Date().toISOString(), submittedBy: me.name || '' });
    dr.dirty = false;
    ui.haptic(20);
    toast(who.id === me.id ? 'קיבלנו! תודה 🙏' : `נשמר בשם ${firstName(who.name)} ✓`, { kind: 'ok' });
  };
  el.append(card(
    h('div', { class: 'card-head' }, h('h3', who.id === me.id ? 'מתי נוח לך?' : `האילוצים של ${firstName(who.name)}`), stat),
    h('p', { class: 'muted sch-av-help' }, 'לוחצים על משבצת: ⚪ אפשר ← 🔴 לא יכול ← 🟢 מעדיף. לחיצה על היום מסמנת את כולו.'),
    grid,
    h('label', { class: 'field sch-av-note' }, h('span', { class: 'field-label' }, 'הערה'), note),
    h('button', { class: 'btn primary big', onClick: submit }, doc && doc.submittedAt ? 'עדכון ההגשה' : 'הגשה ✓')));

  if (mgr) {
    // people with "max 0 shifts" are not scheduled, so they are not chased for constraints
    const emps = ctx.employees().filter(e => maxOf(e) > 0);
    const subs = emps.map(e => ({ e, d: ctx.store.get('avail', `${ws}_${e.id}`) }));
    const done = subs.filter(s => s.d && s.d.submittedAt), miss = subs.filter(s => !(s.d && s.d.submittedAt));
    // nobody reminds themselves: the manager's own row opens their grid instead
    const others = miss.filter(s => s.e.id !== me.id);
    const remind = e => `היי ${firstName(e.name)} 👋 מחכים לאילוצים שלך ל${weekLabel(ws) || 'שבוע'} ${dm(ws)}-${dm(days[6])} 🙏\nלוקח דקה: ${appLink('schedule/avail')}`;
    const pick = e => { S.availFor = e.id === me.id ? null : e.id; paint(); window.scrollTo({ top: 0, behavior: 'smooth' }); };
    el.append(section(`מי הגיש · ${done.length}/${emps.length}`,
      card(
        h('div', { class: 'row sch-subs-head' }, ui.ring(emps.length ? done.length / emps.length : 0, `${done.length}/${emps.length}`, 58),
          h('div', { class: 'grow' }, h('b', miss.length ? `חסרים עוד ${miss.length}` : 'כולם הגישו! 🎉'), h('div', { class: 'muted' }, 'לחיצה על שם פותחת את האילוצים שלו/ה')),
          others.length > 1 ? h('button', { class: 'btn wa sm', onClick: () => ui.openWhatsApp('', `🗓️ תזכורת: אילוצים ל${weekLabel(ws) || 'שבוע'} ${dm(ws)}-${dm(days[6])}\nעוד לא הגישו: ${others.map(s => firstName(s.e.name)).join(', ')} 🙏\n${appLink('schedule/avail')}`) }, 'תזכורת לקבוצה') : null),
        h('div', { class: 'list' },
          miss.map(({ e }) => h('div', { class: 'li sch-sub-li' },
            h('button', { class: 'sch-sub-who', onClick: () => pick(e) }, avatar(e.name, e.color), h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, e.name), h('div', { class: 'li-sub' }, 'עוד לא הגיש/ה'))),
            e.id === me.id ? h('button', { class: 'btn ghost sm', onClick: () => pick(e) }, 'למלא')
              : h('button', { class: 'btn wa sm', onClick: () => ui.openWhatsApp(e.phone, remind(e)) }, e.phone ? 'תזכורת' : 'ווצאפ'))),
          done.map(({ e, d }) => {
            const v = Object.values(d.marks || {});
            return h('div', { class: 'li sch-sub-li' },
              h('button', { class: 'sch-sub-who', onClick: () => pick(e) }, avatar(e.name, e.color),
                h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, e.name, ' ✓'),
                  h('div', { class: 'li-sub' }, `🔴 ${v.filter(x => x === 'no').length} · 🟢 ${v.filter(x => x === 'prefer').length} · ${ui.relTime(d.submittedAt)}`),
                  d.note ? h('div', { class: 'sch-swap-note' }, '📝 ', d.note) : null)),
              pill('הגיש/ה', 'ok'));
          })))));
  }
}

// ----- hours -----
function viewHours(el, ctx, paint) {
  const mgr = ctx.isManager();
  const me = ctx.me() || {};
  if (!S.hAnchor) S.hAnchor = ui.todayISO();
  const types = typesEver(ctx);
  let from, to, label;
  if (S.hMode === 'week') { from = ui.weekStart(S.hAnchor); to = ui.addDays(from, 6); label = rangeLabel(from); }
  else { const d = ui.parseISO(S.hAnchor); from = ui.isoDate(new Date(d.getFullYear(), d.getMonth(), 1)); to = ui.isoDate(new Date(d.getFullYear(), d.getMonth() + 1, 0)); label = `${monthName(d)} ${d.getFullYear()}`; }
  const move = n => {
    if (S.hMode === 'week') S.hAnchor = ui.addDays(S.hAnchor, 7 * n);
    else { const d = ui.parseISO(S.hAnchor); S.hAnchor = ui.isoDate(new Date(d.getFullYear(), d.getMonth() + n, 1)); }
    paint();
  };
  const seg = h('div', { class: 'sch-seg' },
    h('button', { class: S.hMode === 'week' ? 'on' : '', onClick: () => { S.hMode = 'week'; paint(); } }, 'שבוע'),
    h('button', { class: S.hMode === 'month' ? 'on' : '', onClick: () => { S.hMode = 'month'; paint(); } }, 'חודש'));
  el.append(h('div', { class: 'sch-hours-top' }, seg));
  el.append(weekNav(from, label, () => move(-1), () => move(1), null));
  const pubCache = {};
  const visiblePub = a => (pubCache[ui.weekStart(a.date)] ??= isPub(ctx, ui.weekStart(a.date)));
  const visible = a => mgr || visiblePub(a);
  const list = ctx.store.list('assign').filter(a => a.date >= from && a.date <= to && types[a.shiftId] && visible(a))
    .sort((a, b) => a.date.localeCompare(b.date) || toMin(types[a.shiftId].start) - toMin(types[b.shiftId].start));
  const now = Date.now();
  const agg = {};
  for (const a of list) {
    if (!mgr && a.empId !== me.id) continue;
    const st = types[a.shiftId];
    const g = agg[a.empId] ||= { shifts: 0, nights: 0, hours: 0, ahead: 0 };
    const hh = durH(st);
    g.shifts++; g.hours += hh; if (isNight(st)) g.nights++;
    if (interval(a.date, st)[0] > now) g.ahead += hh; // not started yet (a shift running now is already under way)
  }
  const all = Object.fromEntries(ctx.allEmployees().map(e => [e.id, e]));
  const people = (mgr ? [...new Set([...ctx.employees().map(e => e.id), ...Object.keys(agg)])] : [me.id])
    .map(id => ({ e: all[id] || { id, name: '?' }, g: agg[id] || { shifts: 0, nights: 0, hours: 0, ahead: 0 } }))
    .sort((a, b) => b.g.hours - a.g.hours || a.e.name.localeCompare(b.e.name, 'he'));
  const tot = people.reduce((s, p) => ({ h: s.h + p.g.hours, n: s.n + p.g.shifts, ni: s.ni + p.g.nights }), { h: 0, n: 0, ni: 0 });
  el.append(h('div', { class: 'kpis sch-kpis' },
    h('div', { class: 'kpi' }, h('b', null, fmtH(tot.h)), h('span', mgr ? 'שעות צוות' : 'השעות שלך')),
    h('div', { class: 'kpi' }, h('b', null, String(tot.n)), h('span', 'משמרות')),
    h('div', { class: 'kpi' }, h('b', null, String(tot.ni)), h('span', '🌙 לילות'))));
  const maxH = Math.max(1, ...people.map(p => p.g.hours));
  // a manager's totals include weeks still in draft: say so, payroll should not be surprised
  const draftN = mgr ? list.filter(a => !visiblePub(a)).length : 0;
  el.append(card(
    h('div', { class: 'card-head' }, h('h3', mgr ? 'לפי עובד/ת' : 'הסיכום שלך'),
      h('button', { class: 'btn ghost sm', onClick: () => exportCsv(ctx, from, to, list.filter(a => mgr || a.empId === me.id), types, all, people, visiblePub) }, '⬇️ CSV')),
    draftN ? h('p', { class: 'muted sch-h-draft' }, `✏️ כולל ${draftN === 1 ? 'שיבוץ אחד' : `${draftN} שיבוצים`} משבוע שעוד בטיוטה (לא פורסם)`) : null,
    people.length ? h('div', { class: 'list' }, people.map(({ e, g }) => h('div', { class: 'li sch-h-li' },
      avatar(e.name, e.color),
      h('div', { class: 'li-main' },
        h('div', { class: 'li-title' }, e.name),
        h('div', { class: 'li-sub' }, `${g.shifts} משמרות`, g.nights ? ` · ${g.nights} לילות` : '', g.ahead && g.ahead < g.hours ? ` · ${fmtH(g.ahead)} שע׳ עוד לפנינו` : g.ahead && g.hours ? ' · הכול עוד לפנינו' : ''),
        h('div', { class: 'sch-bar' }, h('i', { style: { width: (g.hours / maxH * 100) + '%' } }))),
      h('div', { class: 'sch-h-val' }, h('b', { class: 'num' }, fmtH(g.hours)), h('small', 'שע׳'))))) : empty('⏱️', 'אין עדיין שעות בתקופה הזו.')));
  if (!mgr) {
    const mine = list.filter(a => a.empId === me.id);
    if (mine.length) el.append(section('המשמרות שלי', card(h('div', { class: 'list' }, mine.map(a => {
      const st = types[a.shiftId];
      return h('div', { class: 'li' }, h('span', { class: 'li-emoji' }, shiftEmoji(st)),
        h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, `${st.name} · יום ${ui.DAYS[ui.dayOfWeek(a.date)]} `, h('span', { class: 'num' }, dm(a.date))), h('div', { class: 'li-sub' }, hrsEl(st))),
        h('b', { class: 'num' }, fmtH(durH(st))));
    })))));
  }
}
function exportCsv(ctx, from, to, list, types, all, people, isPubA = () => true) {
  const q = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = [['שם', 'משמרות', 'לילות', 'שעות'], ...people.map(p => [p.e.name, p.g.shifts, p.g.nights, fmtH(p.g.hours)]), [],
    ['תאריך', 'יום', 'משמרת', 'התחלה', 'סיום', 'שעות', 'עובד/ת', 'תפקיד', 'סטטוס'],
    ...list.map(a => { const st = types[a.shiftId]; return [a.date, ui.DAYS[ui.dayOfWeek(a.date)], st.name, st.start, st.end, fmtH(durH(st)), (all[a.empId] || {}).name || '?', a.job || '', isPubA(a) ? 'פורסם' : 'טיוטה']; })];
  ui.download(`hagvul-hours-${from}_${to}.csv`, '\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
  toast('הקובץ ירד ✓', { kind: 'ok' });
}

// ----- swaps -----
function viewSwaps(el, ctx) {
  const mgr = ctx.isManager();
  const me = ctx.me() || {};
  const today = ui.todayISO();
  const all = ctx.store.list('swaps').filter(s => swapAhead(ctx, s)).sort((a, b) => a.date.localeCompare(b.date));
  const pending = mgr ? all.filter(s => s.status === 'taken') : [];
  const open = all.filter(s => s.status === 'open' && s.fromEmp !== me.id);
  const mine = all.filter(s => liveSwap(s) && (s.fromEmp === me.id || s.toEmp === me.id) && !(mgr && s.status === 'taken'));
  if (pending.length) el.append(section('ממתינות לאישור', pending.map(sw => swapCard(ctx, sw, [
    h('button', { class: 'btn primary sm', onClick: () => approveSwap(ctx, sw) }, 'אישור ✓'),
    h('button', { class: 'btn ghost sm', onClick: () => rejectSwap(ctx, sw) }, 'דחייה')]))));
  el.append(section('מחפשים מחליף/ה', open.length ? open.map(sw => swapCard(ctx, sw, [
    inThatShift(ctx, sw, me.id) ? pill('את/ה במשמרת הזו', 'info') : h('button', { class: 'btn gold sm', onClick: () => takeSwap(ctx, sw) }, '🙋 אני אקח'),
    mgr ? h('button', { class: 'btn ghost sm', onClick: () => { ctx.store.update('swaps', sw.id, { status: 'cancelled' }); toast('הבקשה נסגרה'); } }, 'סגירה') : null]))
    : card(empty('🤝', 'אין כרגע בקשות החלפה. איזה צוות!'))));
  if (mine.length) el.append(section('שלי', mine.map(sw => swapCard(ctx, sw, sw.fromEmp === me.id
    ? [sw.status === 'taken' ? pill('ממתין לאישור', 'info') : pill('פתוחה', 'warn'), h('button', { class: 'btn ghost sm', onClick: () => { ctx.store.update('swaps', sw.id, { status: 'cancelled' }); toast('הבקשה בוטלה'); } }, 'ביטול')]
    : [pill('לקחת · ממתין לאישור', 'info'), h('button', { class: 'btn ghost sm', onClick: () => { ctx.store.update('swaps', sw.id, { status: 'open', toEmp: null }); toast('ויתרת, הבקשה חזרה לצוות'); } }, 'ויתור')]))));
  el.append(h('p', { class: 'muted sch-swap-help' }, '💡 כדי לבקש החלפה לוחצים על משמרת שלך בסידור.'));
  const hist = ctx.store.list('swaps').filter(s => s.status === 'approved').sort((a, b) => (b.approvedAt || b._at).localeCompare(a.approvedAt || a._at)).slice(0, 8);
  if (hist.length) el.append(h('details', { class: 'sch-hist' }, h('summary', `החלפות שאושרו לאחרונה (${hist.length})`), hist.map(sw => swapCard(ctx, sw, [pill('✓ אושרה', 'ok')], { compact: true }))));
}

// ----- shift types -----
function viewTypes(el, ctx) {
  const types = getTypes(ctx);
  if (!types.length) {
    el.append(empty('🕰️', 'עוד אין משמרות. רוב המאפיות מתחילות עם בוקר, ערב ולילה:', h('div', { class: 'sch-empty-acts' },
      h('button', { class: 'btn primary big', onClick: () => createDefaults(ctx) }, '☀️ בוקר · 🌇 ערב · 🌙 לילה'),
      h('button', { class: 'btn ghost', onClick: () => editType(ctx, null) }, 'משמרת בהתאמה אישית'))));
    return;
  }
  el.append(h('p', { class: 'muted sch-types-help' }, 'כאן קובעים שעות וכמה אנשים צריך בכל יום. השיבוץ האוטומטי עובד לפי זה.'));
  types.forEach((st, i) => el.append(withC(h('div', { class: 'card sch-type' },
    h('div', { class: 'sch-shift-top' },
      h('div', { class: 'sch-emoji' }, shiftEmoji(st)),
      h('div', { class: 'grow' }, h('div', { class: 'sch-shift-name' }, st.name), h('div', { class: 'sch-shift-sub' }, hrsEl(st), h('span', { class: 'muted' }, ` · ${fmtH(durH(st))} שע׳${isNight(st) ? ' · משמרת לילה' : ''}`))),
      h('div', { class: 'sch-type-ord' },
        h('button', { class: 'icon-btn', 'aria-label': 'למעלה', disabled: i === 0, onClick: () => moveType(ctx, types, i, -1) }, '▲'),
        h('button', { class: 'icon-btn', 'aria-label': 'למטה', disabled: i === types.length - 1, onClick: () => moveType(ctx, types, i, 1) }, '▼'))),
    h('div', { class: 'sch-type-need' }, ui.DAYS_SHORT.map((d, k) => h('div', { class: 'sch-type-nd' + (needOf(st, ui.addDays(ui.weekStart(), k)) ? '' : ' zero') }, h('span', d), h('b', null, String(Math.round(Number((st.need || [])[k]) || 0)))))),
    (st.jobs || []).length ? h('div', { class: 'chips sch-type-jobs' }, st.jobs.map(j => h('span', { class: 'chip' }, j))) : null,
    h('button', { class: 'btn ghost sm sch-type-edit', onClick: () => editType(ctx, st) }, '✏️ עריכה')), st.color)));
  el.append(h('button', { class: 'btn primary block', onClick: () => editType(ctx, null) }, '+ משמרת חדשה'));
}

// ---------- home widgets ----------
function nextShiftCard(ctx, nx) {
  const st = nx.shift;
  const me = ctx.me() || {};
  const today = ui.todayISO(), tomorrow = ui.addDays(today, 1);
  const all = Object.fromEntries(ctx.employees().map(e => [e.id, e]));
  const co = ctx.store.list('assign').filter(a => a.date === nx.date && a.shiftId === st.id && a.empId !== me.id).map(a => all[a.empId]).filter(Boolean);
  const when = nx.live ? 'עכשיו במשמרת' : nx.date === today ? (isNight(st) ? 'הלילה' : 'היום') : nx.date === tomorrow ? 'מחר' : `ביום ${ui.DAYS[ui.dayOfWeek(nx.date)]}`;
  const cd = h('div', { class: 'sch-count' });
  const tick = () => {
    const now = Date.now();
    cd.textContent = nx.live ? `נגמר בעוד ${durText(nx.end - now)}` : `בעוד ${durText(nx.start - now)}`;
  };
  tick();
  const t = setInterval(() => { if (!cd.isConnected) { clearInterval(t); return; } tick(); }, 30000);
  const el = h('div', { class: 'card m-schedule sch-next' + (nx.live ? ' live' : ''), role: 'button', onClick: () => { S.ws = ui.weekStart(nx.date); S.day = ui.dayOfWeek(nx.date); S.view = 'day'; ctx.nav('schedule'); } },
    h('div', { class: 'sch-next-k' }, nx.live ? h('span', { class: 'sch-live' }, 'המשמרת שלך') : 'המשמרת הבאה שלך', !isPub(ctx, ui.weekStart(nx.date)) ? pill('טיוטה', 'warn') : null, h('span', { class: 'grow' }), cd),
    h('div', { class: 'sch-next-row' },
      h('div', { class: 'sch-next-emoji' }, shiftEmoji(st)),
      h('div', { class: 'grow' },
        h('div', { class: 'sch-next-when' }, `${when} · ${st.name}`),
        h('div', { class: 'sch-next-sub' }, `יום ${ui.DAYS[ui.dayOfWeek(nx.date)]} ${dm(nx.date)} · `, hrsEl(st)))),
    h('div', { class: 'sch-next-co' }, co.length ? [
      h('span', { class: 'sch-stack' }, co.slice(0, 5).map(e => avatar(e.name, e.color))),
      h('span', { class: 'muted' }, 'איתך: ', co.map(e => firstName(e.name)).join(', '))] : h('span', { class: 'muted' }, 'עוד לא שובצו איתך אחרים')));
  return withC(el, st.color);
}

function todayCard(ctx) {
  const today = ui.todayISO(), y = ui.addDays(today, -1), now = Date.now();
  const types = getTypes(ctx);
  if (!types.length) return null;
  const meId = (ctx.me() || {}).id;
  const mgr = ctx.isManager();
  const rows = [];
  if (canSee(ctx, ui.weekStart(y))) for (const r of shiftsOn(ctx, y)) { const [, e] = interval(y, r.shift); if (e > now && r.emps.length) rows.push({ ...r, date: y, live: true, from: 'מאתמול' }); }
  if (canSee(ctx, ui.weekStart(today))) for (const r of shiftsOn(ctx, today)) {
    const [s, e] = interval(today, r.shift), live = now >= s && now < e;
    // an empty shift is news only for a manager, and only while it is running or still ahead
    if (!r.emps.length && !(mgr && e > now && needOf(r.shift, today))) continue;
    rows.push({ ...r, date: today, live, past: e <= now });
  }
  if (!rows.length) return null;
  return h('div', { class: 'card m-schedule sch-todayw', onClick: () => { S.ws = ui.weekStart(bakeryToday()); S.day = ui.dayOfWeek(bakeryToday()); S.view = 'day'; ctx.nav('schedule'); } },
    h('div', { class: 'card-head' }, h('h3', '🥖 היום במאפייה'), h('span', { class: 'muted' }, `יום ${ui.DAYS[ui.dayOfWeek(today)]}`)),
    rows.map(r => withC(h('div', { class: 'sch-tw-row' + (r.live ? ' live' : '') + (r.past ? ' past' : '') },
      h('div', { class: 'sch-tw-st' }, h('span', { class: 'sch-tw-e' }, shiftEmoji(r.shift)),
        h('div', null, h('b', r.shift.name), h('div', { class: 'sch-tw-h' }, hrsEl(r.shift), r.from ? ` · ${r.from}` : ''))),
      h('div', { class: 'sch-tw-ppl' }, r.emps.length ? r.emps.map(e => h('span', { class: 'sch-tw-p' + (e.id === meId ? ' me' : '') }, smAvatar(e.name, e.color), firstName(e.name))) : h('span', { class: 'sch-tw-none' }, r.live ? 'אין אף אחד במשמרת! 😬' : 'עוד אף אחד לא משובץ')),
      r.live ? h('span', { class: 'sch-live sch-tw-live', title: 'עכשיו' }) : null), r.shift.color)));
}

function managerCard(ctx) {
  const types = getTypes(ctx);
  if (!types.length) {
    const first = h('div', { class: 'card framed m-schedule sch-mgrw' },
      h('div', { class: 'card-head' }, h('h3', '📅 סידור עבודה')),
      h('p', { class: 'muted' }, 'עוד לא הוגדרו משמרות. בלחיצה אחת מקימים בוקר, ערב ולילה, ומשם השיבוץ האוטומטי עושה את השאר.'),
      h('button', { class: 'btn primary', onClick: () => ctx.nav('schedule/types') }, 'להקמת משמרות'));
    first.order = 36;
    return first;
  }
  const today = ui.todayISO(), cur = ui.weekStart(), nextWs = ui.addDays(cur, 7);
  const emps = ctx.employees().filter(e => maxOf(e) > 0);
  const done = emps.filter(e => (ctx.store.get('avail', `${nextWs}_${e.id}`) || {}).submittedAt).length;
  const D = buildData(ctx, cur);
  let missing = 0, cells = 0;
  for (const d of D.days) if (d >= today) for (const st of D.types) { if (!upcoming(d, st)) continue; const m = needOf(st, d) - (D.cell[d + '|' + st.id] || []).length; if (m > 0) { missing += m; cells++; } }
  const pubCur = isPub(ctx, cur), pubNext = isPub(ctx, nextWs);
  const dow = ui.dayOfWeek(today);
  if (!missing && pubCur && (done === emps.length || pubNext)) return null;
  const goNext = dow >= 3 && !pubNext && done >= Math.ceil(emps.length * 0.6) && emps.length;
  const el = h('div', { class: 'card m-schedule sch-mgrw' },
    h('div', { class: 'card-head' }, h('h3', '📅 סידור עבודה'), pubNext ? pill('שבוע הבא פורסם', 'ok') : null),
    h('div', { class: 'sch-mgrw-rows' },
      !pubNext && emps.length ? h('button', { class: 'sch-mgrw-row', onClick: () => { S.availWs = nextWs; S.availFor = null; ctx.nav('schedule/avail'); } },
        ui.ring(emps.length ? done / emps.length : 0, `${done}/${emps.length}`, 48),
        h('div', { class: 'grow' }, h('b', `${done}/${emps.length} הגישו אילוצים`), h('div', { class: 'muted' }, `לשבוע הבא${done < emps.length ? ' · לשלוח תזכורת?' : ' · אפשר לשבץ!'}`)), h('span', { class: 'sch-chev' }, '‹')) : null,
      missing ? h('button', { class: 'sch-mgrw-row', onClick: () => { S.ws = cur; ctx.nav('schedule'); } },
        h('span', { class: 'sch-mgrw-ic bad' }, String(missing)),
        h('div', { class: 'grow' }, h('b', missing === 1 ? 'מקום אחד חסר השבוע' : `${missing} מקומות חסרים השבוע`), h('div', { class: 'muted' }, `${cells === 1 ? 'במשמרת אחת' : `ב-${cells} משמרות`} · ✨ השיבוץ האוטומטי ישלים`)), h('span', { class: 'sch-chev' }, '‹')) : null,
      !pubCur ? h('button', { class: 'sch-mgrw-row', onClick: () => { S.ws = cur; ctx.nav('schedule'); } },
        h('span', { class: 'sch-mgrw-ic warn' }, '!'),
        h('div', { class: 'grow' }, h('b', 'הסידור של השבוע עוד טיוטה'), h('div', { class: 'muted' }, 'העובדים לא רואים אותו עד הפרסום')), h('span', { class: 'sch-chev' }, '‹')) : null,
      goNext ? h('button', { class: 'btn gold block sch-mgrw-go', onClick: ev => { ev.stopPropagation(); S.ws = nextWs; navThen(ctx, 'schedule', () => openAuto(ctx, nextWs)); } }, '✨ לשבץ את שבוע הבא') : null));
  // something to do (holes, a draft week, next week ready to fill) stays above the home fold; a plain status waits below
  el.order = missing || !pubCur || goNext ? 36 : 44;
  return el;
}

function swapsCard(ctx) {
  const mgr = ctx.isManager();
  const me = ctx.me() || {};
  const today = ui.todayISO();
  const all = ctx.store.list('swaps').filter(s => swapAhead(ctx, s)).sort((a, b) => a.date.localeCompare(b.date));
  const pending = mgr ? all.filter(s => s.status === 'taken') : [];
  const open = all.filter(s => s.status === 'open' && s.fromEmp !== me.id && !inThatShift(ctx, s, me.id));
  if (!pending.length && !open.length) return null;
  const stop = fn => ev => { ev.stopPropagation(); fn(); };
  return h('div', { class: 'card m-schedule sch-swapw', onClick: () => ctx.nav('schedule/swaps') },
    h('div', { class: 'card-head' }, h('h3', '🔁 החלפות משמרת'), h('span', { class: 'badge' }, String(pending.length + open.length))),
    pending.slice(0, 3).map(sw => swapCard(ctx, sw, [h('button', { class: 'btn primary sm', onClick: stop(() => approveSwap(ctx, sw)) }, 'אישור ✓')], { compact: true })),
    open.slice(0, 3).map(sw => swapCard(ctx, sw, [h('button', { class: 'btn gold sm', onClick: stop(() => takeSwap(ctx, sw)) }, '🙋 אני אקח')], { compact: true })),
    pending.length + open.length > 6 ? h('div', { class: 'muted' }, 'ועוד…') : null);
}

function availNudge(ctx) {
  const me = ctx.me();
  if (!me || maxOf(me) === 0 || !getTypes(ctx).length) return null;
  const dow = ui.dayOfWeek(ui.todayISO());
  if (dow < 3) return null; // remind from Wednesday
  const nextWs = ui.addDays(ui.weekStart(), 7);
  if (isPub(ctx, nextWs) || (ctx.store.get('avail', `${nextWs}_${me.id}`) || {}).submittedAt) return null;
  return h('div', { class: 'card warn m-schedule sch-nudge', onClick: () => { S.availWs = nextWs; S.availFor = null; ctx.nav('schedule/avail'); } },
    h('span', { class: 'sch-nudge-e' }, '✋'),
    h('div', { class: 'grow' }, h('b', 'עוד לא הגשת אילוצים לשבוע הבא'), h('div', { class: 'muted' }, 'דקה אחת, וככה הסידור יוצא כמו שנוח לך')),
    h('button', { class: 'btn primary sm' }, 'להגשה'));
}

// ---------- exports ----------
// staff only see published weeks (a draft is still in the oven), managers see everything.
// shiftsOn(ctx, date, { publishedOnly: true }) hides drafts for managers too (team-facing screens).
export function shiftsOn(ctx, dateISO, { publishedOnly = false } = {}) {
  if (!dateISO) return [];
  const ws = ui.weekStart(dateISO);
  if (publishedOnly ? !isPub(ctx, ws) : !canSee(ctx, ws)) return [];
  const types = getTypes(ctx);
  const all = Object.fromEntries(ctx.employees().map(e => [e.id, e]));
  const list = ctx.store.list('assign').filter(a => a.date === dateISO);
  return types.map(st => ({
    shift: st,
    emps: list.filter(a => a.shiftId === st.id).map(a => all[a.empId]).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, 'he')),
  }));
}
export function myNextShift(ctx) {
  const me = ctx.me && ctx.me();
  if (!me) return null;
  const now = Date.now();
  const today = ui.todayISO();
  const from = ui.addDays(today, -1), to = ui.addDays(today, 28);
  const types = Object.fromEntries(getTypes(ctx).map(t => [t.id, t]));
  const seen = {};
  let best = null;
  for (const a of ctx.store.list('assign')) {
    if (a.empId !== me.id || a.date < from || a.date > to) continue;
    const st = types[a.shiftId];
    if (!st) continue;
    const ws = ui.weekStart(a.date);
    if (!(seen[ws] ??= canSee(ctx, ws))) continue;
    const [s, e] = interval(a.date, st);
    if (e <= now) continue;
    if (!best || s < best.start) best = { date: a.date, shift: st, start: s, end: e, live: s <= now, assignId: a.id };
  }
  return best;
}

// ---------- module ----------
const VIEWS = { week: viewWeek, avail: viewAvail, hours: viewHours, swaps: viewSwaps, types: viewTypes };

export default {
  id: ID,
  title: 'סידור עבודה',
  render(root, ctx) {
    ensureCss();
    root.classList.add('m-' + ID);
    if (!S.ws) { const t = bakeryToday(); S.ws = ui.weekStart(t); S.day = ui.dayOfWeek(t); }
    if (!S.view) S.view = localStorage.getItem('hg:sch:view') || (matchMedia('(min-width: 700px)').matches ? 'grid' : 'day');
    let tab = VIEWS[ctx.params[0]] ? ctx.params[0] : 'week';
    if (tab === 'types' && !ctx.isManager()) tab = 'week';
    const paint = () => {
      const body = h('div', { class: 'sch-body sch-tab-' + tab });
      mount(root, tabBar(ctx, tab), body);
      try { VIEWS[tab](body, ctx, repaint); } catch (e) {
        console.error(e);
        mount(body, card(h('h3', 'אופס, משהו לא נאפה כמו שצריך'), h('p', { class: 'muted' }, String((e && e.message) || e))));
      }
    };
    const repaint = () => { const y = window.scrollY; paint(); window.scrollTo(0, y); };
    const off = ui.live(ctx.store, COLS, root, paint);
    // keep "now" markers fresh during a shift
    const timer = setInterval(() => {
      if (tab !== 'week' || document.hidden || document.querySelector('.modal-back')) return;
      const a = document.activeElement;
      if (a && root.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) return;
      repaint();
    }, 60000);
    return () => { off(); clearInterval(timer); };
  },
  widgets(ctx) {
    try {
      if (!ctx.me()) return [];
      ensureCss();
      const out = [];
      const nx = myNextShift(ctx);
      if (nx && nx.start - Date.now() < 8 * 86400e3) out.push({ order: 12, el: nextShiftCard(ctx, nx) });
      const sw = swapsCard(ctx);
      if (sw) out.push({ order: 20, el: sw });
      const nudge = availNudge(ctx);
      if (nudge) out.push({ order: 24, el: nudge });
      const td = todayCard(ctx);
      if (td) out.push({ order: 30, el: td });
      if (ctx.isManager()) { const m = managerCard(ctx); if (m) out.push({ order: m.order || 40, el: m }); }
      return out;
    } catch (e) { console.error('schedule widgets', e); return []; }
  },
  quick() {
    return [{ emoji: '📅', label: 'הסידור שלי', run: ctx => {
      // this week still in the oven for staff? open on the week of my next shift instead of an empty screen
      let t = bakeryToday();
      if (!canSee(ctx, ui.weekStart(t))) { const nx = myNextShift(ctx); if (nx) t = nx.date; }
      S.ws = ui.weekStart(t); S.day = ui.dayOfWeek(t); S.view = 'day'; ctx.nav('schedule');
    } }];
  },
  badge(ctx) {
    try {
      if (!ctx.isManager()) return null;
      const today = ui.todayISO();
      const n = ctx.store.list('swaps').filter(s => liveSwap(s) && swapAhead(ctx, s)).length;
      return n || null;
    } catch { return null; }
  },
  shiftsOn,
  myNextShift,
  openAuto: (ctx, ws) => openAuto(ctx, ws || ui.weekStart()),
};

// ---------- styles ----------
function ensureCss() {
  if (document.getElementById('css-' + ID)) return;
  document.head.appendChild(h('style', { id: 'css-' + ID }, CSS));
}
const CSS = `
.m-schedule .sch-body{animation:schFade .22s ease}
@keyframes schFade{from{opacity:0;transform:translateY(4px)}}
.m-schedule .sch-wk{display:flex;align-items:center;gap:8px;margin:2px 0 12px}
.m-schedule .sch-wk-mid{flex:1;text-align:center;min-width:0}
.m-schedule .sch-wk-range{font:800 21px/1.15 var(--serif);color:var(--brown)}
.m-schedule .sch-wk-sub{display:flex;gap:8px;justify-content:center;align-items:center;margin-top:5px;font-size:13px;font-weight:700;color:var(--muted);min-height:24px}
.m-schedule .sch-today-chip{position:relative;min-height:28px;padding:0 10px;font-size:12.5px}
.m-schedule .sch-today-chip::after{content:'';position:absolute;inset:-7px -4px}
.m-schedule .sch-arrow{flex:none;width:44px;height:44px;border-radius:50%;border:1.5px solid var(--line-2);font:700 26px/1 var(--sans);color:var(--brown);display:flex;align-items:center;justify-content:center;background:var(--card);padding-bottom:3px;transition:transform .1s}
.m-schedule .sch-arrow:active{transform:scale(.9)}
.m-schedule .sch-actions{display:flex;gap:8px;margin-bottom:10px}
.m-schedule .sch-actions .btn{flex:1;padding:0 10px}
.m-schedule .sch-more{flex:none;width:44px;height:44px;border-radius:50%;border:1.5px solid var(--line-2);font:900 20px/1 var(--sans);color:var(--brown)}
.m-schedule .sch-banner{display:flex;align-items:center;gap:10px;padding:9px 13px;border-radius:12px;background:var(--line);color:var(--brown-2);font-weight:600;font-size:14px;margin-bottom:10px}
.m-schedule .sch-banner.warn{background:var(--warn-bg);color:var(--warn);justify-content:space-between}
.m-schedule .sch-banner.note{background:color-mix(in srgb,var(--gold) 16%,var(--card));color:var(--brown)}
.m-schedule .sch-banner.info{background:var(--info-bg);color:var(--info)}
.m-schedule .sch-banner .avatar{width:30px;height:30px;font-size:12px}
.m-schedule .sch-bar-row{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:4px 0 12px}
.m-schedule .sch-mine{display:flex;align-items:center;flex-wrap:wrap;gap:4px;font-size:14px;color:var(--brown-2);min-width:0}
.m-schedule .sch-mine-days{display:inline-flex;gap:4px;margin-inline-start:4px}
.m-schedule .sch-mine-d{display:inline-flex;align-items:center;gap:1px;padding:2px 6px;border-radius:8px;background:color-mix(in srgb,var(--gold) 18%,var(--card));font:700 12px/1.4 var(--sans);color:var(--brown)}
.m-schedule .sch-seg{display:inline-flex;flex:none;background:var(--line);border-radius:999px;padding:3px}
.m-schedule .sch-seg button{min-height:38px;padding:0 13px;border-radius:999px;font-weight:700;font-size:14px;color:var(--brown-2);transition:background .15s}
.m-schedule .sch-seg button.on{background:var(--card);color:var(--brown);box-shadow:0 1px 4px rgba(0,0,0,.12)}
.m-schedule .sch-seg-full{display:flex;margin-bottom:12px}.m-schedule .sch-seg-full button{flex:1;min-height:40px}
.m-schedule .sch-strip{display:grid;grid-template-columns:repeat(7,1fr);gap:5px;margin-bottom:12px}
.m-schedule .sch-day{position:relative;display:flex;flex-direction:column;align-items:center;gap:3px;padding:8px 0 12px;border-radius:14px;background:var(--card);border:1.5px solid var(--line);min-height:64px;color:var(--ink);transition:transform .12s,background .15s}
.m-schedule .sch-day:active{transform:scale(.93)}
.m-schedule .sch-day span{font-size:12px;font-weight:800;color:var(--muted)}
.m-schedule .sch-day b{font:800 19px/1 var(--sans);font-variant-numeric:tabular-nums}
.m-schedule .sch-day.past{opacity:.62}
.m-schedule .sch-day.today{border-color:var(--gold);box-shadow:0 0 0 2px color-mix(in srgb,var(--gold) 30%,transparent)}
.m-schedule .sch-day.on{background:var(--brown);border-color:var(--brown);color:var(--paper);opacity:1;box-shadow:0 6px 16px -8px rgba(60,30,10,.6)}
.m-schedule .sch-day.on span{color:inherit;opacity:.75}
.m-schedule .sch-day i{position:absolute;bottom:5px;width:6px;height:6px;border-radius:50%}
.m-schedule .sch-day i.bad{background:var(--bad)}.m-schedule .sch-day i.ok{background:var(--ok)}.m-schedule .sch-day i.me{background:var(--gold)}
.m-schedule .sch-dayview.in-next{animation:schInNext .26s cubic-bezier(.2,.8,.2,1)}
.m-schedule .sch-dayview.in-prev{animation:schInPrev .26s cubic-bezier(.2,.8,.2,1)}
@keyframes schInNext{from{opacity:0;transform:translateX(-26px)}}
@keyframes schInPrev{from{opacity:0;transform:translateX(26px)}}
.m-schedule .sch-day-title{display:flex;align-items:center;gap:8px;font:700 17px/1.2 var(--serif);color:var(--brown);margin:0 2px 10px}
.m-schedule .sch-shift{border-inline-start:5px solid var(--c);background:linear-gradient(90deg,var(--card) 55%,color-mix(in srgb,var(--c) 10%,var(--card)));cursor:pointer;transition:transform .1s,box-shadow .15s;padding:12px 14px}
.m-schedule .sch-shift:active{transform:scale(.985)}
.m-schedule .sch-shift.past{opacity:.6}
.m-schedule .sch-shift.off{opacity:.55}
.m-schedule .sch-shift.live{box-shadow:0 0 0 2px color-mix(in srgb,var(--ok) 45%,transparent),var(--shadow)}
.m-schedule .sch-shift.mine:not(.past){outline:1.5px solid color-mix(in srgb,var(--gold) 55%,transparent);outline-offset:-5px}
.m-schedule .sch-shift-top{display:flex;align-items:center;gap:12px}
.m-schedule .sch-emoji{flex:none;font-size:24px;width:46px;height:46px;border-radius:14px;display:flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--c) 17%,var(--card))}
.m-schedule .sch-shift-name{display:flex;align-items:center;flex-wrap:wrap;gap:8px;font:800 19px/1.15 var(--serif);color:var(--brown)}
.m-schedule .sch-shift-sub{margin-top:3px;font-size:14px}
.m-schedule .sch-hrs{font-weight:700;color:var(--brown-2);white-space:nowrap}
.m-schedule .tabs{gap:2px}.m-schedule .tabs .tab{flex:1 0 auto;justify-content:center;padding:0 8px;gap:4px;font-size:14.5px;min-height:40px}
.m-schedule .tabs .tab .badge{min-width:18px;height:18px;line-height:18px;font-size:11px;padding:0 5px}
.m-schedule .sch-hrs sup{font-size:10px;font-weight:800;color:var(--gold-d);margin-inline-start:1px}
.m-schedule .sch-need{flex:none;font:800 16px/1 var(--sans);padding:8px 12px;border-radius:999px;min-width:52px;text-align:center}
.m-schedule .sch-need.under{background:var(--bad-bg);color:var(--bad)}
.m-schedule .sch-need.full{background:var(--ok-bg);color:var(--ok)}
.m-schedule .sch-need.over{background:var(--info-bg);color:var(--info)}
.m-schedule .sch-need.done{background:var(--line);color:var(--muted)}
.m-schedule .sch-off{font-size:13px;font-weight:700}
.m-schedule .sch-mine-tag{font:800 11px/1 var(--sans);padding:4px 7px;border-radius:999px;background:var(--gold);color:#fff}
.m-schedule .sch-people{display:flex;flex-wrap:wrap;gap:6px;margin-top:11px}
.m-schedule .sch-chip{display:inline-flex;align-items:center;gap:6px;min-height:34px;padding-inline:3px 11px;border-radius:999px;background:var(--paper);border:1px solid var(--line);font-weight:700;font-size:14px;color:var(--ink)}
.m-schedule .sch-chip-n{max-width:10.5em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.m-schedule .sch-chip small{font-size:11px;color:var(--muted);font-weight:600}
.m-schedule .sch-chip.me{border-color:var(--gold);background:color-mix(in srgb,var(--gold) 20%,var(--card))}
.m-schedule .sch-chip.gone{opacity:.55;text-decoration:line-through}
.m-schedule .sch-chip.hole{background:transparent;border:1.5px dashed var(--line-2);color:var(--muted);font-weight:600}
.m-schedule .sch-hole-av{width:26px;height:26px;border-radius:50%;border:1.5px dashed var(--line-2);display:inline-flex;align-items:center;justify-content:center;font-weight:800}
.m-schedule .sch-chip-sw{font-size:12px}
.m-schedule .sch-chip.pop{animation:schPop .5s cubic-bezier(.2,.9,.3,1.5) both}
@keyframes schPop{0%{transform:scale(.2);opacity:0}60%{transform:scale(1.08)}}
.m-schedule .sch-live{display:inline-flex;align-items:center;gap:6px;font:800 12px/1 var(--sans);color:var(--ok)}
.m-schedule .sch-live::before{content:"";width:8px;height:8px;border-radius:50%;background:var(--ok);animation:schPing 1.6s infinite}
@keyframes schPing{0%{box-shadow:0 0 0 0 rgba(61,160,90,.6)}70%{box-shadow:0 0 0 8px rgba(61,160,90,0)}100%{box-shadow:0 0 0 0 rgba(61,160,90,0)}}
.m-schedule .sch-hint{display:flex;align-items:center;gap:12px}
.m-schedule .sch-hint-emoji{font-size:30px}
.m-schedule .sch-empty-acts{display:flex;flex-direction:column;gap:10px;align-items:center;max-width:360px;margin:6px auto 0}
.m-schedule .sch-oven{text-align:center;padding:26px 16px}
.m-schedule .sch-oven-emoji{font-size:50px;animation:schFlick 2.4s ease-in-out infinite}
@keyframes schFlick{50%{transform:scale(1.08) rotate(-3deg)}}
.m-schedule .sch-oven-acts{justify-content:center;margin-top:12px}
/* grid */
.m-schedule .sch-grid-wrap{overflow-x:auto;margin:0 -14px 12px;padding:0 14px 6px;-webkit-overflow-scrolling:touch}
.m-schedule .sch-grid{border-collapse:separate;border-spacing:4px;min-width:700px;width:100%;table-layout:fixed}
.m-schedule .sch-grid .sch-corner{width:104px}
.m-schedule .sch-grid th{font-weight:800;color:var(--brown-2);font-size:13px}
.m-schedule .sch-grid thead th{padding:4px 0}
.m-schedule .sch-grid thead th span{display:block;color:var(--muted);font-size:12px}
.m-schedule .sch-grid thead th b{font:800 17px/1 var(--sans)}
.m-schedule .sch-grid thead th.today b{display:inline-flex;width:30px;height:30px;border-radius:50%;background:var(--gold);color:#fff;align-items:center;justify-content:center}
.m-schedule .sch-corner,.m-schedule .sch-gst{position:sticky;inset-inline-start:0;z-index:2;background:var(--paper)}
.m-schedule .sch-gst{min-width:96px;text-align:start;padding:8px;border-radius:12px;border-inline-start:4px solid var(--c);background:color-mix(in srgb,var(--c) 12%,var(--paper))}
.m-schedule .sch-gst-n{font:800 15px/1.2 var(--serif);color:var(--brown);margin-bottom:3px}
.m-schedule .sch-gst .sch-hrs{font-size:11.5px}
.m-schedule .sch-grid td{vertical-align:top;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:6px 5px 5px;min-width:84px;cursor:pointer;transition:transform .1s}
.m-schedule .sch-grid td:active{transform:scale(.96)}
.m-schedule .sch-grid td.today{border-color:var(--gold)}
.m-schedule .sch-grid td.under{box-shadow:inset 0 -3px 0 var(--bad)}
.m-schedule .sch-grid td.full{box-shadow:inset 0 -3px 0 var(--ok)}
.m-schedule .sch-grid td.off{background:transparent;border-style:dashed}
.m-schedule .sch-grid td.past{opacity:.6}
.m-schedule .sch-gcell{display:flex;flex-direction:column;gap:3px;min-height:58px}
.m-schedule .sch-gname{display:block;padding:3px 7px;border-radius:8px;font:700 12.5px/1.25 var(--sans);color:var(--ink);background:color-mix(in srgb,var(--c) 16%,var(--card));border-inline-start:3px solid var(--c);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.m-schedule .sch-gname.me{outline:1.5px solid var(--gold)}
.m-schedule .sch-gname.gone{opacity:.5;text-decoration:line-through}
.m-schedule .sch-gone-tag{font-weight:600;color:var(--bad)}
.m-schedule .sch-gname.sw::after{content:" 🔁";font-size:10px}
.m-schedule .sch-gname.hole{background:transparent;border:1.5px dashed var(--line-2);color:var(--muted);text-align:center}
.m-schedule .sch-gneed{margin-top:auto;font:800 11px/1 var(--sans);color:var(--muted);text-align:end;padding-top:3px}
.m-schedule td.under .sch-gneed{color:var(--bad)}.m-schedule td.full .sch-gneed{color:var(--ok)}
/* picker */
.m-schedule.sch-picker .sch-pk-head,.m-schedule .sch-pk-head{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:4px 0 10px;border-bottom:1px solid var(--line);margin-bottom:4px}
.m-schedule .sch-pk-hrs{font-size:15px;flex:1;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.m-schedule .sch-pk-need{display:flex;align-items:center;gap:8px}
.m-schedule .sch-segbar{display:flex;gap:3px}
.m-schedule .sch-segbar i{width:16px;height:8px;border-radius:4px;background:var(--line-2)}
.m-schedule .sch-segbar i.f{background:var(--ok)}.m-schedule .sch-segbar i.x{background:var(--info)}
.m-schedule .sch-pk-sec{font:800 12px/1 var(--sans);letter-spacing:.5px;color:var(--muted);margin:14px 2px 2px}
.m-schedule .sch-cand{display:flex;align-items:center;gap:12px;width:100%;padding:10px 4px;border-bottom:1px dashed var(--line);min-height:62px;text-align:start;border-radius:10px;transition:background .15s}
.m-schedule .sch-cand:active{background:var(--line)}
.m-schedule .sch-cand.on{background:color-mix(in srgb,var(--ok) 10%,transparent)}
.m-schedule .sch-cand.blocked .avatar{filter:grayscale(.6);opacity:.75}
.m-schedule .sch-cand-sub{display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:13px;margin-top:2px}
.m-schedule .sch-nosub{font-size:12px;color:var(--muted);font-style:italic}
.m-schedule .sch-issue{font-size:12.5px;color:var(--warn);font-weight:600;margin-top:2px}
.m-schedule .sch-jobs,.m-schedule .sch-you{font-weight:500;color:var(--muted)}
.m-schedule .sch-tg{flex:none;width:34px;height:34px;border-radius:50%;border:2px solid var(--line-2);display:flex;align-items:center;justify-content:center;font:800 18px/1 var(--sans);color:var(--muted);transition:.15s}
.m-schedule .sch-cand.on .sch-tg{background:var(--ok);border-color:var(--ok);color:#fff;animation:schPop .3s}
.m-schedule .sch-pk-foot{margin-top:14px}
.m-schedule .sch-swap-box{margin-top:14px;display:flex;flex-direction:column;gap:8px}
/* auto */
.m-schedule .sch-auto-hero{margin-bottom:14px}
.m-schedule .sch-auto-big{font:800 20px/1.3 var(--serif);color:var(--brown);margin-bottom:10px}
.m-schedule .sch-auto-miss{color:var(--bad)}.m-schedule .sch-auto-ok{color:var(--ok)}
.m-schedule .sch-warnline{color:var(--bad);font-weight:700;font-size:14px;margin:-4px 0 10px}
.m-schedule .sch-warnline.soft{color:var(--brown-2);font-weight:600}
.m-schedule .sch-diff{display:flex;flex-direction:column;gap:10px;margin-bottom:16px}
.m-schedule .sch-diff-day{background:var(--paper);border-radius:12px;padding:8px 10px}
.m-schedule .sch-diff-dh{font:700 15px/1.2 var(--serif);color:var(--brown);margin-bottom:6px}
.m-schedule .sch-diff-row{display:flex;gap:8px;align-items:flex-start;padding:4px 0;border-top:1px dashed var(--line)}
.m-schedule .sch-diff-st{flex:none;width:66px;font-weight:700;font-size:13.5px;color:var(--brown-2);padding-top:3px}
.m-schedule .sch-diff-ppl{display:flex;flex-wrap:wrap;gap:5px}
.m-schedule .sch-tag{display:inline-block;padding:3px 9px;border-radius:999px;font:700 13px/1.35 var(--sans);animation:schPop .35s both}
.m-schedule .sch-tag.add{background:var(--ok-bg);color:var(--ok)}
.m-schedule .sch-tag.rem{background:var(--line);color:var(--muted);text-decoration:line-through}
.m-schedule .sch-tag.miss{background:var(--bad-bg);color:var(--bad)}
.m-schedule .sch-load{background:var(--paper);border-radius:12px;padding:10px 12px}
.m-schedule .sch-load-t{font-weight:800;color:var(--brown);margin-bottom:8px}
.m-schedule .sch-load-row{display:grid;grid-template-columns:62px 1fr 96px;align-items:center;gap:8px;padding:3px 0;font-size:13.5px}
.m-schedule .sch-load-n{font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.m-schedule .sch-load-v{font-size:12px;color:var(--muted);text-align:end}
.m-schedule .sch-bar{position:relative;height:9px;border-radius:5px;background:var(--line);overflow:visible;margin-top:5px}
.m-schedule .sch-load .sch-bar{margin:0}
.m-schedule .sch-bar>i{position:absolute;inset-block:0;inset-inline-start:0;border-radius:inherit;background:linear-gradient(90deg,var(--gold),var(--gold-d));transition:width .4s}
.m-schedule .sch-bar>b{position:absolute;top:-3px;bottom:-3px;width:2px;background:var(--brown-2);opacity:.45;border-radius:1px}
.m-schedule .sch-auto-more{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:12px;font-size:13.5px}
.m-schedule .sch-auto-foot{font-size:12.5px;margin-top:12px}
/* publish */
.m-schedule .sch-pub-warn{margin-bottom:12px;font-weight:600;font-size:14px;padding:10px 12px}
.m-schedule .sch-wa-k{font:700 13px/1 var(--sans);color:var(--brown-2);margin:14px 0 6px}
.m-schedule .sch-wa{white-space:pre-wrap;font:500 14px/1.5 var(--sans);background:#e7ffdb;color:#1b2a17;border-radius:4px 14px 14px 14px;padding:10px 12px;box-shadow:0 1px 1px rgba(0,0,0,.12);max-height:38vh;overflow:auto}
@media (prefers-color-scheme:dark){.m-schedule .sch-wa{background:#144d37;color:#e8f5e4}}
/* constraints */
.m-schedule .sch-av-stat{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.m-schedule .sch-av-help{font-size:13px;margin:-2px 0 10px}
.m-schedule .sch-av{display:grid;grid-template-columns:56px repeat(var(--n),minmax(0,1fr));gap:6px}
.m-schedule .sch-av-h{text-align:center;padding:4px 2px 6px;border-bottom:3px solid var(--c);display:flex;flex-direction:column;align-items:center;gap:1px}
.m-schedule .sch-av-h b{font:800 14px/1.1 var(--serif);color:var(--brown)}
.m-schedule .sch-av-h .sch-hrs{font-size:10.5px}
.m-schedule .sch-av-day{display:flex;flex-direction:column;align-items:center;justify-content:center;border-radius:12px;background:var(--paper);min-height:54px;color:var(--brown)}
.m-schedule .sch-av-day b{font:800 16px/1 var(--sans)}
.m-schedule .sch-av-day small{font-size:11px;color:var(--muted);margin-top:3px}
.m-schedule .sch-av-cell{min-height:54px;border-radius:12px;border:1.5px solid var(--line);background:var(--card);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;transition:transform .1s,background .15s,border-color .15s}
.m-schedule .sch-av-cell:active{transform:scale(.92)}
.m-schedule .sch-av-e{font-size:18px;line-height:1}
.m-schedule .sch-av-cell small{font-size:11px;font-weight:700;color:var(--muted)}
.m-schedule .sch-av-cell:not(.no):not(.prefer) .sch-av-e{opacity:.35}
.m-schedule .sch-av-cell.no{background:var(--bad-bg);border-color:color-mix(in srgb,var(--bad) 45%,transparent)}
.m-schedule .sch-av-cell.no small{color:var(--bad)}
.m-schedule .sch-av-cell.prefer{background:var(--ok-bg);border-color:color-mix(in srgb,var(--ok) 45%,transparent)}
.m-schedule .sch-av-cell.prefer small{color:var(--ok)}
.m-schedule .sch-av-cell.tap .sch-av-e{animation:schPop .3s}
.m-schedule .sch-av-cell.past,.m-schedule .sch-av-day.past{opacity:.4;cursor:default}
.m-schedule .sch-av-cell.past:active{transform:none}
.m-schedule .sch-av-note{margin:14px 0 12px}
.m-schedule .sch-subs-head{margin-bottom:6px}
.m-schedule .sch-sub-li{gap:8px}
.m-schedule .sch-sub-who{display:flex;align-items:center;gap:12px;flex:1;min-width:0;text-align:start;min-height:44px}
.m-schedule .sch-swap-note{font-size:13px;color:var(--brown-2);font-style:italic;margin-top:2px;overflow:hidden;text-overflow:ellipsis}
/* hours */
.m-schedule .sch-hours-top{display:flex;justify-content:center;margin-bottom:10px}
.m-schedule .sch-kpis{margin-bottom:12px}
.m-schedule .sch-kpis .kpi{background:var(--card);border:1px solid var(--line)}
.m-schedule .sch-h-li .li-main{display:flex;flex-direction:column}
.m-schedule .sch-h-val{text-align:center;min-width:54px}
.m-schedule .sch-h-val b{display:block;font:900 22px/1 var(--serif);color:var(--brown)}
.m-schedule .sch-h-val small{font-size:11px;color:var(--muted);font-weight:700}
.m-schedule .sch-h-draft{margin:2px 0 8px;font-size:13px}
/* swaps */
.m-schedule .sch-swap{display:flex;align-items:center;gap:12px;background:var(--card);border:1px solid var(--line);border-inline-start:4px solid var(--c);border-radius:14px;padding:10px 12px;margin-bottom:8px;box-shadow:var(--shadow)}
.m-schedule .sch-swap .sch-emoji{width:40px;height:40px;font-size:20px;border-radius:12px}
.m-schedule .sch-swap .li-sub{display:flex;flex-wrap:wrap;gap:2px 10px;align-items:center}
.m-schedule .sch-swap .li-main{min-width:0}
.m-schedule .sch-swap-acts{display:flex;flex-direction:column;gap:6px;align-items:stretch;flex:none}
.m-schedule .sch-swap.compact{box-shadow:none;background:var(--paper);padding:8px 10px}
.m-schedule .sch-swap-help{text-align:center;font-size:13.5px;margin:10px 0}
.m-schedule .sch-hist{margin:10px 0 20px}
.m-schedule .sch-hist summary{cursor:pointer;font-weight:700;color:var(--brown-2);padding:10px 2px;min-height:40px}
/* types */
.m-schedule .sch-types-help{font-size:13.5px;margin:0 2px 10px}
.m-schedule .sch-type{border-inline-start:5px solid var(--c)}
.m-schedule .sch-type-ord{display:flex;flex-direction:column;gap:2px}
.m-schedule .sch-type-ord .icon-btn{width:42px;height:40px;font-size:13px}
.m-schedule .sch-type-ord .icon-btn:disabled{opacity:.25}
.m-schedule .sch-type-need{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin:12px 0 8px}
.m-schedule .sch-type-nd{text-align:center;background:color-mix(in srgb,var(--c) 12%,var(--paper));border-radius:9px;padding:5px 0}
.m-schedule .sch-type-nd span{display:block;font-size:11px;color:var(--muted);font-weight:700}
.m-schedule .sch-type-nd b{font:800 16px/1.1 var(--sans);color:var(--brown)}
.m-schedule .sch-type-nd.zero{opacity:.45}
.m-schedule .sch-type-jobs{margin-bottom:8px}
.m-schedule .sch-type-jobs .chip{min-height:26px;font-size:12px}
.m-schedule .sch-type-edit{width:100%}
.m-schedule .sch-swatches{display:flex;flex-wrap:wrap;gap:8px}
.m-schedule .sch-sw{width:36px;height:36px;border-radius:50%;background:var(--c);border:3px solid var(--card);box-shadow:0 0 0 1.5px var(--line-2);transition:transform .1s}
.m-schedule .sch-sw.on{box-shadow:0 0 0 3px var(--brown);transform:scale(1.08)}
.m-schedule .sch-need-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:5px}
.m-schedule .sch-need-cell{display:flex;flex-direction:column;align-items:center;gap:3px;font-weight:800;font-size:12px;color:var(--muted)}
.m-schedule .sch-need-in{min-height:44px;padding:6px 0;text-align:center;font-weight:800;font-size:17px}
.m-schedule .sch-type-form .form{margin-bottom:12px}
.m-schedule.sch-type-form>.field{margin-bottom:12px}
.m-schedule .sch-menu-li{width:100%;text-align:start}
/* widgets */
.m-schedule.sch-next{--c:#b07a2a;cursor:pointer;border-color:color-mix(in srgb,var(--c) 40%,var(--line));background:linear-gradient(135deg,color-mix(in srgb,var(--c) 22%,var(--card)),var(--card) 70%);overflow:hidden}
.m-schedule.sch-next::after{content:"";position:absolute;inset-inline-start:-40px;bottom:-60px;width:160px;height:160px;border-radius:50%;background:radial-gradient(circle,color-mix(in srgb,var(--c) 18%,transparent),transparent 70%);pointer-events:none}
.m-schedule .sch-next-k{display:flex;align-items:center;gap:8px;font:800 12.5px/1 var(--sans);letter-spacing:.4px;color:var(--brown-2);margin-bottom:10px}
.m-schedule .sch-next-row{display:flex;align-items:center;gap:12px}
.m-schedule .sch-next-emoji{font-size:40px;line-height:1;filter:drop-shadow(0 4px 6px rgba(90,52,23,.25))}
.m-schedule .sch-next-when{font:900 25px/1.1 var(--serif);color:var(--brown)}
.m-schedule .sch-next-sub{margin-top:4px;font-size:14px;color:var(--brown-2);font-weight:600}
.m-schedule .sch-count{flex:none;font:800 13.5px/1.2 var(--sans);letter-spacing:0;color:var(--gold-d);background:color-mix(in srgb,var(--gold) 18%,var(--card));padding:6px 11px;border-radius:999px}
.m-schedule.sch-next.live .sch-count{color:var(--ok);background:var(--ok-bg)}
.m-schedule .sch-next-co{display:flex;align-items:center;gap:10px;margin-top:12px;padding-top:10px;border-top:1px dashed var(--line-2);font-size:14px;position:relative;z-index:1}
.m-schedule .sch-stack{display:inline-flex}
.m-schedule .sch-stack .avatar{width:30px;height:30px;font-size:12px;box-shadow:0 0 0 2px var(--card)}
.m-schedule .sch-stack .avatar+.avatar{margin-inline-start:-9px}
.m-schedule.sch-todayw{cursor:pointer}
.m-schedule .sch-tw-row{position:relative;display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:12px;border-inline-start:4px solid var(--c);background:color-mix(in srgb,var(--c) 8%,var(--card));margin-top:6px}
.m-schedule .sch-tw-row.live{background:color-mix(in srgb,var(--ok) 12%,var(--card));box-shadow:inset 0 0 0 1.5px color-mix(in srgb,var(--ok) 40%,transparent)}
.m-schedule .sch-tw-row.past{opacity:.55}
.m-schedule .sch-tw-st{display:flex;align-items:center;gap:8px;width:110px;flex:none;min-width:0}
.m-schedule .sch-tw-st>div{min-width:0}
.m-schedule .sch-tw-st b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:800 15px/1.1 var(--serif);color:var(--brown)}
.m-schedule .sch-tw-e{font-size:20px}
.m-schedule .sch-tw-h{font-size:11.5px}
.m-schedule .sch-tw-ppl{display:flex;flex-wrap:wrap;gap:4px 8px;flex:1;min-width:0}
.m-schedule .sch-tw-p{display:inline-flex;align-items:center;gap:4px;font-weight:700;font-size:13.5px}
.m-schedule .sch-tw-p.me{color:var(--gold-d)}
.m-schedule .sch-tw-p .avatar{width:22px;height:22px;font-size:9.5px}
.m-schedule .sch-tw-none{font-weight:700;font-size:13.5px;color:var(--bad)}
.m-schedule .sch-tw-live{position:absolute;top:8px;inset-inline-end:8px}
.m-schedule .sch-mgrw-rows{display:flex;flex-direction:column;gap:6px}
.m-schedule .sch-mgrw-row{display:flex;align-items:center;gap:12px;padding:8px;border-radius:12px;background:var(--paper);text-align:start;width:100%;min-height:56px}
.m-schedule .sch-mgrw-ic{flex:none;width:48px;height:48px;border-radius:50%;display:flex;align-items:center;justify-content:center;font:900 20px/1 var(--serif);color:#fff}
.m-schedule .sch-mgrw-ic.bad{background:var(--bad)}.m-schedule .sch-mgrw-ic.warn{background:var(--warn)}
.m-schedule .sch-chev{color:var(--muted);font-size:22px;padding:0 4px}
.m-schedule .sch-mgrw-go{margin-top:4px}
.m-schedule.sch-swapw{cursor:pointer}
.m-schedule.sch-nudge{display:flex;align-items:center;gap:12px;cursor:pointer}
.m-schedule .sch-nudge-e{font-size:30px;animation:schWave 2s ease-in-out infinite;transform-origin:70% 80%}
@keyframes schWave{0%,60%,100%{transform:rotate(0)}10%,30%{transform:rotate(14deg)}20%,40%{transform:rotate(-8deg)}}
@media (min-width:700px){.m-schedule .sch-actions .btn{flex:none;padding:0 20px}.m-schedule .sch-grid-wrap{margin:0 0 12px;padding:0 0 6px}}
@media (min-width:1000px){.m-schedule.view{max-width:1180px}.m-schedule .sch-tab-week>.sch-daywrap,.m-schedule .sch-tab-avail,.m-schedule .sch-tab-hours,.m-schedule .sch-tab-swaps,.m-schedule .sch-tab-types{max-width:760px;margin-inline:auto}}
@media print{.m-schedule .sch-actions,.m-schedule .sch-arrow,.m-schedule .sch-seg,.m-schedule .sch-banner,.m-schedule .sch-hint,.m-schedule .sch-mine{display:none!important}.m-schedule .sch-grid-wrap{overflow:visible;margin:0}.m-schedule .sch-grid{min-width:0}.m-schedule .sch-grid td,.m-schedule .sch-gst{border:1px solid #999}}
@media (prefers-reduced-motion:reduce){.m-schedule *{animation:none!important;transition:none!important}}
`;
