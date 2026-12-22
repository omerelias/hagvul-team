// Everyone gets their own shifts on WhatsApp. WhatsApp has no free way to send to many people by itself, so it is
// one tap a person: the message is ready, and the list remembers who got it and whose shifts changed since (data.js).
import * as ui from '../../ui/index.js';
import { isPub, markOf, markPublished, markTold, toldState, weekDoc, weekShifts } from './data.js';
import { appLink, smAvatar } from './parts.js';
import { dm, durH, firstName, fmtH, plural, shiftEmoji, weekLabel } from './time.js';

const { h, mount, toast, modal, empty, pill } = ui;
const hoursOf = list => list.reduce((s, x) => s + durH(x.st), 0);

function personalText(ctx, ws, r) {
  const { e, list } = r, note = (weekDoc(ctx, ws) || {}).note, wl = weekLabel(ws), update = r.state === 'changed' || r.state === 'note';
  const L = [`🥖 *${(ctx.CONFIG && ctx.CONFIG.BAKERY) || 'מאפיית הגבול'} · ${update ? 'עדכון בסידור שלך' : 'הסידור שלך'}*`, `🗓️ ${wl ? wl + ' · ' : ''}${dm(ws)}-${dm(ui.addDays(ws, 6))}`, ''];
  if (list.length) {
    L.push(`היי ${firstName(e.name)}, אלה המשמרות שלך:`, '');
    for (const { a, st } of list) L.push(`${shiftEmoji(st)} *יום ${ui.DAYS[ui.dayOfWeek(a.date)]} ${dm(a.date)}* · ${st.name} ${st.start}-${st.end}${a.job ? ` (${a.job})` : ''}`);
    L.push('', `סה״כ ${plural(list.length, 'משמרת אחת', 'משמרות')} · ${fmtH(hoursOf(list))} שעות`);
  } else L.push(`היי ${firstName(e.name)}, היה שינוי: אין לך משמרות בשבוע הזה.`);
  if (note) L.push('', `📝 ${note}`);
  L.push('', '🔁 הסידור המלא ובקשות החלפה באפליקציה:', appLink('schedule'));
  return L.join('\n');
}

// Who should hear, and what they know. People without shifts are left out, unless they had some and don't know it changed.
function personalList(ctx, ws) {
  const wk = weekDoc(ctx, ws) || {}, me = (ctx.me() || {}).id, all = weekShifts(ctx, ws);
  return ctx.employees().filter(e => e.id !== me).map(e => {
    const list = all[e.id] || [], mark = markOf(list);
    return { e, list, mark, state: toldState(wk, e.id, mark) };
  }).filter(r => r.list.length || r.state === 'changed');
}

