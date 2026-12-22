// The "סידור" tab: one week, day by day or as a table.
import * as ui from '../../ui/index.js';
import { openAuto } from './auto.js';
import { S, buildData, isPub, needOf, weekDoc } from './data.js';
import { weekStatus } from './knows.js';
import { hrsEl, smAvatar, weekNav, withC } from './parts.js';
import { viewMine } from './mine.js';
import { openPicker, openShiftSheet } from './shift-sheets.js';
import { at, bakeryToday, dm, durH, firstName, fmtH, hoursIn, interval, plural, shiftEmoji, upcoming } from './time.js';
import { createDefaults, editType } from './types.js';
import { openMore, openPublish } from './week-actions.js';

const { h, empty, pill } = ui;

export function viewWeek(el, ctx, paint) {
  const mgr = ctx.isManager();
  const me = ctx.me() || {};
  const ws = S.ws;
  const D = buildData(ctx, ws);
  const wk = weekDoc(ctx, ws) || {};
  const pub = !!wk.published;
  const go = n => { S.ws = ui.addDays(S.ws, 7 * n); S.swipe = n; S.gridX = null; paint(); };
  const toToday = () => { const t = bakeryToday(); S.ws = ui.weekStart(t); S.day = ui.dayOfWeek(t); S.gridX = null; paint(); };
  const status = D.types.length && (mgr || pub) ? (pub ? pill('✓ פורסם', 'ok') : pill('טיוטה', 'warn')) : null;
  el.append(weekNav(ws, null, () => go(-1), () => go(1), toToday, status));
  if (S.view === 'mine') { viewMine(el, ctx, paint); return; }

  if (!D.types.length) {
    el.append(mgr
      ? empty('🕰️', 'עוד אין משמרות מוגדרות. נתחיל מהבסיס?', h('div', { class: 'sch-empty-acts' },
        h('button', { class: 'btn primary big', onClick: () => createDefaults(ctx) }, '☀️ בוקר · 🌇 ערב · 🌙 לילה'),
        h('button', { class: 'btn ghost', onClick: () => editType(ctx, null) }, 'משמרת בהתאמה אישית')))
      : empty('🕰️', 'המשמרות עוד לא הוגדרו. בקרוב הסידור יופיע כאן!'));
    return;
  }
  if (!mgr && !pub) {
    const nextPub = isPub(ctx, ui.addDays(ws, 7));
    el.append(h('div', { class: 'card framed sch-oven' },
      h('div', { class: 'sch-oven-emoji' }, '🔥'),
      h('h3', 'הסידור עוד לא פורסם'),
      h('p', { class: 'muted' }, 'הוא עוד בתנור. ברגע שיצא, הוא יופיע כאן ותקבלו הודעה בקבוצה.'),
      h('div', { class: 'row wrap sch-oven-acts' },
        h('button', { class: 'btn primary', onClick: () => ctx.nav('schedule/avail') }, '✋ להגשת אילוצים'),
        nextPub ? h('button', { class: 'btn ghost', onClick: () => go(1) }, 'לשבוע הבא ›') : null)));
    return;
  }

  if (mgr) {
    const changed = pub && weekStatus(ctx, ws).changed.length;
    el.append(h('div', { class: 'sch-actions' },
      h('button', { class: 'btn gold', onClick: () => openAuto(ctx, ws) }, '✨ שיבוץ אוטומטי'),
      pub ? h('button', { class: 'btn wa', onClick: () => openPublish(ctx, ws) }, '📲 שליחה בווצאפ')
        : h('button', { class: 'btn primary', onClick: () => openPublish(ctx, ws) }, '📣 פרסום הסידור'),
      h('button', { class: 'sch-more', 'aria-label': 'עוד פעולות', onClick: () => openMore(ctx, ws, paint) }, '⋯')));
    if (changed) el.append(h('div', { class: 'sch-banner warn' }, '✏️ היו שינויים אחרי הפרסום', h('button', { class: 'btn sm wa', onClick: () => openPublish(ctx, ws) }, 'לשלוח עדכון')));
    if (!pub) el.append(h('div', { class: 'sch-banner' }, '👀 טיוטה · העובדים עוד לא רואים את השבוע הזה'));
  }
  if (wk.note) el.append(h('div', { class: 'sch-banner note' }, '📝 ', wk.note));

  const mine = D.week.filter(a => a.empId === me.id).sort((a, b) => a.date.localeCompare(b.date));
  const viewToggle = h('div', { class: 'sch-seg' },
    h('button', { class: S.view === 'day' ? 'on' : '', onClick: () => { S.view = 'day'; localStorage.setItem('hg:sch:view', 'day'); paint(); } }, 'לפי יום'),
    h('button', { class: S.view === 'grid' ? 'on' : '', onClick: () => { S.view = 'grid'; localStorage.setItem('hg:sch:view', 'grid'); paint(); } }, 'כל השבוע'));
  el.append(h('div', { class: 'sch-bar-row' },
    mine.length ? h('div', { class: 'sch-mine' }, '🙋 ',
      h('b', null, plural(mine.length, 'משמרת אחת', 'משמרות')), ` · ${fmtH(mine.reduce((s, a) => s + durH(at(D.tById[a.shiftId], a.date)), 0))} שע׳`)
      : h('div', { class: 'sch-mine muted' }, mgr ? '' : 'השבוע אין לך משמרות 🌴'),
    viewToggle));

  el.append(S.view === 'grid' ? gridView(ctx, D) : dayView(ctx, D, paint));

  if (mgr && !D.week.length) {
    el.append(h('div', { class: 'card framed sch-hint' },
      h('div', { class: 'sch-hint-emoji' }, '✨'),
      h('div', { class: 'grow' }, h('b', 'השבוע עוד ריק'), h('div', { class: 'muted' }, 'השיבוץ האוטומטי ממלא אותו בשניות, לפי האילוצים, ומחלק שעות בהגינות.')),
      h('button', { class: 'btn gold sm', onClick: () => openAuto(ctx, ws) }, 'לשבץ')));
  }
}

