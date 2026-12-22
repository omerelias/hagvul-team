// Who knows what about a week. The app never says "everybody knows" when somebody doesn't.
//
// What a person knows is written as a mark: their shifts in one short text, "1sht-morning@06:00-14:00,3sht-night@22:00-03:00"
// (weekday, kind, hours; 'none' = no shifts). Three places hold marks, and the newest one counts:
//   weeks.pub = {at, note, who: {empId: mark}}   at publishing. '+' before the mark = they were really told (the group got it, or
//                                                 they had heard before); without it, it is only what the app showed then
//   weeks.told_<empId> = "mark~time~note"         a personal message the manager says was sent (a field each: two managers share the work)
//   avail.<week>_<empId>.seen = "mark~time~note"  the person pressed "got it" (their own document: staff can't write to weeks)
import * as ui from '../../ui/index.js';
import { isPub, typesEver, weekDoc } from './data.js';
import { at, durH, interval, toMin } from './time.js';

export const noteMark = t => { let x = 0; for (const c of String(t || '')) x = (x * 31 + c.charCodeAt(0)) >>> 0; return t ? x.toString(36) : ''; };

// everybody's week, in order: {empId: [{a, st}]}, st with the hours of that day; also shifts of a kind that was deleted since
export function weekShifts(ctx, ws) {
  const end = ui.addDays(ws, 6), types = typesEver(ctx), out = {};
  for (const a of ctx.store.list('assign')) if (a.date >= ws && a.date <= end && types[a.shiftId]) (out[a.empId] ||= []).push({ a, st: at(types[a.shiftId], a.date) });
  for (const id in out) out[id].sort((x, y) => x.a.date.localeCompare(y.a.date) || toMin(x.st.start) - toMin(y.st.start));
  return out;
}
export const hoursOf = list => list.reduce((s, x) => s + durH(x.st), 0);
export const markOf = list => (list && list.length ? list.map(({ a, st }) => `${ui.dayOfWeek(a.date)}${a.shiftId}@${st.start}-${st.end}`).join(',') : 'none');
const parse = mark => (mark && mark !== 'none' ? mark.split(',').map(t => /^(\d)(.+)@(\d\d:\d\d)-(\d\d:\d\d)$/.exec(t)).filter(Boolean).map(m => ({ key: m[1] + m[2], d: +m[1], shiftId: m[2], start: m[3], end: m[4] })) : []);

// What is different from what they know, only for shifts that are not over:
// {added: [{date, st}], gone: [{date, st}], moved: [{date, st, was: {start, end}}], any}
export function diffOf(ctx, ws, mark, list) {
  const types = typesEver(ctx), now = Date.now(), old = new Map(parse(mark).map(x => [x.key, x]));
  const ahead = (date, st) => interval(date, st)[1] > now;
  const added = [], moved = [], gone = [];
  for (const { a, st } of list) {
    const k = ui.dayOfWeek(a.date) + a.shiftId, was = old.get(k);
    old.delete(k);
    if (!ahead(a.date, st)) continue;
    if (!was) added.push({ date: a.date, st });
    else if (was.start !== st.start || was.end !== st.end) moved.push({ date: a.date, st, was: { start: was.start, end: was.end } });
  }
  for (const x of old.values()) {
    const date = ui.addDays(ws, x.d), t = { ...(types[x.shiftId] || { id: x.shiftId, name: 'משמרת' }), start: x.start, end: x.end };
    if (interval(date, { start: x.start, end: x.end })[1] > now) gone.push({ date, st: t });
  }
  return { added, gone, moved, any: !!(added.length || gone.length || moved.length) };
}

const unpack = (s, by) => { const [mark, time, note] = String(s || '').split('~'); return mark ? { by, mark, at: time || '', note: note || '', heard: true } : null; };
// Marks from before the shifts were spelled out were a hash of them ("2-1x9k3f"). One that still fits the shifts of today is worth
// the same as a mark; one that doesn't says nothing about what changed, so it doesn't count.
const oldMark = list => { let x = 0; for (const c of list.map(({ a, st }) => `${a.date}|${a.shiftId}|${st.start}-${st.end}`).join()) x = (x * 31 + c.charCodeAt(0)) >>> 0; return `${list.length}-${x.toString(36)}`; };
const modern = (k, list) => (!/^\d+-[0-9a-z]+$/.test(k.mark) ? k : k.mark === oldMark(list) ? { ...k, mark: markOf(list), note: k.note.replace(/^1-/, '') } : null);
// the newest thing this person knows, or null: {by: 'pub'|'told'|'seen', mark, at, note, heard}
export function known(ctx, ws, id, list = weekShifts(ctx, ws)[id] || []) {
  const wk = weekDoc(ctx, ws) || {}, p = wk.pub && (wk.pub.who || {})[id];
  const all = [
    p ? { by: 'pub', mark: p.replace(/^\+/, ''), at: wk.pub.at || '', note: wk.pub.note || '', heard: p[0] === '+' } : null,
    unpack(wk['told_' + id], 'told'),
    unpack((ctx.store.get('avail', `${ws}_${id}`) || {}).seen, 'seen'),
  ].map(k => k && modern(k, list)).filter(Boolean);
  return all.sort((a, b) => a.at.localeCompare(b.at)).pop() || null;
}

