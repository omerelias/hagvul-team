// My shifts in the phone's own calendar: an .ics file made here, handed over inside the tap. No server knows about it.
import * as ui from '../../ui/index.js';
import { withWhom } from './mates.js';
import { hrsEl, appLink, shiftIcon, withC } from './parts.js';
import { dm, interval, shiftEmoji } from './time.js';

const { h, modal, toast } = ui;

const utc = ms => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '');
const esc = t => String(t).replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');
// a line in the file holds at most 75 bytes (a Hebrew letter is two); the rest goes on after a space
function fold(line) {
  const enc = new TextEncoder(), out = [];
  let cur = '', n = 0;
  for (const c of line) { const b = enc.encode(c).length; if (n + b > 75) { out.push(cur); cur = ' '; n = 1; } cur += c; n += b; }
  return [...out, cur].join('\r\n');
}
const bakery = ctx => (ctx.CONFIG && ctx.CONFIG.BAKERY) || 'מאפיית הגבול';
const about = (ctx, { a }) => { const co = withWhom(ctx, a.date, a.shiftId); return [co && `עם ${co}`, a.job && `תפקיד: ${a.job}`, appLink('schedule/week/' + a.date)].filter(Boolean).join('\n'); };

// items = [{a, st}], as weekShifts() gives them. The same shift always has the same UID, so adding it again corrects it.
export function icsText(ctx, items) {
  const now = Date.now(), place = (ctx.business ? ctx.business() : {}).address;
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//hagvul-team//schedule//HE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const x of items) {
    const [s, e] = interval(x.a.date, x.st);
    L.push('BEGIN:VEVENT', `UID:${x.a.date}-${x.a.shiftId}@hagvul-team`, `DTSTAMP:${utc(now)}`, `SEQUENCE:${Math.max(0, Math.floor(now / 60000) - 29000000)}`,
      `DTSTART:${utc(s)}`, `DTEND:${utc(e)}`, `SUMMARY:${esc(`${shiftEmoji(x.st)} ${x.st.name} · ${bakery(ctx)}`)}`, `DESCRIPTION:${esc(about(ctx, x))}`,
      ...(place ? [`LOCATION:${esc(place)}`] : []),
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(`משמרת ${x.st.name} בעוד שעה`)}`, 'TRIGGER:-PT1H', 'END:VALARM', 'END:VEVENT');
  }
  return [...L, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}
// Called directly by a tap: the phone opens its share sheet, or the file is downloaded where files can't be shared.
export function addToCalendar(ctx, items) {
  const name = `shifts-${items[0].a.date}.ics`, text = icsText(ctx, items), file = new File([text], name, { type: 'text/calendar' });
  const save = () => { ui.download(name, text, 'text/calendar'); toast('הקובץ ירד. פותחים אותו, והמשמרות נכנסות ליומן', { ms: 5000 }); };
  let can = false;
  try { can = !!navigator.share && navigator.canShare({ files: [file] }); } catch { /* an older phone */ }
  if (can) navigator.share({ files: [file] }).catch(e => { if (!e || e.name !== 'AbortError') save(); }); // (closing the share sheet is not a failure)
  else save();
}
export function googleLink(ctx, x) {
  const [s, e] = interval(x.a.date, x.st), place = (ctx.business ? ctx.business() : {}).address;
  const q = { action: 'TEMPLATE', text: `${x.st.name} · ${bakery(ctx)}`, dates: `${utc(s)}/${utc(e)}`, details: about(ctx, x), ...(place ? { location: place } : {}) };
  return 'https://calendar.google.com/calendar/render?' + Object.entries(q).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
}
const isApple = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// All of them, or just one. Google's own calendar takes one at a time through a link: offered where it is the usual one.
export function openCalendar(ctx, items) {
  const google = !isApple(), many = items.length > 1;
  modal({ title: 'הוספה ליומן', body: h('div', { class: 'm-schedule mn-cal' },
    many ? h('button', { class: 'btn primary big', onClick: () => addToCalendar(ctx, items) }, `כל ${items.length} המשמרות`) : null,
    many ? h('div', { class: 'mn-k' }, 'או רק אחת:') : null,
    h('div', { class: 'list' }, items.map(x => withC(h('div', { class: 'mn-cal-row' }, h('span', { class: 'mn-e' }, shiftIcon(x.st)),
      h('div', { class: 'grow' }, h('b', `יום ${ui.DAYS[ui.dayOfWeek(x.a.date)]} ${dm(x.a.date)}`), h('div', { class: 'muted' }, x.st.name, ' · ', hrsEl(x.st))),
      google ? h('button', { class: 'btn ghost sm', onClick: () => window.open(googleLink(ctx, x), '_blank', 'noopener') }, 'יומן גוגל') : null,
      h('button', { class: 'btn sm' + (many ? ' ghost' : ' primary'), onClick: () => addToCalendar(ctx, [x]) }, 'הוספה')), x.st.color))),
    h('p', { class: 'muted mn-fine' }, 'עם "הוספה" מקבלים גם תזכורת שעה לפני. אם הסידור משתנה היומן לא מתעדכן לבד: מוסיפים שוב, ומשמרת שירדה מוחקים מהיומן.')),
  actions: [{ label: 'סיום', kind: 'ghost' }] });
}