function dayView(ctx, D, paint) {
  const mgr = ctx.isManager();
  const meId = (ctx.me() || {}).id;
  const today = ui.todayISO();
  const strip = h('div', { class: 'sch-strip', role: 'tablist' }, D.days.map((d, i) => {
    let dot = null;
    if (mgr) {
      let need = 0, have = 0;
      for (const st of D.types) { if (interval(d, st)[1] <= Date.now()) continue; const n = needOf(st, d), c = (D.cell[d + '|' + st.id] || []).length; need += n; have += Math.min(c, n); }
      if (need) dot = h('i', { class: have >= need ? 'ok' : 'bad' });
    } else if (D.week.some(a => a.date === d && a.empId === meId)) dot = h('i', { class: 'me' });
    return h('button', {
      class: 'sch-day' + (i === S.day ? ' on' : '') + (d === today ? ' today' : '') + (d < today ? ' past' : ''), role: 'tab', 'aria-selected': i === S.day ? 'true' : 'false',
      onClick: () => { if (i === S.day) return; S.swipe = i > S.day ? 1 : -1; S.day = i; ui.haptic(5); paint(); },
    }, h('span', ui.DAYS_SHORT[i]), h('b', null, String(ui.parseISO(d).getDate())), dot);
  }));
  const date = D.days[S.day];
  const list = h('div', { class: 'sch-dayview' + (S.swipe > 0 ? ' in-next' : S.swipe < 0 ? ' in-prev' : '') });
  S.swipe = 0;
  list.append(h('div', { class: 'sch-day-title' }, `יום ${ui.DAYS[S.day]} `, h('span', { class: 'num' }, dm(date)), date === today ? pill('היום', 'gold') : null));
  let anything = false;
  for (const st of D.types) {
    const c = shiftCard(ctx, D, date, st);
    if (c) { list.append(c); anything = true; }
  }
  if (!anything) list.append(empty('😴', 'אין משמרות ביום הזה.'));
  const wrap = h('div', { class: 'sch-daywrap' }, strip, list);
  let x0 = null, y0 = 0;
  wrap.addEventListener('touchstart', e => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; }, { passive: true });
  wrap.addEventListener('touchend', e => {
    if (x0 == null) return;
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    x0 = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const n = dx > 0 ? 1 : -1; // RTL: the next day sits to the left, so a swipe to the right brings it in
    let i = S.day + n;
    if (i > 6) { S.ws = ui.addDays(S.ws, 7); i = 0; }
    if (i < 0) { S.ws = ui.addDays(S.ws, -7); i = 6; }
    S.day = i; S.swipe = n; ui.haptic(6); paint();
  }, { passive: true });
  return wrap;
}

function personChip(ctx, D, a) {
  const e = D.eById[a.empId] || { name: '?' };
  const meId = (ctx.me() || {}).id;
  const t = S.recent.get(a.id);
  const pop = t && Date.now() - t < 2500;
  if (t && !pop) S.recent.delete(a.id);
  const gone = !D.activeIds.has(a.empId);
  const el = h('span', { class: 'sch-chip' + (a.empId === meId ? ' me' : '') + (pop ? ' pop' : '') + (gone ? ' gone' : ''), title: gone ? 'כבר לא בצוות' : e.name },
    smAvatar(e.name, e.color), h('span', { class: 'sch-chip-n' }, e.name),
    a.job ? h('small', a.job) : null,
    D.swaps[a.id] ? h('span', { class: 'sch-chip-sw', title: 'מחפש/ת החלפה' }, '🔁') : null);
  if (pop) el.style.animationDelay = Math.max(0, t - Date.now()) + 'ms';
  return el;
}

