// Hours, days and short texts: everything about a shift's time that needs no data.
import * as ui from '../../ui/index.js';


export const toMin = t => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '')); return m ? (+m[1]) * 60 + (+m[2]) : 0; };
export const crosses = st => toMin(st.end) <= toMin(st.start);
export const durH = st => (st ? ((((toMin(st.end) - toMin(st.start)) + 1440) % 1440) || 1440) / 60 : 0);
export const isNight = st => crosses(st) || toMin(st.start) >= 20 * 60;
// The hours a kind of shift had on a date. When a manager changes them, days that already began keep what they were:
// `was` = [{until, start, end}], oldest first.
export function at(st, date) {
  const w = st && Array.isArray(st.was) && st.was.find(x => date <= x.until);
  return w ? { ...st, start: w.start, end: w.end } : st;
}
// The hours of a kind of shift over these days, each with the first day it holds from (usually just one).
export function hoursIn(st, days) {
  const out = [];
  for (const d of days) { const x = at(st, d), last = out[out.length - 1]; if (!last || last.st.start !== x.start || last.st.end !== x.end) out.push({ from: d, st: x }); }
  return out;
}
export function interval(date, st0) {
  const st = at(st0, date);
  const d = ui.parseISO(date), y = d.getFullYear(), mo = d.getMonth(), da = d.getDate();
  const s = new Date(y, mo, da, 0, toMin(st.start));
  let e = new Date(y, mo, da, 0, toMin(st.end));
  if (e <= s) e = new Date(y, mo, da + 1, 0, toMin(st.end));
  return [s.getTime(), e.getTime()];
}
export const upcoming = (date, st) => interval(date, st)[0] > Date.now();
export const shiftEmoji = st => { const hr = toMin(st.start) / 60; return hr >= 4 && hr < 11 ? '☀️' : hr >= 11 && hr < 18 ? '🌇' : '🌙'; };
export const fmtH = n => { const r = Math.round(n * 10) / 10; return Number.isInteger(r) ? String(r) : r.toFixed(1); };
export { plural } from '../../ui/index.js';
export const firstName = n => String(n || '').trim().split(/\s+/)[0] || '?';
export const dm = iso => { const d = ui.parseISO(iso); return `${d.getDate()}.${d.getMonth() + 1}`; };
export const monthName = d => d.toLocaleDateString('he-IL', { month: 'long' });
export function rangeLabel(ws) {
  const a = ui.parseISO(ws), b = ui.parseISO(ui.addDays(ws, 6));
  return a.getMonth() === b.getMonth() ? `${a.getDate()}–${b.getDate()} ב${monthName(a)}` : `${a.getDate()} ב${monthName(a)} – ${b.getDate()} ב${monthName(b)}`;
}
export function bakeryToday() { const d = new Date(); if (d.getHours() < 5) d.setDate(d.getDate() - 1); return ui.isoDate(d); }
export const weekDays = ws => [0, 1, 2, 3, 4, 5, 6].map(i => ui.addDays(ws, i));
export function weekLabel(ws) {
  const cur = ui.weekStart();
  return ws === cur ? 'השבוע' : ws === ui.addDays(cur, 7) ? 'שבוע הבא' : ws === ui.addDays(cur, -7) ? 'שבוע שעבר' : '';
}
export function durText(ms) {
  const m = Math.max(1, Math.round(ms / 60000));
  if (m < 60) return `${m} דק׳`;
  const hh = Math.floor(m / 60), mm = m % 60;
  if (hh < 10) return mm >= 5 ? `${hh} שע׳ ו-${mm} דק׳` : `${hh} שע׳`;
  if (hh < 36) return `${hh} שע׳`;
  return `${Math.round(hh / 24)} ימים`;
}
