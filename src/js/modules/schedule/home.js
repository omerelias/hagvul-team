// The schedule outside its own screen: the home cards, and what other modules ask (who works on a day, my next shift).
import * as ui from '../../ui/index.js';
import { noLimits } from './avail.js';
import { S, canSee, everPublished, getTypes, isPub, liveSwap, maxOf, needOf, swapAhead } from './data.js';
import { managerCard } from './home-manager.js';
import { withWhom } from './mates.js';
import { myWeekCard } from './mine.js';
import { mySwapsCard } from './my-swaps.js';
import { hrsEl, smAvatar, withC } from './parts.js';
import { approveSwap, inThatShift, swapCard, takeSwap } from './swaps.js';
import { at, bakeryToday, dm, durText, firstName, interval, isNight, shiftEmoji } from './time.js';

const { h, avatar, pill } = ui;

// staff only see published weeks (a draft is still in the oven), managers see everything.
// shiftsOn(ctx, date, { publishedOnly: true }) hides drafts for managers too (team-facing screens).
export function shiftsOn(ctx, dateISO, { publishedOnly = false } = {}) {
  if (!dateISO) return [];
  const ws = ui.weekStart(dateISO);
  if (publishedOnly ? !isPub(ctx, ws) : !canSee(ctx, ws)) return [];
  const types = getTypes(ctx);
  const all = Object.fromEntries(ctx.employees().map(e => [e.id, e]));
  const list = ctx.store.list('assign').filter(a => a.date === dateISO);
  return types.map(st => ({
    shift: at(st, dateISO),
    emps: list.filter(a => a.shiftId === st.id).map(a => all[a.empId]).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, 'he')),
  }));
}
export function myNextShift(ctx) {
  const me = ctx.me && ctx.me();
  if (!me) return null;
  const now = Date.now();
  const today = ui.todayISO();
  const from = ui.addDays(today, -1), to = ui.addDays(today, 28);
  const types = Object.fromEntries(getTypes(ctx).map(t => [t.id, t]));
  const seen = {};
  let best = null;
  for (const a of ctx.store.list('assign')) {
    if (a.empId !== me.id || a.date < from || a.date > to) continue;
    const st = types[a.shiftId];
    if (!st) continue;
    const ws = ui.weekStart(a.date);
    if (!(seen[ws] ??= canSee(ctx, ws))) continue;
    const [s, e] = interval(a.date, st);
    if (e <= now) continue;
    if (!best || s < best.start) best = { date: a.date, shift: at(st, a.date), start: s, end: e, live: s <= now, assignId: a.id };
  }
  return best;
}

function nextShiftCard(ctx, nx) {
  const st = nx.shift;
  const me = ctx.me() || {};
  const today = ui.todayISO(), tomorrow = ui.addDays(today, 1);
  const all = Object.fromEntries(ctx.employees().map(e => [e.id, e]));
  const co = ctx.store.list('assign').filter(a => a.date === nx.date && a.shiftId === st.id && a.empId !== me.id).map(a => all[a.empId]).filter(Boolean);
  const when = nx.live ? 'עכשיו במשמרת' : nx.date === today ? (isNight(st) ? 'הלילה' : 'היום') : nx.date === tomorrow ? 'מחר' : `ביום ${ui.DAYS[ui.dayOfWeek(nx.date)]}`;
  const cd = h('div', { class: 'sch-count' });
  const tick = () => {
    const now = Date.now();
    cd.textContent = nx.live ? `נגמר בעוד ${durText(nx.end - now)}` : `בעוד ${durText(nx.start - now)}`;
  };
  tick();
  const t = setInterval(() => { if (!cd.isConnected) { clearInterval(t); return; } tick(); }, 30000);
  const el = h('div', { class: 'card m-schedule sch-next' + (nx.live ? ' live' : ''), role: 'button', onClick: () => { S.ws = ui.weekStart(nx.date); S.day = ui.dayOfWeek(nx.date); S.view = ctx.isManager() ? 'day' : 'mine'; ctx.nav('schedule'); } },
    h('div', { class: 'sch-next-k' }, nx.live ? h('span', { class: 'sch-live' }, 'המשמרת שלך') : 'המשמרת הבאה שלך', !isPub(ctx, ui.weekStart(nx.date)) ? pill('טיוטה', 'warn') : null, h('span', { class: 'grow' }), cd),
    h('div', { class: 'sch-next-row' },
      h('div', { class: 'sch-next-emoji' }, shiftEmoji(st)),
      h('div', { class: 'grow' },
        h('div', { class: 'sch-next-when' }, `${when} · ${st.name}`),
        h('div', { class: 'sch-next-sub' }, `יום ${ui.DAYS[ui.dayOfWeek(nx.date)]} ${dm(nx.date)} · `, hrsEl(st)))),
    h('div', { class: 'sch-next-co' }, co.length ? [
      h('span', { class: 'sch-stack' }, co.slice(0, 5).map(e => avatar(e.name, e.color))),
      h('span', { class: 'muted' }, 'עם ', withWhom(ctx, nx.date, st.id))] : h('span', { class: 'muted' }, 'עוד לא שובצו איתך אחרים')));
  return withC(el, st.color);
}

