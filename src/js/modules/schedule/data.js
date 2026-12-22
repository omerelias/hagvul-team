// What the schedule knows: shift types, who works when, who can work when, and how it is written down.
// Collections: shiftTypes, assign, avail, weeks, swaps (docs/ARCHITECTURE.md).
import * as ui from '../../ui/index.js';
import { at, durH, fmtH, interval, toMin, weekDays } from './time.js';

export { at };

export const REST_H = 8;          // minimum rest between two shifts
const MAX_DEFAULT = 6;     // shifts a week when the employee has no maxShifts

export const PALETTE = ['#b07a2a', '#3f6a75', '#4e5a8a', '#8a3b52', '#6b7a3a', '#a2542c', '#2f7a5a', '#8f6a24', '#7a4a22', '#5a3417'];

// view state survives re-renders and tab switches
export const S = { ws: null, day: 0, view: null, swipe: 0, gridX: null, availWs: null, availFor: null, drafts: new Map(), hMode: 'week', hAnchor: null, recent: new Map() };

export function getTypes(ctx) {
  return ctx.store.list('shiftTypes').filter(t => t.name && t.start && t.end)
    .sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || toMin(a.start) - toMin(b.start));
}
// every shift type ever made (deleted ones too): old assignments keep their hours
export function typesEver(ctx) {
  const out = {};
  for (const t of ctx.store.list('shiftTypes', { includeDeleted: true })) if (t.start && t.end) out[t.id] = { ...t, name: t.name || 'משמרת' };
  for (const t of ctx.store.list('shiftTypes')) out[t.id] = t;
  return out;
}
export const needOf = (st, date) => Math.max(0, Math.round(Number((st.need || [])[ui.dayOfWeek(date)]) || 0));
export const maxOf = e => { const v = e && e.maxShifts; if (v === '' || v == null) return MAX_DEFAULT; const n = Number(String(v).replace(',', '.')); return isNaN(n) ? MAX_DEFAULT : Math.max(0, Math.floor(n)); };
export const assignKey = (date, shiftId, empId) => `${date}_${shiftId}_${empId}`;
export const weekDoc = (ctx, ws) => ctx.store.get('weeks', ws);
export const isPub = (ctx, ws) => !!(weekDoc(ctx, ws) || {}).published;
export const canSee = (ctx, ws) => ctx.isManager() || isPub(ctx, ws);
export const liveSwap = s => s.status === 'open' || s.status === 'taken';
// a swap is still relevant while its shift has not ended
export function swapAhead(ctx, s) {
  const st = ctx.store.get('shiftTypes', s.shiftId);
  return st ? interval(s.date, st)[1] > Date.now() : s.date >= ui.todayISO();
}

