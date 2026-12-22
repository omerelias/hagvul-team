// Changing the hours of a kind of shift without rewriting the past (the hours people worked go to the payroll).
// On the document:  start, end = the usual hours.   h0..h6 = "05:00-15:00", other hours on that weekday ('' = as usual).
//   on_<date> = "05:00-12:00", other hours on one date ('' = as usual).
//   was = [{until, start, end, h: {5: "05:00-15:00"}}], oldest first: the hours up to and including a date.
//   since = when the present hours were typed.   All reading goes through at(kind, date) in time.js.
import * as ui from '../../ui/index.js';
import { at, interval } from './time.js';

const DAYS = [0, 1, 2, 3, 4, 5, 6];
const snap = x => { const h = {}; for (const d of DAYS) { const v = x.h ? x.h[d] : x['h' + d]; if (v) h[d] = v; } return { start: x.start, end: x.end, h }; };
const same = (a, b) => JSON.stringify(snap(a)) === JSON.stringify(snap(b));

// The first day new hours can hold from: today, unless today's shift already began. (Hours that were typed after their
// own start are a slip being corrected, not a shift that began.)
export function firstDay(st0) {
  const st = st0.base || st0, today = ui.todayISO(), s = interval(today, st)[0];
  const fromWas = (st.was || []).some(x => today <= x.until);
  return s <= Date.now() && (fromWas || !(Date.parse(st.since) > s)) ? ui.addDays(today, 1) : today;
}
const HRS = ['start', 'end', ...DAYS.map(d => 'h' + d)];
// What the document looks like once `patch` holds from F on: {next, was}. A change that waits for a later date keeps waiting:
// only the hours this patch really changes are changed in it too.
function plan(ctx, now, patch, F) {
  const next = { ...now, ...patch }, last = ui.addDays(F, -1), segs = now.was || [];
  const changed = HRS.filter(k => (next[k] || '') !== (now[k] || ''));
  const patched = x => { const s = snap(x); for (const k of changed) if (k[0] !== 'h') s[k] = next[k]; else if (next[k]) s.h[k[1]] = next[k]; else delete s.h[k[1]]; return s; };
  const later = segs.filter(x => x.until >= F).map(x => ({ until: x.until, ...patched(x) }));
  while (later.length && same(later[later.length - 1], next)) later.pop();
  const was = segs.filter(x => x.until < last), cover = segs.find(x => x.until >= last) || now;
  const used = F > ui.addDays(ui.todayISO(), 1) || was.length || later.length || ctx.store.list('assign').some(a => a.shiftId === now.id && a.date <= last);
  if (used && !same(cover, later[0] || next)) was.push({ until: last, ...snap(cover) });
  return { next, was: [...was, ...later] };
}
const start = (now, from) => { const first = firstDay(now); return from && from > first ? from : first; };
// Saves changes to a kind: any fields, among them start, end, h0..h6. `from` = the first day they hold (default: as early as possible).
// Takes the document as it is now, so what a colleague changed meanwhile stays; and hours that somebody else changed before this
// reached the server refuse it (`if`), because `was` is written whole. -> the saved document, or null when it was deleted.
export function saveKind(ctx, id, patch, { from } = {}) {
  const now = ctx.store.get('shiftTypes', id);
  if (!now) return null;
  if (same(now, { ...now, ...patch })) return ctx.store.update('shiftTypes', id, patch);
  const { was } = plan(ctx, now, patch, start(now, from)), extra = { since: new Date().toISOString() };
  if (JSON.stringify(was) !== JSON.stringify(now.was || [])) extra.was = was;
  return ctx.store.update('shiftTypes', id, { ...patch, ...extra }, { if: { since: now.since ?? null } });
}
// other hours on one date only ('' or null = as usual again)
export const saveOnce = (ctx, id, date, start, end) => ctx.store.update('shiftTypes', id, { ['on_' + date]: start && end ? `${start}-${end}` : '' });

// Who is already scheduled on days whose hours would change (from now on), before saving: [{a, st, next}]
export function affected(ctx, id, patch, { from } = {}) {
  const now = ctx.store.get('shiftTypes', id);
  if (!now) return [];
  const F = start(now, from), x = plan(ctx, now, patch, F), next = { ...x.next, was: x.was };
  return ctx.store.list('assign').filter(a => a.shiftId === id && a.date >= F)
    .map(a => ({ a, st: at(now, a.date), next: at(next, a.date) })).filter(x => x.st.start !== x.next.start || x.st.end !== x.next.end);
}
