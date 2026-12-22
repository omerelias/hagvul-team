// Hours, days and short texts: everything about a shift's time that needs no data.
import * as ui from '../../ui/index.js';


export const toMin = t => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '')); return m ? (+m[1]) * 60 + (+m[2]) : 0; };
export const crosses = st => toMin(st.end) <= toMin(st.start);
export const durH = st => (st ? ((((toMin(st.end) - toMin(st.start)) + 1440) % 1440) || 1440) / 60 : 0);
export const isNight = st => crosses(st) || toMin(st.start) >= 20 * 60;
const span = v => { const m = /^(\d\d:\d\d)-(\d\d:\d\d)$/.exec(v || ''); return m ? { start: m[1], end: m[2] } : null; };
// A kind of shift with its hours on a date: that date's own hours, or that weekday's, or the usual ones; and what they were then,
// when they changed since (how it is written: kinds.js). `base` = the kind itself; at() of the result works for any other date.
export function at(st0, date) {
  if (!st0) return st0;
  const st = st0.base || st0, d = ui.dayOfWeek(date);
  const w = Array.isArray(st.was) ? st.was.find(x => date <= x.until) : null;
  const hrs = span(st['on_' + date]) || span(w ? (w.h || {})[d] : st['h' + d]) || { start: (w || st).start, end: (w || st).end };
  return { ...st, ...hrs, base: st };
}
// The hours of a kind over these days, grouped: [{st, days: [iso...]}], the most common first (usually just one).
export function hoursIn(st, days) {
  const out = [];
  for (const d of days) { const x = at(st, d), g = out.find(o => o.st.start === x.start && o.st.end === x.end); if (g) g.days.push(d); else out.push({ st: x, days: [d] }); }
  return out.sort((a, b) => b.days.length - a.days.length);
}
// "06:00-14:00 · שישי 05:00-15:00" (a plain hyphen keeps the order right inside Hebrew text)
export const hoursText = (st, days) => hoursIn(st, days).map((x, i) => `${i ? x.days.map(d => ui.DAYS[ui.dayOfWeek(d)]).join(', ') + ' ' : ''}${x.st.start}-${x.st.end}`).join(' · ');
export function interval(date, st0) {
  const st = at(st0, date);
  const d = ui.parseISO(date), y = d.getFullYear(), mo = d.getMonth(), da = d.getDate();
  const s = new Date(y, mo, da, 0, toMin(st.start));
  let e = new Date(y, mo, da, 0, toMin(st.end));
  if (e <= s) e = new Date(y, mo, da + 1, 0, toMin(st.end));
  return [s.getTime(), e.getTime()];
}
export const upcoming = (date, st) => interval(date, st)[0] > Date.now();
export const shiftEmoji = st => { if (st.emoji) return st.emoji; const hr = toMin(st.start) / 60; return hr >= 4 && hr < 11 ? '☀️' : hr >= 11 && hr < 18 ? '🌇' : '🌙'; };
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
