// One swap, from asking to approval, in one sheet that stays open: where it stands, and whom to tell now.
// WhatsApp opens only from a tap, with the words ready. The sheet follows the swap: what the server took back is not told to anyone.
import * as ui from '../../ui/index.js';
import { openCalendar } from './calendar.js';
import { buildData, evalCand, isPub, liveSwap, maxOf, swapAhead, weekDoc } from './data.js';
import { markTold, standing, weekShifts } from './knows.js';
import { shiftLine } from './mates.js';
import { appLink, hrsEl, shiftIcon, smAvatar, withC } from './parts.js';
import { approveSwap, cancelSwap, giveBackSwap, rejectSwap, requestSwap } from './swaps.js';
import { at, dm, firstName } from './time.js';

const { h, icon, mount, modal, toast } = ui;

export const swapKind = (ctx, sw) => at(ctx.store.get('shiftTypes', sw.shiftId) || { id: sw.shiftId, name: 'משמרת', start: '', end: '' }, sw.date);
const person = (ctx, id) => ctx.store.get('employees', id) || { id, name: 'מישהו מהצוות' };
const LINK = () => appLink('schedule/swaps');
const swapAsk = (ctx, sw) => `🔁 מי יכול להחליף אותי?\n${shiftLine(swapKind(ctx, sw), sw.date)}${sw.note ? `\n📝 ${sw.note}` : ''}\nלוקחים באפליקציה 🙏 ${LINK()}`;

// Who could take it: free that day, didn't say "can't", rested, right for the job. The least loaded first.
export function freeFor(ctx, sw) {
  const D = buildData(ctx, ui.weekStart(sw.date)), me = (ctx.me() || {}).id, st = swapKind(ctx, sw);
  if (!D.tById[sw.shiftId]) return [];
  return D.emps.filter(e => e.id !== me && e.id !== sw.fromEmp && maxOf(e) > 0).map(e => evalCand(D, e, sw.date, st))
    .filter(c => !c.assigned && !c.issues.some(i => i.k !== 'max'))
    .sort((a, b) => (b.mark === 'prefer') - (a.mark === 'prefer') || a.issues.length - b.issues.length || a.hours - b.hours).map(c => c.e);
}
// Is this swap all that changed for someone? Then telling them about it means they know their week again.
function onlyThis(ctx, sw, id) {
  const ws = ui.weekStart(sw.date), e = ctx.store.get('employees', id);
  if (!e || !ctx.isManager() || !isPub(ctx, ws) || (weekDoc(ctx, ws) || {}).note) return false;
  const r = standing(ctx, ws, e, weekShifts(ctx, ws)[id] || []), d = [...r.diff.added, ...r.diff.gone, ...r.diff.moved];
  return !!r.known && r.known.heard && d.length === 1 && d[0].date === sw.date && d[0].st.id === sw.shiftId;
}

// before asking: a word about why (not a must)
export function askSwap(ctx, a) {
  const st = swapKind(ctx, a), open = ctx.store.list('swaps').find(s => s.assignId === a.id && liveSwap(s));
  if (open) { openSwap(ctx, open.id); return; }
  const why = h('textarea', { rows: 2, placeholder: 'למשל: יש לי מבחן' });
  const m = modal({ title: 'לא מסתדר לך?', body: h('div', { class: 'm-schedule mn-swap' }, head(st, a.date),
    h('p', null, 'מבקשים החלפה, וכל הצוות רואה אותה באפליקציה. עד שמישהו לוקח ומנהל מאשר, המשמרת נשארת שלך.'),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'סיבה (לא חובה)'), why),
    h('button', { class: 'btn primary big', onClick: () => { const note = why.value.trim(); m.close(); requestSwap(ctx, a, note); } }, 'לבקש החלפה')) });
}
const head = (st, date) => withC(h('div', { class: 'mn-swap-head' }, h('span', { class: 'mn-e' }, shiftIcon(st)),
  h('div', { class: 'grow' }, h('b', `יום ${ui.DAYS[ui.dayOfWeek(date)]} ${dm(date)}`), h('div', { class: 'muted' }, st.name, ' · ', hrsEl(st)))), st.color);

