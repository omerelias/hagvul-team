// The "שעות" tab: hours per person for a week or a month, and the CSV for the payroll.
import * as ui from '../../ui/index.js';
import { S, isPub, typesEver } from './data.js';
import { hrsEl, shiftIcon, weekNav, withC } from './parts.js';
import { at, dm, durH, fmtH, interval, isNight, monthName, rangeLabel, toMin } from './time.js';

const { h, toast, avatar, section, card, empty } = ui;

export function viewHours(el, ctx, paint) {
  const mgr = ctx.isManager();
  const me = ctx.me() || {};
  if (!S.hAnchor) S.hAnchor = ui.todayISO();
  const types = typesEver(ctx);
  let from, to, label;
  if (S.hMode === 'week') { from = ui.weekStart(S.hAnchor); to = ui.addDays(from, 6); label = rangeLabel(from); }
  else { const d = ui.parseISO(S.hAnchor); from = ui.isoDate(new Date(d.getFullYear(), d.getMonth(), 1)); to = ui.isoDate(new Date(d.getFullYear(), d.getMonth() + 1, 0)); label = `${monthName(d)} ${d.getFullYear()}`; }
  const move = n => {
    if (S.hMode === 'week') S.hAnchor = ui.addDays(S.hAnchor, 7 * n);
    else { const d = ui.parseISO(S.hAnchor); S.hAnchor = ui.isoDate(new Date(d.getFullYear(), d.getMonth() + n, 1)); }
    paint();
  };
  const seg = h('div', { class: 'sch-seg' },
    h('button', { class: S.hMode === 'week' ? 'on' : '', onClick: () => { S.hMode = 'week'; paint(); } }, 'שבוע'),
    h('button', { class: S.hMode === 'month' ? 'on' : '', onClick: () => { S.hMode = 'month'; paint(); } }, 'חודש'));
  el.append(h('div', { class: 'sch-hours-top' }, seg));
  el.append(weekNav(from, label, () => move(-1), () => move(1), null));
  const pubCache = {};
  const visiblePub = a => (pubCache[ui.weekStart(a.date)] ??= isPub(ctx, ui.weekStart(a.date)));
  const visible = a => mgr || visiblePub(a);
  const list = ctx.store.list('assign').filter(a => a.date >= from && a.date <= to && types[a.shiftId] && visible(a))
    .sort((a, b) => a.date.localeCompare(b.date) || toMin(at(types[a.shiftId], a.date).start) - toMin(at(types[b.shiftId], b.date).start));
  const now = Date.now();
  const agg = {};
  for (const a of list) {
    if (!mgr && a.empId !== me.id) continue;
    const st = at(types[a.shiftId], a.date);
    const g = agg[a.empId] ||= { shifts: 0, nights: 0, hours: 0, ahead: 0 };
    const hh = durH(st);
    g.shifts++; g.hours += hh; if (isNight(st)) g.nights++;
    if (interval(a.date, st)[0] > now) g.ahead += hh; // not started yet (a shift running now is already under way)
  }
  const all = Object.fromEntries(ctx.allEmployees().map(e => [e.id, e]));
  const people = (mgr ? [...new Set([...ctx.employees().map(e => e.id), ...Object.keys(agg)])] : [me.id])
    .map(id => ({ e: all[id] || { id, name: '?' }, g: agg[id] || { shifts: 0, nights: 0, hours: 0, ahead: 0 } }))
    .sort((a, b) => b.g.hours - a.g.hours || a.e.name.localeCompare(b.e.name, 'he'));
  const tot = people.reduce((s, p) => ({ h: s.h + p.g.hours, n: s.n + p.g.shifts, ni: s.ni + p.g.nights }), { h: 0, n: 0, ni: 0 });
  el.append(h('div', { class: 'kpis sch-kpis' },
    h('div', { class: 'kpi' }, h('b', null, fmtH(tot.h)), h('span', mgr ? 'שעות צוות' : 'השעות שלך')),
    h('div', { class: 'kpi' }, h('b', null, String(tot.n)), h('span', 'משמרות')),
    h('div', { class: 'kpi' }, h('b', null, String(tot.ni)), h('span', 'לילות'))));
  const maxH = Math.max(1, ...people.map(p => p.g.hours));
  // a manager's totals include weeks still in draft: say so, payroll should not be surprised
  const draftN = mgr ? list.filter(a => !visiblePub(a)).length : 0;
  el.append(card(
    h('div', { class: 'card-head' }, h('h3', mgr ? 'לפי עובד/ת' : 'הסיכום שלך'),
      h('button', { class: 'btn ghost sch-csv', onClick: () => exportCsv(ctx, from, to, list.filter(a => mgr || a.empId === me.id), types, all, people, visiblePub) }, ui.icon('download'), 'CSV')),
    draftN ? h('p', { class: 'muted sch-h-draft' }, `כולל ${draftN === 1 ? 'שיבוץ אחד' : `${draftN} שיבוצים`} משבוע שעוד בטיוטה (לא פורסם)`) : null,
    people.length ? h('div', { class: 'list' }, people.map(({ e, g }) => h('div', { class: 'li sch-h-li' },
      avatar(e.name, e.color),
      h('div', { class: 'li-main' },
        h('div', { class: 'li-title' }, e.name),
        h('div', { class: 'li-sub' }, `${g.shifts} משמרות`, g.nights ? ` · ${g.nights} לילות` : '', g.ahead && g.ahead < g.hours ? ` · ${fmtH(g.ahead)} שע׳ עוד לפנינו` : g.ahead && g.hours ? ' · הכול עוד לפנינו' : ''),
        g.hours > 0 && h('div', { class: 'sch-bar' }, h('i', { style: { width: (g.hours / maxH * 100) + '%' } }))),
      h('div', { class: 'sch-h-val' }, h('b', { class: 'num' }, fmtH(g.hours)), h('small', 'שע׳'))))) : empty('clock', 'אין עדיין שעות בתקופה הזו.')));
  if (!mgr) {
    const mine = list.filter(a => a.empId === me.id);
    if (mine.length) el.append(section('המשמרות שלי', card(h('div', { class: 'list' }, mine.map(a => {
      const st = at(types[a.shiftId], a.date);
      return withC(h('div', { class: 'li sch-h-shift' }, shiftIcon(st),
        h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, `${st.name} · יום ${ui.DAYS[ui.dayOfWeek(a.date)]} `, h('span', { class: 'num' }, dm(a.date))), h('div', { class: 'li-sub' }, hrsEl(st))),
        h('b', { class: 'num' }, fmtH(durH(st)))), st.color);
    })))));
  }
}

function exportCsv(ctx, from, to, list, types, all, people, isPubA = () => true) {
  const q = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = [['שם', 'משמרות', 'לילות', 'שעות'], ...people.map(p => [p.e.name, p.g.shifts, p.g.nights, fmtH(p.g.hours)]), [],
    ['תאריך', 'יום', 'משמרת', 'התחלה', 'סיום', 'שעות', 'עובד/ת', 'תפקיד', 'סטטוס'],
    ...list.map(a => { const st = at(types[a.shiftId], a.date); return [a.date, ui.DAYS[ui.dayOfWeek(a.date)], st.name, st.start, st.end, fmtH(durH(st)), (all[a.empId] || {}).name || '?', a.job || '', isPubA(a) ? 'פורסם' : 'טיוטה']; })];
  ui.download(`hagvul-hours-${from}_${to}.csv`, '\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
  toast('הקובץ ירד', { kind: 'ok' });
}