export function buildData(ctx, ws) {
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
export function evalCand(D, e, date, st) {
  const mine = D.byEmp[e.id] || [];
  const assigned = mine.some(a => a.date === date && a.shiftId === st.id);
  const others = mine.filter(a => !(a.date === date && a.shiftId === st.id));
  const weekMine = others.filter(a => a.date >= D.ws && a.date <= D.days[6]);
  const hours = weekMine.reduce((s, a) => s + durH(at(D.tById[a.shiftId], a.date)), 0) + (assigned ? durH(st) : 0);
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

export function assign(ctx, date, st, e) {
  const id = assignKey(date, st.id, e.id);
  const doc = { id, date, shiftId: st.id, empId: e.id };
  const job = st.jobs && st.jobs.length ? (e.jobs || []).find(j => st.jobs.includes(j)) : null;
  if (job) doc.job = job;
  ctx.store.put('assign', doc);
  S.recent.set(id, Date.now());
  return doc;
}
// takes a person out of a shift and closes the swap request that hung on it. Returns what reassign() needs to undo it.
export function unassign(ctx, a) {
  const swaps = ctx.store.list('swaps').filter(sw => sw.assignId === a.id && liveSwap(sw));
  ctx.store.remove('assign', a.id);
  for (const sw of swaps) ctx.store.update('swaps', sw.id, { status: 'cancelled' });
  return { a, swaps };
}
export function reassign(ctx, { a, swaps }) {
  ctx.store.put('assign', a);
  for (const sw of swaps) if ((ctx.store.get('swaps', sw.id) || {}).status === 'cancelled') ctx.store.update('swaps', sw.id, { status: sw.status });
}
export function hash(list) {
  let x = 0;
  for (const c of list.join()) x = (x * 31 + c.charCodeAt(0)) >>> 0;
  return `${list.length}-${x.toString(36)}`;
}

// ---------- who knows what about a published week ----------
// weeks.pub = {at, who: {empId: mark}} = everyone's shifts as they were at publishing (at = publishedAt of then).
// weeks.told_<empId> = `<mark>~<publishedAt of then>~<note>` = the last personal message (a field each, so two managers can share the work).
// All of it compares what was written down with what is, so the clocks of the phone and the server don't matter.

// everybody's week, in order: {empId: [{a, st}]}, with the hours of that day; also shifts of a kind that was deleted since
export function weekShifts(ctx, ws) {
  const end = ui.addDays(ws, 6), types = typesEver(ctx), out = {};
  for (const a of ctx.store.list('assign')) if (a.date >= ws && a.date <= end && types[a.shiftId]) (out[a.empId] ||= []).push({ a, st: at(types[a.shiftId], a.date) });
  for (const id in out) out[id].sort((x, y) => x.a.date.localeCompare(y.a.date) || toMin(x.st.start) - toMin(y.st.start));
  return out;
}
export const markOf = list => (list && list.length ? hash(list.map(({ a, st }) => `${a.date}|${a.shiftId}|${st.start}-${st.end}`)) : 'none');
const noteMark = wk => (wk.note ? hash([wk.note]) : '');
function knows(wk, id) {
  const [mark, on, note] = String(wk['told_' + id] || '').split('~');
  const pub = wk.pub && wk.pub.at === wk.publishedAt ? wk.pub.who || {} : null; // not equal: published by an app from before this existed
  const told = mark ? { mark, on, note } : null, seen = pub ? pub[id] || 'none' : null;
  return { told, pub: seen, last: told && told.on === wk.publishedAt ? told.mark : seen }; // last = the newest word they had
}
// 'told' (got a message, still right) | 'note' (the note is newer) | 'changed' (knows something else) | 'new' (no message yet)
export function toldState(wk, id, mark) {
  const { told, pub } = knows(wk, id);
  if (told && told.mark === mark && (told.on === wk.publishedAt || pub === mark)) return wk.note && told.note !== noteMark(wk) ? 'note' : 'told';
  return told || (pub && pub !== mark) ? 'changed' : 'new';
}
export function markTold(ctx, ws, id, mark) {
  const wk = weekDoc(ctx, ws) || {};
  ctx.store.update('weeks', ws, { ['told_' + id]: `${mark}~${wk.publishedAt || ''}~${noteMark(wk)}` });
}
// Is there anyone whose shifts are not the ones they heard about?
const idsMark = (ctx, ws) => hash(ctx.store.list('assign').filter(a => a.date >= ws && a.date <= ui.addDays(ws, 6)).map(a => a.id).sort());
export function changedSince(ctx, ws) {
  const wk = weekDoc(ctx, ws) || {}, end = ui.addDays(ws, 6);
  if (!wk.published || end < ui.todayISO()) return false; // a week that is over: nobody needs an update
  if (wk.pub && wk.pub.at === wk.publishedAt) {
    const all = weekShifts(ctx, ws);
    return ctx.employees().some(e => knows(wk, e.id).last !== markOf(all[e.id]));
  }
  // published before `pub` existed
  if (wk.sent) return wk.sent !== idsMark(ctx, ws);
  return !!wk.publishedAt && ctx.store.list('assign', { includeDeleted: true }).some(a => a.date >= ws && a.date <= end && a._at > wk.publishedAt);
}
// personal = published by the first personal message: whoever already heard something else still has to be told
export function markPublished(ctx, ws, extra, { personal = false } = {}) {
  const wk = weekDoc(ctx, ws) || {}, all = weekShifts(ctx, ws), now = new Date().toISOString(), who = {};
  for (const e of ctx.employees()) {
    who[e.id] = (personal && knows(wk, e.id).last) || markOf(all[e.id]);
  }
  ctx.store.put('weeks', { ...wk, id: ws, published: true, publishedAt: now, publishedBy: (ctx.me() || {}).name || '', sent: idsMark(ctx, ws), pub: { at: now, who }, ...extra });
}
