// Where things stand right now: today's checks, the temperature round, pest visits, deadlines, the streak.
import * as ui from '../../ui/index.js';
import { HOUR, wdOf, workDay, slotOf, sortChecks, checksAll, isDaily, getLog, okLog, fridgesAll, inRange, tempsByFridge, pestAll } from './common.js';

// History-aware check list for the report and the streak: a check added today must not turn
// last month into "missed", and a deleted check still counts for the days it existed.
export function checksTimeline(store) {
  const live = new Set(store.list('checks').map(c => c.id));
  return sortChecks(store.list('checks', { includeDeleted: true }).map(c => ({ ...c, _gone: !live.has(c.id) })));
}
export const activeOn = (c, d) => (!c.createdAt || wdOf(c.createdAt) <= d) && (!c._gone || wdOf(c._at) > d);

export function todayStatus(ctx) {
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

export function tempStatus(ctx) {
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

export function countdown(due) {
  if (!due) return { text: 'בלי תאריך', kind: '' };
  const d = ui.daysBetween(ui.todayISO(), due);
  if (d < 0) return { text: d === -1 ? 'באיחור של יום' : `באיחור ${-d} ימים`, kind: 'bad', d };
  if (d === 0) return { text: 'היום!', kind: 'bad', d };
  if (d === 1) return { text: 'מחר', kind: 'bad', d };
  if (d < 7) return { text: `עוד ${d} ימים`, kind: 'bad', d };
  if (d <= 14) return { text: `עוד ${d} ימים`, kind: 'warn', d };
  return { text: `עוד ${d} ימים`, kind: 'info', d };
}

export function pestStatus(ctx) {
  const visits = pestAll(ctx.store);
  const last = visits[0] || null;
  const next = last && last.nextDate ? last.nextDate : null;
  const cd = next ? countdown(next) : null;
  const notUploaded = visits.filter(v => !v.portal);
  return { visits, last, next, cd, notUploaded, due: !!(cd && cd.d <= 7) };
}

export function streak(store, daily) {
  if (!daily.length) return 0;
  const tl = checksTimeline(store).filter(isDaily);
  const full = d => { const list = tl.filter(c => activeOn(c, d)); return list.length > 0 && list.every(c => okLog(store.get('checkLogs', `${d}_${c.id}`))); };
  let n = full(workDay()) ? 1 : 0;
  let d = ui.addDays(workDay(), -1);
  for (let i = 0; i < 120 && full(d); i++) { n++; d = ui.addDays(d, -1); }
  return n;
}
