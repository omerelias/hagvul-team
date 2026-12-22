// Who fits one shift, best first, and why: one plain reason a person, the rest only for whoever asks for it.
import * as ui from '../../ui/index.js';
import { buildData, evalCand } from './data.js';
import { at, dm, firstName, fmtH, interval, plural } from './time.js';

export const ended = (date, st) => interval(date, st)[1] <= Date.now();
export const dayName = date => 'יום ' + ui.DAYS[ui.dayOfWeek(date)];
export const NONE = 'בדרך כלל בלי משמרות';

// Taken off by hand in the last quarter of an hour ("<date>_<kind>_<person>"): the list doesn't offer them right back.
const off = new Map();
export const justOff = { add: id => off.set(id, Date.now()), delete: id => off.delete(id), has: id => Date.now() - off.get(id) < 15 * 60e3 };

const ORDER = ['no', 'day', 'rest', 'max', 'job'];
const WEIGHT = { no: 5, day: 3, rest: 3, max: 2, job: 2 };
const say = (c, i) => (i.k === 'no' ? 'לפי האילוצים, לא במשמרת הזו'
  : i.k === 'max' ? (c.max ? `כבר ${plural(c.shifts, 'משמרת אחת', 'משמרות')} השבוע, וזה המקסימום` : NONE)
    : i.k === 'job' ? i.t.replace('המשמרת צריכה', 'צריך כאן') : i.t.replace(/^רק 0 שע׳ מנוחה/, 'בלי מנוחה'));

// One person for this shift: evalCand (data.js) and what the lists show of it.
function look(D, e, date, st) {
  const c = evalCand(D, e, date, st), issues = c.issues.slice().sort((a, b) => ORDER.indexOf(a.k) - ORDER.indexOf(b.k));
  const just = justOff.has(`${date}_${st.id}_${e.id}`);
  const why = issues.map(i => say(c, i));
  const week = (D.byEmp[e.id] || []).filter(a => a.date >= D.ws && a.date <= D.days[6] && !(a.date === date && a.shiftId === st.id)).sort((a, b) => a.date.localeCompare(b.date));
  return {
    ...c, just, why, note: (D.avail[e.id] || {}).note || '',
    main: just && !c.assigned ? 'הורדנו מכאן ממש עכשיו' : why[0] || '',
    weight: (just ? 10 : 0) + issues.reduce((s, i) => s + WEIGHT[i.k], 0),
    load: c.shifts ? `${fmtH(c.hours)} שעות השבוע · ${c.max ? `${c.shifts} מתוך ${c.max} משמרות` : plural(c.shifts, 'משמרת אחת', 'משמרות')}` : 'עוד בלי משמרות השבוע',
    // "on demand": everything there is to know before deciding
    more: [...why.slice(just ? 0 : 1), week.length ? 'השבוע: ' + week.map(a => `${ui.DAYS[ui.dayOfWeek(a.date)]} ${D.tById[a.shiftId].name}`).join(', ') : '',
      c.submitted ? '' : 'עוד לא הוגשו אילוצים', (e.jobs || []).join(', ')].filter(Boolean),
  };
}

// {D, st, inside: [{c, a}], free: [], rest: []} as things are now
export function lineup(ctx, date, st0) {
  const D = buildData(ctx, ui.weekStart(date)), st = at(D.tById[st0.id] || st0, date), key = date + '|' + st.id;
  const inside = [...(D.cell[key] || []), ...(D.ghost[key] || [])].map(a => ({ a, c: { ...look(D, D.eById[a.empId] || { id: a.empId, name: '?' }, date, st), gone: !D.activeIds.has(a.empId) } }));
  const name = (x, y) => x.e.name.localeCompare(y.e.name, 'he');
  const others = D.emps.map(e => look(D, e, date, st)).filter(c => !c.assigned)
    .sort((x, y) => x.weight - y.weight || (y.mark === 'prefer') - (x.mark === 'prefer') || x.hours - y.hours || name(x, y));
  return { D, st, inside, others, free: others.filter(c => c.ok && !c.just), rest: others.filter(c => !c.ok || c.just), byName: others.slice().sort(name) };
}

const when = (date, st) => `ב${dayName(date)} ${dm(date)}, ${st.name} ${st.start}-${st.end}`;
// Asking first, before anything changes. Runs inside the tap.
export function ask(ctx, e, date, st, { place = false } = {}) {
  const hi = `היי ${firstName(e.name)} 👋 `;
  ui.openWhatsApp(ui.phoneOk(e.phone) ? e.phone : '', place ? `${hi}יש מקום פנוי ${when(date, st)}. מתאים לך?` : `${hi}אפשר להחליף ${when(date, st)}?`);
}
