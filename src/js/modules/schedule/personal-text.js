// The words of a personal message, and the same facts in a few words for the screen.
import * as ui from '../../ui/index.js';
import { weekDoc } from './data.js';
import { hoursOf } from './knows.js';
import { appLink } from './parts.js';
import { dm, firstName, fmtH, interval, plural, shiftEmoji, weekLabel } from './time.js';

const { h } = ui;
const day = date => ui.DAYS[ui.dayOfWeek(date)];
const hrs = st => `${st.start}-${st.end}`; // a plain hyphen keeps the order right inside Hebrew text
export const ahead = list => list.filter(({ a, st }) => interval(a.date, st)[1] > Date.now());
export const countText = (list, unit = 'שע׳') => `${plural(list.length, 'משמרת אחת', 'משמרות')} · ${fmtH(hoursOf(list))} ${unit}`;

const whole = st => `${st.start}\u2060-\u2060${st.end}`; // on the screen: never cut in the middle of a line
// "נוסף: חמישי ערב · ירד: שני בוקר"
export function diffWords({ added, gone, moved }) {
  const names = l => l.map(x => `${day(x.date)} ${x.st.name}`).join(', ');
  return [added.length && `נוסף: ${names(added)}`, gone.length && `ירד: ${names(gone)}`,
    moved.length && `השעות השתנו: ${moved.map(x => `${day(x.date)} ${x.st.name} ${whole(x.st)}`).join(', ')}`].filter(Boolean).join(' · ');
}
// how someone knows what they know
export const howText = r => ({ seen: 'אושר באפליקציה', told: 'נשלחה הודעה', group: 'קיבלו בקבוצה' }[r.state] || '');
// one line about a person: what is new for them
export function words(r) {
  if (r.state === 'changed') return diffWords(r.diff);
  if (r.state === 'note') return 'המשמרות אותו דבר, ההודעה לצוות חדשה';
  if (!r.waiting) return howText(r);
  const first = ahead(r.list)[0];
  if (!first) return 'כל המשמרות של השבוע כבר היו';
  return `${r.list.length > 1 ? 'מתחילים ב' : ''}${day(first.a.date)} ${dm(first.a.date)}, ${first.st.name} ${whole(first.st)}`;
}

// The message itself. invite = {url, code} when it should also let the person in (only ever sent to their own number).
export function personalText(ctx, ws, r, invite) {
  // a change is only a change for someone who heard something before
  const { diff } = r, state = r.state === 'changed' && !(r.known || {}).heard && r.list.length ? 'new' : r.state, note = (weekDoc(ctx, ws) || {}).note, wl = weekLabel(ws), left = ahead(r.list);
  const week = wl === 'השבוע' ? ' לשבוע הזה' : wl === 'שבוע הבא' ? ' לשבוע הבא' : '';
  const what = state === 'changed' ? 'יש שינוי בסידור שלך' : state === 'note' ? 'יש הודעה חדשה בסידור שלך' : 'הסידור שלך';
  const one = (date, st) => `*${day(date)} ${dm(date)}* · ${st.name}`;
  const L = [`היי ${firstName(r.e.name)}, ${what}${week} 🥖`, `🗓️ ${dm(ws)}-${dm(ui.addDays(ws, 6))}`, ''];
  if (state === 'note') L.push(`📝 ${note}`, '', 'המשמרות נשארו אותו דבר:');
  if (state === 'changed') {
    L.push('מה השתנה:', ...diff.added.map(x => `➕ נוסף: ${one(x.date, x.st)} ${hrs(x.st)}`), ...diff.gone.map(x => `➖ ירד: ${one(x.date, x.st)} ${hrs(x.st)}`),
      // words on both sides of the arrow: read from the right on any phone, and no hours cut in the middle of a line
      ...diff.moved.map(x => `🕐 השעות השתנו: ${one(x.date, x.st)}\nהיה ${hrs(x.was)} ← עכשיו ${hrs(x.st)}`), '');
    if (left.length) L.push('מה שיש לך עכשיו:');
  }
  L.push(...left.map(({ a, st }) => `${shiftEmoji(st)} ${one(a.date, st)} ${hrs(st)}${a.job ? ` (${a.job})` : ''}`));
  if (!left.length) L.push(r.list.length ? 'לא נשארו לך עוד משמרות בשבוע הזה.' : 'כרגע אין לך משמרות בשבוע הזה.');
  if (left.length > 1) L.push(`סה״כ ${countText(left, 'שעות')}`);
  if (note && state !== 'note') L.push('', `📝 ${note}`);
  L.push('', ...(invite ? ['כניסה אישית לאפליקציה (לא להעביר):', invite.url, `אם מתבקש קוד: ${invite.code}`] : ['הסידור המלא באפליקציה:', appLink('schedule/week/' + ws)]));
  L.push('', 'אפשר לאשר לי כאן 👍');
  return L.join('\n');
}
// the message as WhatsApp will show it: *bold* is bold
export const preview = text => h('div', { class: 'sch-wa send-msg', dir: 'rtl' }, text.split(/\*([^*\n]+)\*/).map((t, i) => (i % 2 ? h('b', t) : t)));

// seven small days: the colour of the shift, its beginning, and what is new or gone
export function squares(ws, r) {
  const on = (l, d) => l.filter(x => (x.a ? x.a.date : x.date) === d), today = ui.todayISO();
  const days = [0, 1, 2, 3, 4, 5, 6].map(i => ui.addDays(ws, i));
  const said = r.list.map(({ a, st }) => `${day(a.date)} ${st.name} ${hrs(st)}`).join(', ');
  return h('div', { class: 'send-days', role: 'img', 'aria-label': said || 'אין משמרות' }, days.map((d, i) => {
    const has = on(r.list, d), gone = on(r.diff.gone, d), fresh = on(r.diff.added, d).length, moved = on(r.diff.moved, d).length;
    const show = has.length ? has : gone;
    const el = h('span', { class: 'send-day' + (has.length ? ' on' : gone.length ? ' gone' : '') + (d < today ? ' past' : '') },
      h('b', ui.DAYS_SHORT[i][0]), h('small', show.length ? has.length > 1 ? `×${has.length}` : show[0].st.start : ''),
      fresh || moved || gone.length ? h('i', { class: fresh ? 'plus' : moved ? 'time' : 'minus' }, fresh ? '+' : moved ? '↻' : '−') : null);
    if (show.length) el.style.setProperty('--c', show[0].st.color || '#b07a2a');
    return el;
  }));
}