// declined: the person a manager just said no to (the swap itself doesn't remember them)
export function openSwap(ctx, id, { declined = null } = {}) {
  const body = h('div', { class: 'm-schedule mn-swap' }), did = new Set();
  let everyone = false, gaveBack = false, asked = null; // asked: the button after which we don't know yet whether it was sent
  const paint = () => {
    const sw = ctx.store.get('swaps', id), me = ctx.me() || {}, mgr = ctx.isManager();
    if (!sw) { mount(body, h('p', 'הבקשה הזו כבר לא קיימת.')); return; }
    const st = swapKind(ctx, sw), line = shiftLine(st, sw.date), from = person(ctx, sw.fromEmp), to = sw.toEmp ? person(ctx, sw.toEmp) : null;
    const F = firstName(from.name), T = to && firstName(to.name), s = sw.status, there = !!ctx.store.get('assign', sw.assignId), step = s === 'open' ? 1 : s === 'taken' ? 2 : 3;
    // a button that opens WhatsApp with these words. No whole number: WhatsApp asks whom to send to.
    const wa = (key, label, phone, text, cls = 'wa', who = null) => [h('button', { class: 'btn ' + (did.has(key) ? 'ghost' : cls), onClick: () => {
      const now = ctx.store.get('swaps', id); // the server may have refused it by now
      if (!now || (now.status !== s) || now.toEmp !== sw.toEmp) { toast('הבקשה השתנתה בינתיים'); paint(); return; }
      ui.openWhatsApp(ui.phoneOk(phone) ? phone : '', text);
      asked = who && onlyThis(ctx, now, who) ? key : null;
      did.add(key); setTimeout(paint, 300);
    } }, did.has(key) ? `${label} · שוב` : label),
    asked === key && h('div', { class: 'mn-sent', role: 'status' }, h('span', { class: 'grow' }, `נשלח ל${firstName(person(ctx, who).name)}?`),
      h('button', { class: 'btn primary sm mn-tap', onClick: () => { asked = null; markTold(ctx, ui.weekStart(sw.date), who); paint(); } }, 'כן'),
      h('button', { class: 'btn ghost sm mn-tap', onClick: () => { asked = null; did.delete(key); paint(); } }, 'עוד לא'))];
    const bosses = ctx.employees().filter(e => e.role === 'manager' && e.id !== me.id);
    const askBoss = () => {
      const text = b => `היי${b ? ' ' + firstName(b.name) : ''} 👋 יש החלפה שמחכה לאישור:\n${line}\n${F} ← ${T}\nמאשרים כאן: ${LINK()}`;
      const known = bosses.filter(b => ui.phoneOk(b.phone)).slice(0, 3);
      return known.length ? known.map((b, i) => wa('boss' + b.id, `לבקש אישור מ${firstName(b.name)}`, b.phone, text(b), i ? 'wa-o' : 'wa')) : wa('boss', 'לבקש אישור ממנהל', '', text(null));
    };
    const cancel = h('button', { class: 'btn ghost mn-quiet', onClick: () => cancelSwap(ctx, id) }, 'לבטל את הבקשה');
    const offline = ctx.store.status === 'offline' || ctx.store.status === 'error';
    const wait = offline && h('p', { class: 'muted' }, 'אין כרגע חיבור. זה נשמר בטלפון ויישלח כשהחיבור יחזור, אז כדאי לחכות עם ההודעות.'); // someone else may turn out to be faster
    let parts;
    if (declined && s === 'open') {
      const d = person(ctx, declined);
      parts = [h('b', { class: 'mn-swap-t' }, 'הבקשה חזרה להיות פתוחה'), h('p', `כדאי לספר ל${firstName(d.name)} שזה לא יצא הפעם.`),
        wa('no', `לספר ל${firstName(d.name)}`, d.phone, `היי ${firstName(d.name)}, תודה שהתנדבת! הפעם ההחלפה לא אושרה:\n${line}\nאצלך הכול נשאר כמו שהיה 🙏`)];
    } else if (s === 'cancelled') parts = [h('b', { class: 'mn-swap-t' }, 'הבקשה נסגרה'), h('p', { class: 'muted' }, from.id === me.id ? 'אפשר לבקש שוב בכל רגע, מהמשמרת עצמה.' : there && mgr ? `המשמרת נשארת אצל ${F}.` : 'אין צורך לעשות כלום.'),
      from.id === me.id && to && to.id !== me.id && there && wa('off', `לספר ל${T}`, to.phone, `היי ${T}, הסתדרתי בסוף והמשמרת נשארת אצלי:\n${line}\nתודה! 🙏`),
      mgr && from.id !== me.id && there && wa('closed', `לספר ל${F}`, from.phone, `היי ${F}, סגרתי את בקשת ההחלפה, והמשמרת נשארת שלך:\n${line}`)];
    else if (s === 'approved' && sw.newAssignId && !ctx.store.get('assign', sw.newAssignId)) parts = [h('b', { class: 'mn-swap-t' }, 'הסידור השתנה מאז'), h('p', { class: 'muted' }, 'ההחלפה אושרה, ואחריה המשמרת עברה שוב. מה שנכון עכשיו מופיע בסידור.')];
    else if (s === 'approved') {
      const tell = [
        to.id !== me.id && wa('to', from.id === me.id ? `לכתוב תודה ל${T}` : `לספר ל${T}`, to.phone, from.id === me.id ? `היי ${T}, ההחלפה אושרה ✓\n${line}\nתודה ענקית! 🙏` : `היי ${T}, ההחלפה אושרה ✓\nהמשמרת עכשיו שלך: ${line}\nתודה! 🥖`, 'wa', to.id),
        from.id !== me.id && (mgr || to.id === me.id) && wa('from', `לספר ל${F}`, from.phone, to.id === me.id ? `היי ${F}, לקחתי את המשמרת שלך וזה סופי ✓\n${line} 🙌` : `היי ${F}, ההחלפה אושרה ✓\n${T} במקומך: ${line}\nהמשמרת ירדה מהסידור שלך.`, to.id === me.id || did.has('to') ? 'wa' : 'wa-o', from.id)];
      parts = [h('b', { class: 'mn-swap-t' }, 'ההחלפה אושרה'), wait,
        h('p', to.id === me.id ? 'המשמרת עכשיו שלך.' : from.id === me.id ? `${T} במקומך, והמשמרת ירדה מהסידור שלך. אם היא ביומן שלך, כדאי למחוק אותה.` : `המשמרת עברה מ${F} אל ${T}. האפליקציה לא שולחת הודעות לבד, אז כדאי לספר להם:`), tell,
        to.id === me.id && swapAhead(ctx, sw) && h('button', { class: 'btn ghost', onClick: () => openCalendar(ctx, [{ a: { date: sw.date, shiftId: sw.shiftId }, st }]) }, icon('calendar-plus'), 'הוספה ליומן')];
    } else if (s === 'taken') {
      if (mgr) parts = [h('b', { class: 'mn-swap-t' }, from.id === me.id ? `${T} במקומך` : `${T} במקום ${F}`), h('p', 'ברגע שמאשרים, המשמרת עוברת בסידור.'), wait,
        h('button', { class: 'btn primary big', onClick: () => approveSwap(ctx, sw, { sheet: false }) }, 'אישור'),
        from.id === me.id ? cancel : h('button', { class: 'btn ghost mn-quiet', onClick: () => { declined = sw.toEmp; rejectSwap(ctx, sw, { sheet: false }); } }, 'לא מתאים, דחייה')];
      else if (to.id === me.id) parts = [h('b', { class: 'mn-swap-t' }, 'לקחת את המשמרת'), h('p', `עוד צעד אחד: מנהל צריך לאשר. עד אז המשמרת רשומה אצל ${F}.`), wait, askBoss(),
        wa('from', `לספר ל${F}`, from.phone, `היי ${F}, אשמח לקחת במקומך 🙌\n${line}\nמחכים לאישור מנהל.`, 'wa-o'),
        h('button', { class: 'btn ghost mn-quiet', onClick: () => { gaveBack = true; giveBackSwap(ctx, id); } }, 'בעצם לא מסתדר לי')];
      else if (from.id === me.id) parts = [h('b', { class: 'mn-swap-t' }, `${T} במקומך, מחכים לאישור`), h('p', 'עד שמנהל מאשר, המשמרת עדיין שלך.'), askBoss(), cancel];
      else parts = [h('b', { class: 'mn-swap-t' }, 'מישהו הקדים אותך'), h('p', `${T} במקום ${F}. תודה על הנכונות.`)];
    } else if (from.id === me.id) {
      const free = freeFor(ctx, sw);
      parts = [h('b', { class: 'mn-swap-t' }, 'מחפשים מי יחליף'),
        h('p', offline ? 'אין כרגע חיבור. הבקשה שמורה בטלפון ותופיע אצל הצוות כשהחיבור יחזור.' : 'הבקשה מופיעה באפליקציה אצל כל הצוות. הודעה בווצאפ מזרזת:'),
        wa('group', 'לשלוח לקבוצה', '', swapAsk(ctx, sw)),
        free.length ? h('div', { class: 'mn-k' }, 'או לבקש ממישהו שפנוי באותו יום:') : null,
        free.length ? h('div', { class: 'list' }, (everyone ? free : free.slice(0, 4)).map(e => h('div', { class: 'mn-ask-row' }, smAvatar(e.name, e.color), h('b', { class: 'grow' }, e.name),
          wa('e' + e.id, 'לבקש', e.phone, `היי ${firstName(e.name)} 👋 אולי מתאים לך להחליף אותי?\n${line}${sw.note ? `\n📝 ${sw.note}` : ''}\nאם כן, לוקחים כאן: ${LINK()} 🙏`, 'wa-o')))) : null,
        !everyone && free.length > 4 ? h('button', { class: 'btn ghost mn-quiet', onClick: () => { everyone = true; paint(); } }, `עוד ${free.length - 4}`) : null,
        h('p', { class: 'muted mn-fine' }, 'עד שמישהו לוקח ומנהל מאשר, המשמרת עדיין שלך.'), cancel];
    } else parts = [h('b', { class: 'mn-swap-t' }, 'הבקשה פתוחה'), h('p', { class: 'muted' }, 'עוד לא נמצא מי יחליף.'),
      gaveBack && wa('back', `לספר ל${F}`, from.phone, `היי ${F}, בסוף לא מסתדר לי לקחת:\n${line}\nהבקשה שוב פתוחה לכולם.`)];
    mount(body, head(st, sw.date), s === 'cancelled' ? null : h('ol', { class: 'mn-steps3', 'aria-label': `שלב ${step} מתוך 3` },
      ['ביקשו', 'יש מחליף', 'אושר'].map((t, i) => h('li', { class: i < step ? 'on' : '' }, h('i', { 'aria-hidden': 'true' }, i < step ? icon('check') : ''), t))), parts);
  };
  const off = [ctx.store.on(['swaps', 'assign', 'employees', 'avail', 'shiftTypes'], paint), ctx.store.on('status', paint)];
  paint();
  modal({ title: 'החלפת משמרת', body, onClose: () => off.forEach(f => f()), actions: [{ label: 'סיום', kind: 'ghost' }] });
}