// How one person stands. state:
//   'new'      has shifts, nobody told them yet          'changed'  knows something else (see diff)
//   'note'     right, but the week's note is newer       'told' | 'group'  got a message | the group got it
//   'seen'     pressed "got it" on exactly this          'none'     nothing to say: no shifts, or all of them are over
export function standing(ctx, ws, e, list) {
  const wk = weekDoc(ctx, ws) || {}, mark = markOf(list), k = known(ctx, ws, e.id, list);
  const diff = k ? diffOf(ctx, ws, k.mark, list) : { added: [], gone: [], moved: [], any: false };
  let state;
  if (diff.any) state = 'changed';
  else if (!list.length) state = 'none';
  else if ((!k || !k.heard) && !list.some(({ a, st }) => interval(a.date, st)[1] > Date.now())) state = 'none'; // all of it is over
  else if (!k || !k.heard) state = 'new';
  else if (wk.note && k.note !== noteMark(wk.note)) state = 'note';
  else if (k.by === 'seen') state = 'seen';
  else state = k.by === 'told' || unpack(wk['told_' + e.id], 'told') ? 'told' : 'group';
  return { e, list, mark, state, diff, known: k, waiting: state === 'new' || state === 'changed' || state === 'note' };
}
// The whole week at a glance. rows = everybody with something to hear or to know, without the one who is looking.
// {published, rows, waiting, changed, fresh, heard, total, over}
export function weekStatus(ctx, ws) {
  const all = weekShifts(ctx, ws), me = (ctx.me() || {}).id;
  const over = !Object.values(all).flat().some(({ a, st }) => interval(a.date, st)[1] > Date.now()) && ui.addDays(ws, 6) < ui.todayISO();
  const rows = ctx.employees().filter(e => e.id !== me).map(e => standing(ctx, ws, e, all[e.id] || [])).filter(r => r.state !== 'none');
  const waiting = over ? [] : rows.filter(r => r.waiting);
  return { published: isPub(ctx, ws), rows, waiting, changed: waiting.filter(r => r.state !== 'new'), fresh: waiting.filter(r => r.state === 'new'), heard: rows.length - rows.filter(r => r.waiting).length, total: rows.length, over };
}

// ---------- writing it down ----------
// Every phone has its own clock. What is written now is newer than what was known before, whatever that phone's clock said.
const after = (k, t = Date.now()) => new Date(Math.max(t, k ? (Date.parse(k.at) || 0) + 1 : 0)).toISOString();
const stamp = (mark, note, at) => `${mark}~${at}~${noteMark(note)}`;
// the manager says this person got their message. said = {mark, note, at}: what it said and when, as things may have changed since
// (default: as they are now). Whoever pressed "got it" on the same thing in the meantime stays the newest.
export function markTold(ctx, ws, id, said = { mark: markOf(weekShifts(ctx, ws)[id]), note: (weekDoc(ctx, ws) || {}).note }) {
  const k = known(ctx, ws, id), same = k && k.heard && k.mark === said.mark && k.note === noteMark(said.note);
  ctx.store.update('weeks', ws, { ['told_' + id]: stamp(said.mark, said.note, after(same ? null : k, said.at)) });
}
// chosen to be seen in the app only, and nobody was written to since
export const appOnly = (ctx, ws, s) => ((weekDoc(ctx, ws) || {}).pub || {}).how === 'app' && !s.rows.some(r => r.state === 'told' && r.known.by === 'told');
// "not sent after all": back to exactly what was there before
export const toldNow = (ctx, ws, id) => (weekDoc(ctx, ws) || {})['told_' + id] || '';
export function restoreTold(ctx, ws, id, was) { ctx.store.update('weeks', ws, { ['told_' + id]: was || '' }); }
// the one who does the sending knows their own shifts: nobody has to tell them
export function iKnow(ctx, ws) {
  const me = ctx.me(); if (!me || !isPub(ctx, ws)) return;
  if (standing(ctx, ws, me, weekShifts(ctx, ws)[me.id] || []).waiting) markTold(ctx, ws, me.id);
}
// "got it" from the person themselves
export function confirmSeen(ctx, ws) {
  const me = ctx.me(), id = `${ws}_${me.id}`, wk = weekDoc(ctx, ws) || {};
  ctx.store.put('avail', { ...ctx.store.get('avail', id), id, weekStart: ws, empId: me.id, seen: stamp(markOf(weekShifts(ctx, ws)[me.id]), wk.note, after(known(ctx, ws, me.id))) });
}
// group: true = the whole schedule went to the group, so everybody knows. Otherwise it is only visible in the app now,
// and whoever knew something else still has to hear. how: 'app' = that was the choice, so nothing nags about sending it.
export function markPublished(ctx, ws, { group = false, note, how = '' } = {}) {
  const wk = weekDoc(ctx, ws) || {}, all = weekShifts(ctx, ws), who = {};
  let now = after(null);
  for (const e of ctx.employees()) {
    const k = known(ctx, ws, e.id, all[e.id]), mark = markOf(all[e.id]);
    if (!group && k && k.by !== 'pub') continue; // a message or their own "got it" says it better, note and all
    if (k && k.at >= now) now = after(k);
    who[e.id] = group ? '+' + mark : k ? (k.heard ? '+' : '') + k.mark : mark;
  }
  const text = note === undefined ? wk.note : note;
  ctx.store.put('weeks', { ...wk, id: ws, published: true, publishedAt: now, publishedBy: (ctx.me() || {}).name || '', ...(text !== undefined ? { note: text } : {}), pub: { at: now, note: group ? noteMark(text) : (wk.pub || {}).note || '', ...(how ? { how } : {}), who } });
  iKnow(ctx, ws);
}
// The note alone, never "not published": a colleague may have published the week and this phone hasn't heard yet.
export function saveNote(ctx, ws, note) { ctx.store.put('weeks', { ...weekDoc(ctx, ws), id: ws, note }); }