function todayCard(ctx) {
  const today = ui.todayISO(), y = ui.addDays(today, -1), now = Date.now();
  const types = getTypes(ctx);
  if (!types.length) return null;
  const meId = (ctx.me() || {}).id;
  const mgr = ctx.isManager(), begun = everPublished(ctx);
  const rows = [];
  if (canSee(ctx, ui.weekStart(y))) for (const r of shiftsOn(ctx, y)) { const [, e] = interval(y, r.shift); if (e > now && r.emps.length) rows.push({ ...r, date: y, live: true, from: 'מאתמול' }); }
  if (canSee(ctx, ui.weekStart(today))) for (const r of shiftsOn(ctx, today)) {
    const [s, e] = interval(today, r.shift), live = now >= s && now < e;
    // an empty shift is news only for a manager, and only while it is running or still ahead
    if (!r.emps.length && !(mgr && begun && e > now && needOf(r.shift, today))) continue;
    rows.push({ ...r, date: today, live, past: e <= now });
  }
  if (!rows.length) return null;
  return h('div', { class: 'card m-schedule sch-todayw', onClick: () => { S.ws = ui.weekStart(bakeryToday()); S.day = ui.dayOfWeek(bakeryToday()); S.view = 'day'; ctx.nav('schedule'); } },
    h('div', { class: 'card-head' }, h('h3', '🥖 היום במאפייה'), h('span', { class: 'muted' }, `יום ${ui.DAYS[ui.dayOfWeek(today)]}`)),
    rows.map(r => withC(h('div', { class: 'sch-tw-row' + (r.live ? ' live' : '') + (r.past ? ' past' : '') },
      h('div', { class: 'sch-tw-st' }, h('span', { class: 'sch-tw-e' }, shiftEmoji(r.shift)),
        h('div', null, h('b', r.shift.name), h('div', { class: 'sch-tw-h' }, hrsEl(r.shift), r.from ? ` · ${r.from}` : ''))),
      h('div', { class: 'sch-tw-ppl' }, r.emps.length ? r.emps.map(e => h('span', { class: 'sch-tw-p' + (e.id === meId ? ' me' : '') }, smAvatar(e.name, e.color), firstName(e.name))) : h('span', { class: 'sch-tw-none' }, r.live ? 'אין אף אחד במשמרת! 😬' : 'עוד אף אחד לא משובץ')),
      r.live ? h('span', { class: 'sch-live sch-tw-live', title: 'עכשיו' }) : null), r.shift.color)));
}

