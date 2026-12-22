// The "אילוצים" tab: everyone marks when they can't or would rather work; a manager sees who handed in.
import * as ui from '../../ui/index.js';
import { S, getTypes, maxOf } from './data.js';
import { appLink, hrsEl, weekNav, withC } from './parts.js';
import { bakeryToday, dm, firstName, shiftEmoji, weekDays, weekLabel } from './time.js';

const { h, mount, toast, avatar, section, card, empty, pill } = ui;

// Edits that weren't handed in yet are kept per week and person, also on the phone itself: moving between weeks,
// closing the app or getting a new version never loses them. They belong to whoever wrote them, so the key ends
// with that person, and signing out removes them (store.js).
const LS = 'hg2:draft:avail:';
const place = (ctx, d) => LS + d.key + ':' + ((ctx.me() || {}).id || '');
function keepDraft(ctx, d) {
  try {
    if (d.dirty) localStorage.setItem(place(ctx, d), JSON.stringify({ marks: d.marks, note: d.note, base: d.base }));
    else localStorage.removeItem(place(ctx, d));
  } catch { /* storage is full or blocked: it stays in memory */ }
}
function savedDraft(at) {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(LS) && k.slice(LS.length, LS.length + 10) < ui.addDays(ui.weekStart(), -7)) localStorage.removeItem(k); // weeks that are over
    return JSON.parse(localStorage.getItem(at) || 'null');
  } catch { return null; }
}
// base: when the version it started from was handed in ('' = nothing was handed in yet)
function getDraft(ctx, ws, empId) {
  const key = `${ws}_${empId}`, at = place(ctx, { key });
  const doc = ctx.store.get('avail', key) || {};
  let d = S.drafts.get(at);
  const kept = d ? null : savedDraft(at);
  if (kept) { d = { key, ws, empId, marks: { ...(kept.marks || {}) }, note: String(kept.note || ''), base: kept.base || '', dirty: true }; S.drafts.set(at, d); }
  if (!d || !d.dirty) { d = { key, ws, empId, marks: { ...(doc.marks || {}) }, note: doc.note || '', base: doc.submittedAt || '', dirty: false }; S.drafts.set(at, d); }
  return d;
}
const MARK = { '': ['⚪', 'אפשר'], no: ['🔴', 'לא יכול'], prefer: ['🟢', 'מעדיף'] };
const NEXT = { '': 'no', no: 'prefer', prefer: '' };

