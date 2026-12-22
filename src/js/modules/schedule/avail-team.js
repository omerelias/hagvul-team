// "Who answered": for a manager, before their own constraints. Reminders are one tap each, with the words ready.
import * as ui from '../../ui/index.js';
import { isPub, maxOf } from './data.js';
import { appLink } from './parts.js';
import { dm, firstName, weekLabel } from './time.js';

const { h, icon, avatar, section, card } = ui;

// people with "max 0 shifts" are not scheduled, so they are not chased for constraints
const asked = ctx => ctx.employees().filter(e => maxOf(e) > 0);
const docOf = (ctx, ws, id) => { const d = ctx.store.get('avail', `${ws}_${id}`); return d && d.submittedAt ? d : null; };
// the next one without an answer after this one, going round; never the manager themselves
export function nextMissing(ctx, ws, after) {
  const all = asked(ctx), i = all.findIndex(e => e.id === after), me = (ctx.me() || {}).id;
  return [...all.slice(i + 1), ...all.slice(0, Math.max(0, i))].find(e => e.id !== me && !docOf(ctx, ws, e.id)) || null;
}

// Whoever has no phone signed in gets a personal link in the reminder. Links take a moment to make, and WhatsApp must open
// inside the tap, so they are made when the list is shown.
let inApp = null, askedAt = 0;
function getReady(ctx, ids, paint) {
  if (!ctx.invites || !ids.length || Date.now() - askedAt < 60000) return;
  askedAt = Date.now();
  ctx.invites.connected().then(set => {
    if (!set) return;
    const news = !inApp || [...set].join() !== [...inApp].join();
    inApp = set;
    const out = ids.filter(id => !set.has(id));
    if (news && out.length && !ui.busy() && document.querySelector('.mn-answers')) paint();
    if (out.length) ctx.invites.prepare(out);
  }).catch(() => {});
}

export function answers(ctx, ws, pick, paint) {
  const me = ctx.me() || {}, emps = asked(ctx), subs = emps.map(e => ({ e, d: docOf(ctx, ws, e.id) })), to = 'schedule/avail/' + ws;
  const done = subs.filter(s => s.d), miss = subs.filter(s => !s.d), others = miss.filter(s => s.e.id !== me.id); // nobody reminds themselves
  const late = isPub(ctx, ws) || ui.addDays(ws, 6) < ui.todayISO(), when = `${weekLabel(ws) || 'שבוע'} ${dm(ws)}-${dm(ui.addDays(ws, 6))}`;
  if (!late) getReady(ctx, others.map(s => s.e.id), paint);
  const outside = e => !!inApp && !inApp.has(e.id);
  const remind = e => {
    const link = outside(e) ? ctx.invites.link(e.id, to) : null;
    return `היי ${firstName(e.name)} 👋 מתי נוח לך לעבוד ומתי לא? (${when})\nממלאים כאן, לוקח דקה: ${link ? link.url : appLink(to)}${link ? `\n(קישור אישי שלך, לא להעביר הלאה. אם מתבקש קוד: ${link.code})` : ''}\n\nואפשר גם פשוט לענות לי כאן בהודעה 🙏`;
  };
  const group = () => `🗓️ אילוצים ל${when}\nעוד מחכים ל: ${others.map(s => firstName(s.e.name)).join(', ')} 🙏\nממלאים כאן: ${appLink(to)}\nאו פשוט עונים לי בהודעה`;
  return section(`מי ענה · ${done.length}/${emps.length}`, card(h('div', { class: 'mn-answers' },
    h('div', { class: 'row sch-subs-head' }, h('div', { class: 'grow' }, h('b', !miss.length ? 'כולם ענו' : miss.length === 1 ? 'חסרה עוד תשובה אחת' : `חסרות עוד ${miss.length} תשובות`), h('div', { class: 'muted' }, miss.length ? 'ענו לך בעל פה או בווצאפ? לוחצים על השם וממלאים.' : 'לחיצה על שם פותחת את האילוצים.'))),
    others.length > 1 && !late ? h('button', { class: 'btn wa block mn-remind-all', onClick: () => ui.openWhatsApp('', group()) }, 'תזכורת לקבוצה') : null,
    h('div', { class: 'list' },
      miss.map(({ e }) => h('div', { class: 'li sch-sub-li' },
        h('button', { class: 'sch-sub-who', onClick: () => pick(e.id) }, avatar(e.name, e.color), h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, e.name, e.id === me.id ? h('small', { class: 'muted' }, ' (אני)') : null), h('div', { class: 'li-sub' }, outside(e) && e.id !== me.id ? 'עוד בלי האפליקציה' : 'עוד אין תשובה'))),
        late ? null : e.id === me.id ? h('button', { class: 'btn ghost sm mn-tap', onClick: () => pick(e.id) }, 'למלא')
          : h('button', { class: 'btn wa-o sm mn-tap', onClick: () => ui.openWhatsApp(ui.phoneOk(e.phone) ? e.phone : '', remind(e)) }, 'תזכורת'))),
      done.map(({ e, d }) => {
        const v = Object.values(d.marks || {}), no = v.filter(x => x === 'no').length, pr = v.filter(x => x === 'prefer').length;
        return h('div', { class: 'li sch-sub-li' }, h('button', { class: 'sch-sub-who', onClick: () => pick(e.id) }, avatar(e.name, e.color),
          h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, e.name),
            h('div', { class: 'li-sub' }, [no || pr ? [no && `אי אפשר: ${no}`, pr && `עדיף: ${pr}`].filter(Boolean).join(' · ') : 'בלי מגבלות', ui.relTime(d.submittedAt)].join(' · ')),
            d.note ? h('div', { class: 'mn-sub-note' }, d.note) : null)), h('span', { class: 'mn-st ok', role: 'img', 'aria-label': 'הוגש' }, icon('check')));
      })))));
}
