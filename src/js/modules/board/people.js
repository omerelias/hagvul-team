// People on the board: whose picture is next to a post, and who is on shift right now.
import * as ui from '../../ui/index.js';
import { firstName } from './posts.js';

const { h, avatar, todayISO, addDays, DAYS } = ui;

const schedule = ctx => { try { return ctx.module('schedule') || null; } catch { return null; } };
const toMin = s => { const [a, b] = String(s || '0:0').split(':').map(Number); return (a || 0) * 60 + (b || 0); };

export function whoAvatar(ctx, p, small) {
  if (p.byId === 'system') return h('span', { class: 'avatar bd-sys' + (small ? ' sm' : '') }, '🥖');
  const e = p.byId && ctx.store.get('employees', p.byId);
  const a = avatar(p.by || (e && e.name) || '?', e && e.color);
  if (small) a.classList.add('sm');
  return a;
}
export function empAvatar(ctx, id, small) {
  const e = ctx.store.get('employees', id);
  const a = avatar(e ? e.name : '?', e && e.color);
  if (small) a.classList.add('sm');
  return a;
}

// Which shifts are running right now (handles shifts that cross midnight). Never throws.
export function shiftsNow(ctx) {
  const sch = schedule(ctx);
  if (!sch || typeof sch.shiftsOn !== 'function') return null;
  const now = new Date(), mins = now.getHours() * 60 + now.getMinutes();
  const today = todayISO(), yest = addDays(today, -1);
  const out = [];
  for (const [date, isYest] of [[yest, true], [today, false]]) {
    let list = [];
    try { list = sch.shiftsOn(ctx, date) || []; } catch { list = []; }
    for (const it of list) {
      if (!it || !it.shift) continue;
      const s = toMin(it.shift.start), e = toMin(it.shift.end), cross = e <= s;
      const on = isYest ? (cross && mins < e) : (cross ? mins >= s : (mins >= s && mins < e));
      if (!on) continue;
      const start = ui.parseISO(date); start.setMinutes(s);
      out.push({ shift: it.shift, emps: (it.emps || []).filter(Boolean), date, start: start.getTime() });
    }
  }
  return out;
}
export function myShiftNow(ctx) {
  const m = ctx.me(); const cur = shiftsNow(ctx) || [];
  return cur.find(c => c.emps.some(e => e.id === m.id)) || null;
}

// the strip above the board: who is working now, or when my next shift is
export function shiftStrip(ctx) {
  const cur = shiftsNow(ctx);
  if (cur === null) return null;
  const m = ctx.me();
  const parts = [];
  const staffed = cur.filter(c => c.emps.length);
  if (staffed.length) {
    for (const c of staffed) {
      parts.push(h('div', { class: 'bd-sh' },
        h('span', { class: 'bd-sh-dot', style: { background: c.shift.color || 'var(--gold)' } }),
        h('b', c.shift.name || 'משמרת'),
        h('span', { class: 'bd-sh-hrs num' }, `${c.shift.start || ''}–${c.shift.end || ''}`),
        h('span', { class: 'bd-sh-emps' }, c.emps.slice(0, 6).map(e => {
          const a = avatar(e.name, e.color); a.classList.add('sm'); a.title = e.name; return a;
        })),
        h('span', { class: 'bd-sh-names' }, c.emps.map(e => (e.id === m.id ? 'אני' : firstName(e.name))).join(', '))));
    }
  }
  let next = null;
  if (!cur.some(c => c.emps.some(e => e.id === m.id))) {
    try { next = schedule(ctx).myNextShift ? schedule(ctx).myNextShift(ctx) : null; } catch { next = null; }
  }
  if (!parts.length && !next) return null;
  const nextTxt = next && next.shift ? (() => {
    const t = todayISO();
    const day = next.date === t ? 'היום' : next.date === addDays(t, 1) ? 'מחר' : `יום ${DAYS[ui.dayOfWeek(next.date)]}`;
    return `המשמרת הבאה שלך: ${day} · ${next.shift.name || ''} ${next.shift.start || ''}`;
  })() : null;
  return h('div', { class: 'bd-strip' },
    parts.length ? h('div', { class: 'bd-strip-lab' }, '🟢 במשמרת עכשיו') : null,
    parts,
    nextTxt ? h('div', { class: 'bd-strip-next' }, '🗓️ ', nextTxt) : null);
}