function swapsCard(ctx) {
  const mgr = ctx.isManager();
  const me = ctx.me() || {};
  const all = ctx.store.list('swaps').filter(s => swapAhead(ctx, s)).sort((a, b) => a.date.localeCompare(b.date));
  const pending = mgr ? all.filter(s => s.status === 'taken') : [];
  const open = all.filter(s => s.status === 'open' && s.fromEmp !== me.id && !inThatShift(ctx, s, me.id));
  if (!pending.length && !open.length) return null;
  const stop = fn => ev => { ev.stopPropagation(); fn(); };
  return h('div', { class: 'card m-schedule sch-swapw', onClick: () => ctx.nav('schedule/swaps') },
    h('div', { class: 'card-head' }, h('h3', '🔁 החלפות משמרת'), h('span', { class: 'badge' }, String(pending.length + open.length))),
    pending.slice(0, 3).map(sw => swapCard(ctx, sw, [h('button', { class: 'btn primary sm', onClick: stop(() => approveSwap(ctx, sw)) }, 'אישור ✓')], { compact: true })),
    open.slice(0, 3).map(sw => swapCard(ctx, sw, [h('button', { class: 'btn gold sm', onClick: stop(() => takeSwap(ctx, sw)) }, '🙋 אני אקח')], { compact: true })),
    pending.length + open.length > 6 ? h('div', { class: 'muted' }, 'ועוד…') : null);
}

function availNudge(ctx) {
  const me = ctx.me();
  if (!me || maxOf(me) === 0 || !getTypes(ctx).length || (ctx.isManager() && !everPublished(ctx))) return null;
  const dow = ui.dayOfWeek(ui.todayISO());
  if (dow < 3) return null; // remind from Wednesday
  const nextWs = ui.addDays(ui.weekStart(), 7);
  if (isPub(ctx, nextWs) || (ctx.store.get('avail', `${nextWs}_${me.id}`) || {}).submittedAt) return null;
  return h('div', { class: 'card warn m-schedule sch-nudge', onClick: () => { S.availWs = nextWs; S.availFor = null; ctx.nav('schedule/avail'); } },
    h('span', { class: 'sch-nudge-e' }, '✋'),
    h('div', { class: 'grow' }, h('b', 'מתי נוח לך בשבוע הבא?'), h('div', { class: 'muted' }, 'עוד לא הוגשו אילוצים. לוקח דקה'),
      h('div', { class: 'mn-nudge-acts' }, h('button', { class: 'btn primary' }, 'למלא'),
        h('button', { class: 'btn ghost', onClick: ev => { ev.stopPropagation(); noLimits(ctx, nextWs, me.id); } }, '👍 אין לי מגבלות'))));
}

export function widgets(ctx) {
  try {
    if (!ctx.me()) return [];
    const out = [];
    // for staff the first thing at home; a manager sees it only when a colleague moved their shifts
    const wk = myWeekCard(ctx);
    if (wk) out.push({ order: 1, el: wk });
    const ms = mySwapsCard(ctx);
    if (ms) out.push({ order: 11, el: ms });
    const nx = myNextShift(ctx);
    if (nx && nx.start - Date.now() < 8 * 86400e3) out.push({ order: 12, el: nextShiftCard(ctx, nx) });
    const sw = swapsCard(ctx);
    if (sw) out.push({ order: 20, el: sw });
    const nudge = availNudge(ctx);
    if (nudge) out.push({ order: 24, el: nudge });
    const td = todayCard(ctx);
    if (td) out.push({ order: 30, el: td });
    const inst = ctx.installCard && ctx.installCard(); // (order: below what matters, but never folded away)
    if (inst) out.push({ order: 39, el: inst });
    if (ctx.isManager()) { const m = managerCard(ctx); if (m) out.push({ order: m.order || 40, el: m }); }
    return out;
  } catch (e) { console.error('schedule widgets', e); return []; }
}
export function quick() {
  return [{ emoji: '📅', label: 'הסידור שלי', run: ctx => {
    // this week still in the oven for staff? open on the week of my next shift instead of an empty screen
    let t = bakeryToday();
    if (!canSee(ctx, ui.weekStart(t))) { const nx = myNextShift(ctx); if (nx) t = nx.date; }
    S.ws = ui.weekStart(t); S.day = ui.dayOfWeek(t); S.view = 'mine'; ctx.nav('schedule');
  } }];
}
export function badge(ctx) {
  try {
    return ctx.isManager() ? ctx.store.list('swaps').filter(s => liveSwap(s) && swapAhead(ctx, s)).length || null : null;
  } catch { return null; }
}
