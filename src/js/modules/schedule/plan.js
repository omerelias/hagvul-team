// The automatic scheduler: pure arithmetic. Reads the week, returns what it would add and remove; writes nothing.
import * as ui from '../../ui/index.js';
import { REST_H, assignKey, buildData, maxOf, needOf } from './data.js';
import { at, durH, interval, upcoming } from './time.js';

const PREF_W = 0.12;       // how much a 'prefer' mark is worth vs. balanced load
const CONT_W = 0.015;      // tiny bonus for keeping the same shift through the week

// Deterministic greedy (most constrained slot first, cheapest person by load²) + a repair pass
// for slots nobody could take + up to 3 balancing passes. Hard rules: 'no' marks, one shift a
// day, maxShifts, 8h rest, required jobs. Soft: 'prefer', balanced load, same shift all week.
export function plan(ctx, ws, rebuild) {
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
  const mk = (date, shiftId, isNew) => { const st = at(D.tById[shiftId], date); const [s, e] = interval(date, st); return { date, shiftId, s, e, h: durH(st), isNew, inWeek: date >= ws && date <= D.days[6] }; };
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
