// The sheets behind one shift: a manager picks people, everyone else sees who works and asks for a swap.
import * as ui from '../../ui/index.js';
import { assign, buildData, evalCand, needOf, unassign } from './data.js';
import { hrsEl, withC } from './parts.js';
import { requestSwap, swapAsk } from './swaps.js';
import { editType } from './types.js';
import { at, dm, durH, firstName, fmtH, interval, shiftEmoji, upcoming } from './time.js';

const { h, mount, toast, modal, confirmDialog, avatar, empty, pill } = ui;

// ---------- picker (manager) ----------
export function openPicker(ctx, date, st) {
  const body = h('div', { class: 'm-schedule sch-picker' });
  const ws = ui.weekStart(date);
  const meId = (ctx.me() || {}).id;
  const paint = () => {
    const D = buildData(ctx, ws);
    const cur = at(D.tById[st.id] || st, date);
    const cellList = [...(D.cell[date + '|' + st.id] || []), ...(D.ghost[date + '|' + st.id] || [])];
    const seen = new Set();
    const list = [];
    for (const e of D.emps) { list.push(evalCand(D, e, date, cur)); seen.add(e.id); }
    for (const a of cellList) if (!seen.has(a.empId)) list.push({ ...evalCand(D, D.eById[a.empId] || { id: a.empId, name: '?' }, date, cur), gone: true });
    const score = c => (c.mark === 'prefer' ? 30 : 0) - (c.mark === 'no' ? 100 : 0) - c.issues.filter(i => i.k !== 'no').length * 40 - c.hours;
    list.sort((a, b) => score(b) - score(a) || a.e.name.localeCompare(b.e.name, 'he'));
    const inShift = list.filter(c => c.assigned), free = list.filter(c => !c.assigned && c.ok), rest = list.filter(c => !c.assigned && !c.ok);
    const n = needOf(cur, date), have = inShift.filter(c => !c.gone).length;
    const toggle = async c => {
      if (c.assigned) {
        const a = cellList.find(x => x.empId === c.e.id);
        if (a) { unassign(ctx, a); ui.haptic(); }
        return;
      }
      if (c.mark === 'no' && !(await confirmDialog(`${firstName(c.e.name)} ביקש/ה לא לעבוד ב${cur.name} ביום ${ui.DAYS[ui.dayOfWeek(date)]}. לשבץ בכל זאת?`, { ok: 'לשבץ בכל זאת' }))) return;
      assign(ctx, date, cur, c.e);
      ui.haptic(12);
      const other = c.issues.filter(i => i.k !== 'no');
      if (other.length) toast(`שובץ/ה. שימו לב: ${other[0].t}`, { kind: 'warn' });
    };
    const fill = () => {
      let k = n - have;
      for (const c of free) { if (k-- <= 0) break; assign(ctx, date, cur, c.e); }
      ui.haptic(18);
    };
    const row = c => {
      const e = c.e;
      const markEl = c.mark === 'prefer' ? pill('🟢 מעדיף', 'ok') : c.mark === 'no' ? pill('🔴 לא יכול', 'bad') : c.submitted ? pill('⚪ גמיש', '') : h('span', { class: 'sch-nosub' }, 'לא הגיש/ה אילוצים');
      const issues = c.issues.filter(i => i.k !== 'no');
      return h('button', { class: 'sch-cand' + (c.assigned ? ' on' : '') + (c.ok || c.assigned ? '' : ' blocked'), onClick: () => toggle(c) },
        avatar(e.name, e.color),
        h('div', { class: 'li-main' },
          h('div', { class: 'li-title' }, e.name, e.id === meId ? h('small', { class: 'sch-you' }, ' (את/ה)') : null, c.gone ? h('small', { class: 'sch-gone-tag' }, ' · כבר לא בצוות') : (e.jobs || []).length ? h('small', { class: 'sch-jobs' }, ' · ' + e.jobs.join(', ')) : null),
          h('div', { class: 'sch-cand-sub' }, markEl, h('span', { class: 'muted' }, `${fmtH(c.hours)} שע׳ השבוע · `, h('span', { class: 'num' }, `${c.shifts}/${c.max}`), ' משמרות')),
          issues.map(i => h('div', { class: 'sch-issue' }, '⚠️ ', i.t))),
        h('span', { class: 'sch-tg', 'aria-hidden': 'true' }, c.assigned ? '✓' : '+'));
    };
    const myA = cellList.find(a => a.empId === meId);
    mount(body,
      withC(h('div', { class: 'sch-pk-head' },
        h('div', { class: 'sch-pk-hrs' }, hrsEl(cur), h('span', { class: 'muted' }, ` · ${fmtH(durH(cur))} שע׳`)),
        h('div', { class: 'sch-pk-need' }, h('div', { class: 'sch-segbar' }, Array.from({ length: Math.max(n, have) }, (_, i) => h('i', { class: i < have ? (i < n ? 'f' : 'x') : '' }))),
          h('b', { class: 'num' }, `${have}/${n}`)),
        have < n && free.length && interval(date, cur)[1] > Date.now() ? h('button', { class: 'btn gold sm', onClick: fill }, `✨ מילוי ${Math.min(n - have, free.length)}`) : null), cur.color),
      inShift.length ? [h('div', { class: 'sch-pk-sec' }, 'במשמרת'), inShift.map(row)] : null,
      free.length ? [h('div', { class: 'sch-pk-sec' }, 'פנויים ומתאימים'), free.map(row)] : null,
      rest.length ? [h('div', { class: 'sch-pk-sec' }, 'עם הסתייגות'), rest.map(row)] : null,
      !list.length ? empty('👥', 'עוד אין עובדים בצוות.') : null,
      h('div', { class: 'row wrap sch-pk-foot' },
        h('button', { class: 'btn ghost sm', onClick: () => ctx.editEmployee(null) }, '+ עובד/ת חדש/ה'),
        D.tById[st.id] ? h('button', { class: 'btn ghost sm', onClick: () => { m.close(); editType(ctx, D.tById[st.id], { date }); } }, `✏️ שעות ופרטים של ${cur.name}`) : null,
        myA && upcoming(date, cur) ? h('button', { class: 'btn ghost sm', onClick: () => { m.close(); openShiftSheet(ctx, date, cur); } }, '🔁 בקשת החלפה למשמרת שלי') : null));
  };
  const off = ctx.store.on(['assign', 'employees', 'avail', 'shiftTypes'], paint);
  paint();
  const m = modal({ title: `${shiftEmoji(st)} ${st.name} · יום ${ui.DAYS[ui.dayOfWeek(date)]} ${dm(date)}`, body, onClose: off, actions: [{ label: 'סיום', kind: 'primary' }] });
}