export function openPersonal(ctx, ws) {
  const body = h('div', { class: 'm-schedule sch-each' });
  const open = new Set(); // whose message is showing
  let phoneOf = null, typed = '', later = false;
  const send = (r0, phone) => {
    const r = personalList(ctx, ws).find(x => x.e.id === r0.e.id); // as it is now, not as it was drawn
    if (!r) { toast('הסידור השתנה בינתיים'); return; }
    ui.openWhatsApp(phone, personalText(ctx, ws, r));
    if (!isPub(ctx, ws)) { markPublished(ctx, ws, {}, { personal: true }); toast('הסידור פורסם 🎉 עכשיו רואים אותו גם באפליקציה', { kind: 'ok' }); }
    markTold(ctx, ws, r.e.id, r.mark);
    iKnow();
  };
  // whoever does the sending knows their own shifts: nobody has to tell them
  const iKnow = () => {
    const id = (ctx.me() || {}).id, mark = markOf(weekShifts(ctx, ws)[id]);
    if (id && toldState(weekDoc(ctx, ws) || {}, id, mark) === 'changed') markTold(ctx, ws, id, mark);
  };
  const askPhone = e => { phoneOf = e.id; typed = e.phone || ''; paint(); const i = body.querySelector('.sch-each-phone input'); if (i) i.focus(); };
  const phoneRow = r => {
    const inp = h('input', { type: 'tel', inputmode: 'tel', dir: 'ltr', placeholder: '050-0000000', autocomplete: 'off', 'aria-label': `הטלפון של ${r.e.name}` });
    inp.value = typed; // a redraw must not lose what was typed
    inp.addEventListener('input', () => { typed = inp.value; });
    const save = () => {
      const v = inp.value.trim();
      if (!ui.phoneOk(v)) { inp.classList.add('bad'); toast('המספר לא נראה שלם', { kind: 'warn' }); return; }
      phoneOf = null; typed = ''; inp.blur();
      ctx.store.update('employees', r.e.id, { phone: v });
      send(r, v); paint();
    };
    inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') save(); });
    return h('div', { class: 'sch-each-phone' }, inp, h('button', { class: 'btn wa sm', onClick: save }, 'שמירה ושליחה'));
  };
  const paint = () => {
    // someone is typing a number: redrawing would close the keyboard, so it waits until they are done
    const f = document.activeElement;
    if (f && f.tagName === 'INPUT' && body.contains(f)) {
      if (!later) { later = true; f.addEventListener('blur', () => setTimeout(() => { later = false; if (body.isConnected) paint(); }, 250), { once: true }); }
      return;
    }
    const rows = personalList(ctx, ws);
    const order = { changed: 0, note: 1, new: 2, told: 3 };
    rows.sort((a, b) => order[a.state] - order[b.state] || a.e.name.localeCompare(b.e.name, 'he'));
    const left = rows.filter(r => r.state !== 'told'), next = left.find(r => ui.phoneOk(r.e.phone));
    const idle = ctx.employees().filter(e => e.id !== (ctx.me() || {}).id && !rows.some(r => r.e.id === e.id));
    if (!rows.length) { mount(body, empty('👥', 'אין עדיין למי לשלוח: אף אחד מהצוות (חוץ ממך) לא משובץ בשבוע הזה.')); return; }
    mount(body,
      h('p', { class: 'muted sch-each-how' }, 'לחיצה על "שליחה" פותחת ווצאפ עם ההודעה מוכנה. שולחים, חוזרים לכאן וממשיכים לבא בתור.'),
      !isPub(ctx, ws) && h('div', { class: 'sch-banner' }, '👀 השבוע עוד בטיוטה. השליחה הראשונה גם מפרסמת אותו.'),
      h('div', { class: 'sch-each-sum' }, left.length ? h('b', null, `קיבלו ${rows.length - left.length} מתוך ${rows.length}`) : h('b', null, `✓ כולם קיבלו (${rows.length})`),
        h('div', { class: 'sch-bar' }, h('i', { style: { width: ((rows.length - left.length) / rows.length * 100) + '%' } }))),
      h('div', { class: 'list' }, rows.map(r => {
        const e = r.e, showing = open.has(e.id), done = r.state === 'told', n = r.list.length, reach = ui.phoneOk(e.phone);
        return h('div', { class: 'sch-each-p' + (done ? ' done' : ''), dataset: { emp: e.id } },
          h('div', { class: 'sch-each-row' },
            h('button', { class: 'sch-each-who', 'aria-expanded': showing ? 'true' : 'false', onClick: () => { showing ? open.delete(e.id) : open.add(e.id); paint(); } },
              smAvatar(e.name, e.color),
              h('span', { class: 'li-main' }, h('span', { class: 'li-title' }, e.name, ' ', r.state === 'changed' ? pill('השתנה מאז', 'warn') : r.state === 'note' ? pill('ההערה חדשה', 'warn') : done ? pill('✓ נשלח', 'ok') : null),
                h('span', { class: 'li-sub' }, n ? `${plural(n, 'משמרת אחת', 'משמרות')} · ${fmtH(hoursOf(r.list))} שע׳` : 'ירד/ה מהסידור', h('span', { class: 'sch-each-see' }, showing ? ' · הסתרה' : ' · ההודעה')))),
            phoneOf === e.id ? null : reach ? h('button', { class: 'btn sm ' + (done ? 'ghost' : r === next ? 'wa' : 'ghost wa-o'), onClick: () => { send(r, e.phone); paint(); } }, done ? 'שוב' : 'שליחה')
              : h('button', { class: 'btn sm ghost', onClick: () => askPhone(e) }, e.phone ? 'תיקון טלפון' : '+ טלפון')),
          phoneOf === e.id && phoneRow(r),
          showing && [h('pre', { class: 'sch-wa', dir: 'rtl' }, personalText(ctx, ws, r)),
            reach && phoneOf !== e.id && h('button', { class: 'btn sm ghost sch-each-fix', onClick: () => askPhone(e) }, '✏️ ', h('span', { class: 'num', dir: 'ltr' }, e.phone))]);
      })),
      idle.length ? h('p', { class: 'muted sch-each-idle' }, `לא משובצים השבוע: ${idle.map(e => firstName(e.name)).join(', ')}`) : null);
  };
  const off = ctx.store.on(['weeks', 'assign', 'employees', 'shiftTypes'], paint);
  if (isPub(ctx, ws) && personalList(ctx, ws).every(r => r.state === 'told')) iKnow();
  paint();
  modal({ title: '👤 לכל אחד המשמרות שלו', body, onClose: off, actions: [{ label: 'סיום', kind: 'primary' }] });
}