export function viewAvail(el, ctx, paint) {
  const mgr = ctx.isManager();
  const me = ctx.me() || {};
  if (!S.availWs) S.availWs = ui.addDays(ui.weekStart(), 7);
  const ws = S.availWs;
  const who = (mgr && S.availFor && ctx.store.get('employees', S.availFor)) || me;
  const types = getTypes(ctx);
  const days = weekDays(ws);
  const move = n => { S.availWs = ui.addDays(ws, 7 * n); paint(); };
  el.append(weekNav(ws, null, () => move(-1), () => move(1), () => { S.availWs = ui.weekStart(); paint(); }));
  if (!types.length) {
    el.append(empty('🕰️', 'קודם צריך להגדיר משמרות.', mgr ? h('button', { class: 'btn primary', onClick: () => ctx.nav('schedule/types') }, 'להגדרת משמרות') : null));
    return;
  }
  if (who.id !== me.id) {
    el.append(h('div', { class: 'sch-banner info' }, avatar(who.name, who.color), h('span', { class: 'grow' }, 'ממלאים בשם ', h('b', who.name)),
      h('button', { class: 'btn ghost sm', onClick: () => { S.availFor = null; paint(); } }, 'חזרה אליי')));
  }
  const dr = getDraft(ctx, ws, who.id);
  const doc = ctx.store.get('avail', dr.key);
  if (dr.dirty && doc && doc.submittedAt && doc.submittedAt !== dr.base) {
    el.append(h('div', { class: 'sch-banner warn' }, h('span', { class: 'grow' }, `בינתיים הוגשה גרסה אחרת (${ui.fmtDateTime(doc.submittedAt)}). כאן מופיע מה שלא נשלח מהטלפון הזה.`),
      h('button', { class: 'btn ghost sm', onClick: () => { dr.dirty = false; keepDraft(ctx, dr); paint(); } }, 'להציג את מה שהוגש')));
  }
  const stat = h('div', { class: 'sch-av-stat' });
  const paintStat = () => {
    const vals = Object.values(dr.marks);
    const no = vals.filter(v => v === 'no').length, pr = vals.filter(v => v === 'prefer').length;
    mount(stat,
      dr.dirty ? pill(doc && doc.submittedAt ? '✏️ יש שינויים שלא נשלחו' : '✏️ עוד לא נשלח', 'warn')
        : doc && doc.submittedAt ? pill(`✓ הוגש ${ui.fmtDateTime(doc.submittedAt)}`, 'ok') : pill('עוד לא הוגש', 'warn'),
      h('span', { class: 'muted' }, `🔴 ${no} · 🟢 ${pr}`));
  };
  paintStat();
  const dirty = () => { dr.dirty = true; keepDraft(ctx, dr); paintStat(); };
  const grid = h('div', { class: 'sch-av' });
  grid.style.setProperty('--n', types.length);
  const cells = {};
  const paintCell = (b, k) => {
    const v = dr.marks[k] || '';
    b.className = 'sch-av-cell' + (v ? ' ' + v : '') + (b.disabled ? ' past' : '');
    mount(b, h('span', { class: 'sch-av-e' }, MARK[v][0]), h('small', MARK[v][1]));
    b.setAttribute('aria-label', MARK[v][1]);
  };
  grid.append(h('div', { class: 'sch-av-corner' }), ...types.map(st => withC(h('div', { class: 'sch-av-h' }, h('span', shiftEmoji(st)), h('b', st.name), hrsEl(st)), st.color)));
  const today = bakeryToday();
  for (const d of days) {
    const i = ui.dayOfWeek(d);
    const gone = d < today;
    grid.append(h('button', {
      class: 'sch-av-day' + (gone ? ' past' : ''), title: 'לחיצה: כל היום "לא יכול"', disabled: gone,
      onClick: () => {
        const keys = types.map(st => d + '|' + st.id);
        const allNo = keys.every(k => dr.marks[k] === 'no');
        keys.forEach(k => { if (allNo) delete dr.marks[k]; else dr.marks[k] = 'no'; paintCell(cells[k], k); });
        ui.haptic(10); dirty();
      },
    }, h('b', ui.DAYS_SHORT[i]), h('small', { class: 'num' }, dm(d))));
    for (const st of types) {
      const k = d + '|' + st.id;
      const b = h('button', { class: 'sch-av-cell', disabled: gone, onClick: () => {
        const v = NEXT[dr.marks[k] || ''];
        if (v) dr.marks[k] = v; else delete dr.marks[k];
        paintCell(b, k); b.classList.add('tap'); ui.haptic(8); dirty();
      } });
      cells[k] = b; paintCell(b, k); if (gone) b.classList.add('past'); grid.append(b);
    }
  }
  const note = h('textarea', { rows: 3, placeholder: 'משהו שחשוב לדעת? למשל: ביום שני יש לי מבחן, בחמישי רק עד 20:00…', onInput: ev => { dr.note = ev.target.value; dirty(); } });
  note.value = dr.note;
  const submit = () => {
    ctx.store.put('avail', { ...ctx.store.get('avail', dr.key), id: dr.key, weekStart: ws, empId: who.id, marks: { ...dr.marks }, note: dr.note.trim(), submittedAt: new Date().toISOString(), submittedBy: me.name || '' });
    dr.dirty = false; keepDraft(ctx, dr);
    ui.haptic(20);
    toast(who.id === me.id ? 'קיבלנו! תודה 🙏' : `נשמר בשם ${firstName(who.name)} ✓`, { kind: 'ok' });
  };
  el.append(card(
    h('div', { class: 'card-head' }, h('h3', who.id === me.id ? 'מתי נוח לך?' : `האילוצים של ${firstName(who.name)}`), stat),
    h('p', { class: 'muted sch-av-help' }, 'לוחצים על משבצת: ⚪ אפשר ← 🔴 לא יכול ← 🟢 מעדיף. לחיצה על היום מסמנת את כולו.'),
    grid,
    h('label', { class: 'field sch-av-note' }, h('span', { class: 'field-label' }, 'הערה'), note),
    h('button', { class: 'btn primary big', onClick: submit }, doc && doc.submittedAt ? 'עדכון ההגשה' : 'הגשה ✓')));

  if (mgr) {
    // people with "max 0 shifts" are not scheduled, so they are not chased for constraints
    const emps = ctx.employees().filter(e => maxOf(e) > 0);
    const subs = emps.map(e => ({ e, d: ctx.store.get('avail', `${ws}_${e.id}`) }));
    const done = subs.filter(s => s.d && s.d.submittedAt), miss = subs.filter(s => !(s.d && s.d.submittedAt));
    // nobody reminds themselves: the manager's own row opens their grid instead
    const others = miss.filter(s => s.e.id !== me.id);
    const remind = e => `היי ${firstName(e.name)} 👋 מחכים לאילוצים שלך ל${weekLabel(ws) || 'שבוע'} ${dm(ws)}-${dm(days[6])} 🙏\nלוקח דקה: ${appLink('schedule/avail/' + ws)}`;
    const pick = e => { S.availFor = e.id === me.id ? null : e.id; paint(); window.scrollTo({ top: 0, behavior: 'smooth' }); };
    el.append(section(`מי הגיש · ${done.length}/${emps.length}`,
      card(
        h('div', { class: 'row sch-subs-head' }, ui.ring(emps.length ? done.length / emps.length : 0, `${done.length}/${emps.length}`, 58),
          h('div', { class: 'grow' }, h('b', miss.length ? `חסרים עוד ${miss.length}` : 'כולם הגישו! 🎉'), h('div', { class: 'muted' }, 'לחיצה על שם פותחת את האילוצים שלו/ה')),
          others.length > 1 ? h('button', { class: 'btn wa sm', onClick: () => ui.openWhatsApp('', `🗓️ תזכורת: אילוצים ל${weekLabel(ws) || 'שבוע'} ${dm(ws)}-${dm(days[6])}\nעוד לא הגישו: ${others.map(s => firstName(s.e.name)).join(', ')} 🙏\n${appLink('schedule/avail')}`) }, 'תזכורת לקבוצה') : null),
        h('div', { class: 'list' },
          miss.map(({ e }) => h('div', { class: 'li sch-sub-li' },
            h('button', { class: 'sch-sub-who', onClick: () => pick(e) }, avatar(e.name, e.color), h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, e.name), h('div', { class: 'li-sub' }, 'עוד לא הגיש/ה'))),
            e.id === me.id ? h('button', { class: 'btn ghost sm', onClick: () => pick(e) }, 'למלא')
              : h('button', { class: 'btn wa sm', onClick: () => ui.openWhatsApp(e.phone, remind(e)) }, e.phone ? 'תזכורת' : 'ווצאפ'))),
          done.map(({ e, d }) => {
            const v = Object.values(d.marks || {});
            return h('div', { class: 'li sch-sub-li' },
              h('button', { class: 'sch-sub-who', onClick: () => pick(e) }, avatar(e.name, e.color),
                h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, e.name, ' ✓'),
                  h('div', { class: 'li-sub' }, `🔴 ${v.filter(x => x === 'no').length} · 🟢 ${v.filter(x => x === 'prefer').length} · ${ui.relTime(d.submittedAt)}`),
                  d.note ? h('div', { class: 'sch-swap-note' }, '📝 ', d.note) : null)),
              pill('הגיש/ה', 'ok'));
          })))));
  }
}
