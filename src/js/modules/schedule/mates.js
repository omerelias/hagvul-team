// My own shifts, who works them with me, and how that is said in words. Shared by the "mine" screen, the calendar and the swaps.
import * as ui from '../../ui/index.js';
import { isPub } from './data.js';
import { weekShifts } from './knows.js';
import { bakeryToday, dm, firstName, shiftEmoji } from './time.js';

export const myShifts = (ctx, ws) => weekShifts(ctx, ws)[(ctx.me() || {}).id] || [];
// everybody else in that shift (people who left are not company)
export function mates(ctx, date, shiftId) {
  const me = (ctx.me() || {}).id, there = new Set(ctx.store.list('assign').filter(a => a.date === date && a.shiftId === shiftId).map(a => a.empId));
  return ctx.employees().filter(e => e.id !== me && there.has(e.id));
}
// "יוסי, נועה ומאיה"
export const andList = names => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ו${/^[א-ת]/.test(names[names.length - 1]) ? '' : '-'}${names[names.length - 1]}`);
export const withWhom = (ctx, date, shiftId) => andList(mates(ctx, date, shiftId).map(e => firstName(e.name)));
// "☀️ בוקר, יום ראשון 27.12, 06:00-14:00" for messages (a plain hyphen keeps the order inside Hebrew text)
export const shiftLine = (st, date) => `${shiftEmoji(st)} ${st.name}, יום ${ui.DAYS[ui.dayOfWeek(date)]} ${dm(date)}, ${st.start}-${st.end}`;
// published weeks that are not over, in order
export function weeksAhead(ctx) {
  const cur = ui.weekStart(bakeryToday());
  return ctx.store.list('weeks').map(w => w.id).filter(ws => /^\d{4}-\d\d-\d\d$/.test(ws) && ws >= cur && isPub(ctx, ws)).sort();
}