// ---------- shift details + swap request (everyone) ----------
export function openShiftSheet(ctx, date, st0) {
  const st = at(st0, date);
  const body = h('div', { class: 'm-schedule sch-sheet' });
  const me = ctx.me() || {};
  let noteVal = '', later = false;
  const paint = () => {
    // someone is writing the reason: redrawing would close the keyboard, so it waits until they are done
    const a = document.activeElement;
    if (a && a.tagName === 'TEXTAREA' && body.contains(a)) {
      if (!later) { later = true; a.addEventListener('blur', () => setTimeout(() => { later = false; if (body.isConnected) paint(); }, 250), { once: true }); }
      return;
    }
    const D = buildData(ctx, ui.weekStart(date));
    const list = D.cell[date + '|' + st.id] || [];
    const mineA = list.find(a => a.empId === me.id);
    const sw = mineA && D.swaps[mineA.id];
    const [s, e] = interval(date, st);
    const now = Date.now();
    const parts = [
      h('div', { class: 'sch-pk-hrs' }, hrsEl(st), h('span', { class: 'muted' }, ` · ${fmtH(durH(st))} שע׳`),
        now >= s && now < e ? h('span', { class: 'sch-live' }, 'עכשיו') : null),
      h('div', { class: 'list' }, list.length ? list.map(a => {
        const emp = D.eById[a.empId] || { name: '?' };
        return h('div', { class: 'li' }, avatar(emp.name, emp.color),
          h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, emp.name, emp.id === me.id ? ' (את/ה)' : ''), a.job ? h('div', { class: 'li-sub' }, a.job) : null),
          D.swaps[a.id] ? pill('🔁 מחפש/ת החלפה', 'warn') : null,
          emp.phone && emp.id !== me.id ? h('button', { class: 'btn wa sm', onClick: () => ui.openWhatsApp(emp.phone, `היי ${firstName(emp.name)} 👋`) }, 'ווצאפ') : null);
      }) : h('p', { class: 'muted' }, 'עוד אף אחד לא משובץ למשמרת הזו.')),
    ];
    if (mineA && upcoming(date, st)) {
      if (sw && sw.status === 'open') {
        parts.push(h('div', { class: 'card warn sch-swap-box' }, h('b', '🔁 ביקשת החלפה'), h('p', { class: 'muted' }, 'הבקשה מחכה למי שייקח. נעדכן כשמישהו מתנדב/ת.'),
          h('div', { class: 'row wrap' },
            h('button', { class: 'btn wa sm', onClick: () => ui.openWhatsApp('', swapAsk(ctx, D, sw)) }, 'לבקש בקבוצה'),
            h('button', { class: 'btn ghost sm', onClick: () => { ctx.store.update('swaps', sw.id, { status: 'cancelled' }); toast('הבקשה בוטלה'); } }, 'ביטול הבקשה'))));
      } else if (sw && sw.status === 'taken') {
        parts.push(h('div', { class: 'card good sch-swap-box' }, h('b', `🙌 ${ctx.empName(sw.toEmp)} לוקח/ת את המשמרת`), h('p', { class: 'muted' }, 'מחכה לאישור מנהל. עד האישור, המשמרת עדיין שלך.')));
      } else {
        const ta = h('textarea', { rows: 2, placeholder: 'סיבה / הערה (לא חובה)', onInput: ev => { noteVal = ev.target.value; } });
        ta.value = noteVal;
        parts.push(h('div', { class: 'card sch-swap-box' }, h('b', 'לא מסתדר לך?'), h('p', { class: 'muted' }, 'מבקשים החלפה, וכל הצוות רואה אותה באפליקציה.'), ta,
          h('button', { class: 'btn primary block', onClick: () => requestSwap(ctx, mineA, noteVal.trim()) }, '🔁 בקשת החלפה')));
      }
    }
    mount(body, parts);
  };
  const off = ctx.store.on(['assign', 'swaps', 'employees'], paint);
  paint();
  modal({ title: `${shiftEmoji(st)} ${st.name} · יום ${ui.DAYS[ui.dayOfWeek(date)]} ${dm(date)}`, body, onClose: off });
}