function shiftCard(ctx, D, date, st0) {
  const st = at(st0, date);
  const mgr = ctx.isManager();
  const meId = (ctx.me() || {}).id;
  const list = D.cell[date + '|' + st.id] || [];
  const ghosts = mgr ? D.ghost[date + '|' + st.id] || [] : [];
  const n = needOf(st, date), have = list.length;
  if (!n && !have && !mgr) return null;
  const [s, e] = interval(date, st);
  const now = Date.now();
  const live = now >= s && now < e, past = e <= now;
  const mine = list.some(a => a.empId === meId);
  const open = () => (mgr ? openPicker(ctx, date, st) : openShiftSheet(ctx, date, st));
  const holes = Math.max(0, n - have);
  const c = h('div', {
    class: 'card sch-shift' + (live ? ' live' : '') + (past ? ' past' : '') + (mine ? ' mine' : '') + (!n && !have ? ' off' : ''),
    role: 'button', tabindex: '0', onClick: open, onKeydown: ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); } },
  },
  h('div', { class: 'sch-shift-top' },
    h('div', { class: 'sch-emoji' }, shiftEmoji(st)),
    h('div', { class: 'grow' },
      h('div', { class: 'sch-shift-name' }, st.name, live ? h('span', { class: 'sch-live' }, 'עכשיו') : null, mine ? h('span', { class: 'sch-mine-tag' }, 'את/ה כאן') : null),
      h('div', { class: 'sch-shift-sub' }, hrsEl(st), h('span', { class: 'muted' }, ` · ${fmtH(durH(st))} שע׳`))),
    n || have ? h('div', { class: 'sch-need ' + (past ? 'done' : have < n ? 'under' : have > n ? 'over' : 'full'), title: `${have} מתוך ${n}` }, h('span', { class: 'num' }, `${have}/${n}`)) : h('span', { class: 'muted sch-off' }, 'סגור')),
  have || holes || ghosts.length ? h('div', { class: 'sch-people' },
    list.map(a => personChip(ctx, D, a)),
    ghosts.map(a => personChip(ctx, D, a)),
    Array.from({ length: past ? 0 : holes }, () => h('span', { class: 'sch-chip hole' }, h('span', { class: 'sch-hole-av' }, '+'), mgr ? 'לשבץ' : 'חסר'))) : null);
  return withC(c, st.color);
}

function gridView(ctx, D) {
  const mgr = ctx.isManager();
  const meId = (ctx.me() || {}).id;
  const today = ui.todayISO();
  const table = h('table', { class: 'sch-grid' },
    h('thead', h('tr', h('th', { class: 'sch-corner' }, 'משמרת'),
      D.days.map((d, i) => h('th', { class: d === today ? 'today' : '' }, h('span', ui.DAYS_SHORT[i]), h('b', null, String(ui.parseISO(d).getDate())))))),
    h('tbody', D.types.map(st => h('tr',
      withC(h('th', { class: 'sch-gst' }, h('div', { class: 'sch-gst-n' }, shiftEmoji(st), ' ', st.name), hoursIn(st, D.days).map((x, i) => h('div', null, hrsEl(x.st), i ? h('small', { class: 'muted' }, ' ' + x.days.map(d => ui.DAYS_SHORT[ui.dayOfWeek(d)]).join(' ')) : null))), st.color),
      D.days.map(d => {
        const list = D.cell[d + '|' + st.id] || [];
        const n = needOf(st, d), have = list.length;
        const open = () => (mgr ? openPicker(ctx, d, st) : openShiftSheet(ctx, d, st));
        const ended = !upcoming(d, st) && interval(d, st)[1] <= Date.now();
        return h('td', { class: [d === today ? 'today' : '', !n && !have ? 'off' : ended ? '' : have < n ? 'under' : 'full', ended ? 'past' : ''].join(' '), onClick: open },
          h('div', { class: 'sch-gcell' },
            [...list, ...(mgr ? D.ghost[d + '|' + st.id] || [] : [])].map(a => {
              const e = D.eById[a.empId] || { name: '?' };
              return withC(h('span', { class: 'sch-gname' + (a.empId === meId ? ' me' : '') + (D.swaps[a.id] ? ' sw' : '') + (D.activeIds.has(a.empId) ? '' : ' gone'), title: e.name }, firstName(e.name)), e.color || ui.colorFor(e.name));
            }),
            Array.from({ length: ended ? 0 : Math.max(0, n - have) }, () => h('span', { class: 'sch-gname hole' }, '＋')),
            n || have ? h('span', { class: 'sch-gneed num' }, `${have}/${n}`) : h('span', { class: 'sch-gneed' }, '—')));
      })))));
  const wrap = h('div', { class: 'sch-grid-wrap' }, table);
  wrap.addEventListener('scroll', () => { S.gridX = wrap.scrollLeft; }, { passive: true });
  requestAnimationFrame(() => {
    if (S.gridX != null) { wrap.scrollLeft = S.gridX; return; }
    const th = table.querySelector('thead th.today');
    if (th && wrap.scrollWidth > wrap.clientWidth) {
      const w = wrap.getBoundingClientRect(), t = th.getBoundingClientRect();
      const stick = (table.querySelector('.sch-corner') || th).getBoundingClientRect().width;
      wrap.scrollLeft += (t.left + t.width / 2) - (w.left + (w.width - stick) / 2);
    }
    S.gridX = wrap.scrollLeft;
  });
  return wrap;
}
