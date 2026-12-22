// The form of one kind of shift. Opened from the list, or from one shift ({date}): then the first question is
// "only this day, or every week?".
// d = the draft, flat like the document; base = the document when the form opened. Only what differs is saved, and what a
// colleague changes meanwhile comes in wherever nothing was touched here.
import * as ui from '../../ui/index.js';
import { PALETTE, getTypes, needOf } from './data.js';
import { dayOf, dayRow, drawBar, gapText, layDay, needOn, overText } from './daybar.js';
import { IDEAS, full, looks, timePair } from './kind-parts.js';
import { afterSave, deleteType, hits, impactText, keepOrder } from './kind-save.js';
import { firstDay, saveKind } from './kinds.js';
import { at, dm, interval, shiftEmoji } from './time.js';

const { h, mount, toast, modal } = ui;
const WEEK = [0, 1, 2, 3, 4, 5, 6];
const NEW = 'new';
const span = v => (v ? { start: v.slice(0, 5), end: v.slice(6) } : null);
const text = v => `${v.start}-${v.end}`;
const equal = (a, b) => !Object.keys(ui.changedFields({ x: a }, { x: b })).length;

const flat = st => ({
  name: st.name || '', start: full(st.start), end: full(st.end), ...Object.fromEntries(WEEK.map(d => ['h' + d, st['h' + d] || ''])),
  need: WEEK.map(d => needOn(st, d)), color: st.color || PALETTE[0], emoji: st.emoji || '', jobs: [...(st.jobs || [])],
});
const common = need => need.reduce((a, b) => (need.filter(x => x === b).length > need.filter(x => x === a).length ? b : a));

export function editType(ctx, st0, { date } = {}) {
  const isNew = !st0, id = isNew ? NEW : st0.id;
  const now = () => (isNew ? null : ctx.store.get('shiftTypes', id));
  const others = getTypes(ctx);
  const st = isNew ? { name: '', start: '06:00', end: '14:00', color: PALETTE.find(c => !others.some(t => t.color === c)) || PALETTE[0], need: [2, 2, 2, 2, 2, 2, 2], jobs: [] } : now();
  if (!st) { toast('המשמרת הזו נמחקה בינתיים', { kind: 'warn' }); return; }
  let base = flat(st), d = flat(st), done = false, timed = false;
  const odd = n => new Set(WEEK.filter(w => n[w] !== common(n)));
  let every = common(d.need), own = odd(d.need), needDay = null, hrsDay = null, look = null; // look = the day in the picture
  let from; // undefined = as early as possible
  // one day only: offered while that shift is not over
  const oneDay = !isNew && date && interval(date, st)[1] > Date.now() ? date : null, onKey = 'on_' + oneDay, wd = date ? ui.dayOfWeek(date) : null;
  const hoursThen = () => { const x = at(now() || st, oneDay); return { start: x.start, end: x.end }; };
  const asAlways = () => { const x = at({ ...(now() || st), ...patch(), [onKey]: '' }, oneDay); return { start: x.start, end: x.end }; };
  let mode = oneDay ? 'once' : 'all', once = oneDay && hoursThen(), onceWas = once;
  const gone = new Set(); // single days whose own hours are taken back

  // ---------- what would be saved ----------
  const tidy = () => { const t = { ...d }; for (const w of WEEK) if (t['h' + w] === text(d)) t['h' + w] = ''; return t; };
  const patch = () => ui.changedFields(base, tidy());
  const toSave = () => {
    const p = patch();
    for (const k of gone) p[k] = '';
    if (oneDay && mode === 'once' && text(once) !== text(onceWas)) p[onKey] = text(once) === text(asAlways()) ? '' : text(once);
    return p;
  };
  const weekly = p => Object.keys(p).some(k => k === 'start' || k === 'end' || /^h\d$/.test(k));
  const dirty = () => (isNew ? timed || !!d.name.trim() || Object.keys(patch()).length > 0 : Object.keys(toSave()).length > 0);

  // ---------- the picture, always in sight ----------
  const pic = h('div', { class: 'kinds-pic' }), says = h('div', { class: 'kinds-says' });
  const paintPic = () => {
    const types = getTypes(ctx).filter(t => t.id !== id), me = { ...d, id, name: d.name.trim() || 'משמרת חדשה' };
    let day, title;
    if (mode === 'once') {
      day = layDay([...types.filter(t => needOf(t, oneDay)).map(t => at(t, oneDay)), { ...me, ...once }]);
      title = `יום ${ui.DAYS[wd]} ${dm(oneDay)}`;
    } else {
      const w = look ?? hrsDay ?? wd ?? (d.need[ui.dayOfWeek(ui.todayISO())] ? ui.dayOfWeek(ui.todayISO()) : Math.max(0, d.need.findIndex(Boolean)));
      day = dayOf([...types, { ...me, need: d.need.map((n, i) => (i === w ? 1 : n)) }], w);
      title = `יום ${ui.DAYS[w]}`;
    }
    mount(pic, h('div', { class: 'kinds-pic-t' }, title), drawBar(day, { focus: id, mini: true }));
    // always two lines, so the buttons below don't move under the finger
    const line = l => l[0] + (l.length > 1 ? ` ועוד ${l.length === 2 ? 'אחת' : l.length - 1}` : ''), overs = day.overs.filter(o => o.a.id === id || o.b.id === id).map(overText);
    mount(says, day.gaps.length ? h('b', line(day.gaps.map(gapText))) : h('span', '✓ אין שעות ריקות'), h('span', overs.length ? line(overs) : ''));
  };

  // ---------- hours ----------
  const setMain = v => { d.start = v.start; d.end = v.end; timed = true; if (!d['h' + hrsDay]) paintHrsDay(); look = null; if (!d.emoji) lk.paint(); changed(); };
  const main = timePair(mode === 'once' ? once : d, v => { if (mode === 'once') { once = v; paintOnce(); changed(); } else setMain(v); }, { ids: { start: 'f_start', end: 'f_end' } });
  const onceBox = h('div', { class: 'kinds-once' });
  const paintOnce = () => {
    if (mode !== 'once') return;
    const reg = asAlways();
    mount(onceBox, text(once) === text(reg) ? h('p', { class: 'muted' }, `אלה השעות הרגילות ביום ${ui.DAYS[wd]}`)
      : h('button', { type: 'button', class: 'btn ghost kinds-back', onClick: () => { once = reg; main.set(once); paintOnce(); changed(); } }, `לחזור לשעות הרגילות (${text(reg)})`));
  };
  const show = box => requestAnimationFrame(() => { if (box.firstChild) box.scrollIntoView({ block: 'nearest' }); }); // what a tap opened is in sight
  const hrsRow = h('div'), hrsBox = h('div', { class: 'kinds-open' });
  let pair = null;
  const paintHrsDay = () => { if (hrsDay != null && pair) pair.set(span(d['h' + hrsDay]) || d); };
  const paintHrs = () => {
    const mine = WEEK.filter(w => d['h' + w] && d['h' + w] !== text(d));
    mount(hrsRow, dayRow(w => ({ on: mine.includes(w), say: mine.includes(w) ? 'שעות אחרות ' + d['h' + w] : 'כרגיל' }), hrsDay, w => { hrsDay = look = hrsDay === w ? null : w; paintHrs(); openHrs(); paintPic(); show(hrsBox); }),
      mine.filter(w => w !== hrsDay).map(w => h('p', { class: 'kinds-own' }, `${ui.DAYS[w]} ${d['h' + w]}`)));
  };
  const openHrs = () => {
    pair = null;
    if (hrsDay == null) { mount(hrsBox); return; }
    const w = hrsDay, back = h('button', { type: 'button', class: 'btn ghost kinds-back', onClick: () => { d['h' + w] = ''; hrsDay = null; paintHrs(); openHrs(); changed(); } }, 'כמו בשאר הימים');
    pair = timePair(span(d['h' + w]) || d, v => { d['h' + w] = text(v) === text(d) ? '' : text(v); look = w; paintHrs(); changed(); }, { of: ` ביום ${ui.DAYS[w]}` });
    mount(hrsBox, h('div', { class: 'kinds-open-t' }, h('b', `ביום ${ui.DAYS[w]}`), back), pair.el);
  };
  const single = h('div');
  const paintSingle = () => {
    const doc = now() || st, list = isNew ? [] : Object.keys(doc).filter(k => k.startsWith('on_') && doc[k] && !gone.has(k) && k.slice(3) >= ui.todayISO()).sort();
    mount(single, list.length ? h('div', { class: 'kinds-f' }, h('span', { class: 'field-label' }, 'ימים בודדים עם שעות אחרות'),
      list.map(k => h('div', { class: 'kinds-single' }, h('span', { class: 'grow' }, `${ui.DAYS[ui.dayOfWeek(k.slice(3))]} ${dm(k.slice(3))} · ${doc[k]}`), h('button', { type: 'button', class: 'btn ghost kinds-back', onClick: () => { gone.add(k); paintSingle(); changed(); } }, 'לבטל')))) : null);
  };

  // ---------- how many ----------
  const needRow = h('div'), needBox = h('div', { class: 'kinds-open' }), everyBox = h('div', { class: 'kinds-every' });
  const whole = v => Math.max(0, Math.min(30, Math.round(v) || 0));
  const paintEvery = () => mount(everyBox, h('span', 'כל יום'), ui.stepper(every, v => { const n = whole(v); every = n; d.need = d.need.map((x, i) => (own.has(i) ? x : n)); if (n !== v) paintEvery(); paintNeed(); if (needDay != null) openNeed(); changed(); }));
  const paintNeed = () => mount(needRow, dayRow(w => ({ on: own.has(w), sub: d.need[w], say: `צריך ${d.need[w]}` }), needDay, w => { needDay = needDay === w ? null : w; look = needDay; paintNeed(); openNeed(); paintPic(); show(needBox); }));
  const openNeed = () => {
    if (needDay == null) { mount(needBox); return; }
    const w = needDay;
    mount(needBox, h('div', { class: 'kinds-every' }, h('span', `ביום ${ui.DAYS[w]}`), ui.stepper(d.need[w], v => { const n = whole(v); own.add(w); d.need = d.need.map((x, i) => (i === w ? n : x)); if (n !== v) openNeed(); paintNeed(); changed(); }),
      h('button', { type: 'button', class: 'btn ghost kinds-back', onClick: () => { own.delete(w); d.need = d.need.map((x, i) => (i === w ? every : x)); needDay = null; paintNeed(); openNeed(); changed(); } }, 'כמו בשאר הימים')));
  };

  // ---------- name and look ----------
  const name = h('input', { type: 'text', id: 'f_name', maxlength: '24', autocomplete: 'off', placeholder: 'למשל: בוקר, לילה, בצקים', value: d.name, 'aria-label': 'שם המשמרת', onInput: () => { d.name = name.value; name.classList.remove('bad'); paintPic(); foot(); } });
  const lk = looks(d, () => changed());
  const ideas = isNew ? IDEAS.filter(x => !others.some(t => t.name === x.name)) : [];
  const nameF = h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'שם המשמרת'), name);
  const useIdea = x => {
    d.name = name.value = x.name; name.classList.remove('bad');
    if (!timed) { d.start = x.start; d.end = x.end; main.set(d); paintHrsDay(); }
    d.emoji = x.emoji === shiftEmoji({ start: d.start }) ? '' : x.emoji;
    lk.paint(); changed(); ui.haptic(8);
  };

  // ---------- from when, and who it touches: at the bottom, always in sight ----------
  const bottom = h('div', { class: 'kinds-foot' });
  function foot() {
    const p = isNew ? {} : toSave(), first = isNew ? null : firstDay(now() || st), next = ui.addDays(ui.weekStart(), 7);
    const when = weekly(p) && first < next, list = isNew || !Object.keys(p).length ? [] : hits(ctx, id, p, { from: when ? from : undefined }), says2 = impactText(ctx, list);
    const opt = (v, t, sub) => h('button', { type: 'button', class: 'kinds-opt' + (from === v ? ' on' : ''), 'aria-pressed': from === v ? 'true' : 'false', onClick: () => { from = v; foot(); } }, h('b', t), h('small', sub));
    mount(bottom,
      when ? h('div', { class: 'kinds-when' }, h('span', { class: 'field-label' }, 'ממתי?'), h('div', { class: 'kinds-opts' },
        opt(undefined, 'מהמשמרת הבאה', first === ui.todayISO() ? 'כבר מהיום' : 'ממחר'), opt(next, 'מהשבוע הבא', `ראשון ${dm(next)}`))) : null,
      says2 ? h('p', { class: 'kinds-impact' }, says2.split(' · ').map((t, i, l) => h('span', t + (i < l.length - 1 ? ' · ' : ''))))
        : mode === 'once' ? h('p', { class: 'muted' }, 'מה שמשנים כאן נכון רק ליום הזה. בשאר השבועות הכול נשאר.') : null);
    bottom.classList.toggle('show', !!(when || says2 || mode === 'once'));
  }
  const changed = () => { paintPic(); foot(); };

  // ---------- one day / every week ----------
  const modes = h('div'), rest = h('div', { class: 'kinds-rest' });
  const paintMode = () => {
    if (oneDay) mount(modes, h('div', { class: 'kinds-opts kinds-mode' }, [['once', 'רק ביום הזה', `${ui.DAYS[wd]} ${dm(oneDay)}`], ['all', 'בכל שבוע', 'וגם כמה אנשים, שם וצבע']].map(([m, t, sub]) =>
      h('button', { type: 'button', class: 'kinds-opt' + (mode === m ? ' on' : ''), 'aria-pressed': mode === m ? 'true' : 'false', onClick: () => setMode(m) }, h('b', t), h('small', sub)))));
    rest.hidden = mode === 'once'; onceBox.hidden = mode !== 'once';
  };
  // hours that were typed go along to the other choice, so nothing is typed twice
  const setMode = m => {
    if (m === mode) return;
    const k = 'h' + wd;
    if (m === 'all') {
      if (text(once) !== text(onceWas)) { if (d[k]) { d[k] = text(once); hrsDay = wd; } else Object.assign(d, once); once = onceWas; }
      mode = m; main.set(d); paintHrs(); openHrs();
    } else {
      if (d[k] !== base[k] && d[k]) { once = span(d[k]); d[k] = base[k]; } else if (d.start !== base.start || d.end !== base.end) { once = { start: d.start, end: d.end }; d.start = base.start; d.end = base.end; }
      mode = m; main.set(once); paintOnce();
    }
    paintMode(); changed();
  };

  // ---------- saving ----------
  const save = () => {
    const nm = d.name.trim();
    if (!nm) { more.open = true; name.classList.add('bad'); name.focus(); toast('חסר שם למשמרת', { kind: 'warn' }); return false; }
    if (nm !== base.name && getTypes(ctx).some(t => t.id !== id && t.name === nm)) { more.open = true; name.classList.add('bad'); name.focus(); toast(`כבר יש משמרת בשם ${nm}`, { kind: 'warn' }); return false; }
    if (!main.check() || (pair && mode === 'all' && !pair.check())) return false;
    d.name = nm;
    done = true;
    if (isNew) { ctx.store.put('shiftTypes', { ...tidy(), order: getTypes(ctx).length + 1, since: new Date().toISOString() }); keepOrder(ctx); toast(`${nm} נוספה ✓`, { kind: 'ok' }); return undefined; }
    const p = toSave(), start = weekly(p) && from && firstDay(now() || st) < from ? from : undefined, list = hits(ctx, id, p, { from: start });
    if (!Object.keys(p).length) return undefined;
    if (!saveKind(ctx, id, p, { from: start })) { toast('המשמרת הזו נמחקה בינתיים', { kind: 'warn' }); return undefined; }
    if (p.start) keepOrder(ctx);
    m.close();
    afterSave(ctx, list, start ? `נשמר ✓ השעות החדשות מיום ראשון ${dm(start)}` : 'נשמר ✓');
    return undefined;
  };

  // ---------- putting it together ----------
  const more = h('details', { class: 'kinds-more' }, h('summary', h('b', 'עוד'), h('span', { class: 'muted' }, isNew ? 'סמל, צבע ותפקידים' : 'שם, סמל, צבע ותפקידים')),
    isNew ? null : nameF, lk.el,
    isNew ? null : h('button', { type: 'button', class: 'btn danger ghost block kinds-del', onClick: async () => { if (await deleteType(ctx, now() || st)) { done = true; m.close(); } } }, 'מחיקת המשמרת הזו'));
  mount(rest, h('div', { class: 'kinds-f' }, h('span', { class: 'field-label' }, 'שעות אחרות בימים מסוימים'), hrsRow, hrsBox), single,
    h('div', { class: 'kinds-f' }, h('span', { class: 'field-label' }, 'כמה אנשים צריך'), everyBox, needRow, needBox), more);
  const body = h('div', { class: 'm-schedule sch-type-form kinds-form' + (oneDay ? ' has-day' : '') },
    isNew ? h('div', { class: 'kinds-f' }, nameF, ideas.length ? h('div', { class: 'kinds-ideas' }, ideas.map(x => h('button', { type: 'button', class: 'chip', onClick: () => useIdea(x) }, x.emoji, ' ', x.name))) : null) : null,
    pic, says, modes, main.el, onceBox, rest, bottom);
  if (mode === 'all' && wd != null && d['h' + wd]) hrsDay = wd;
  paintMode(); paintOnce(); paintHrs(); openHrs(); paintSingle(); paintEvery(); paintNeed(); changed();

  // what a colleague saved while this is open: taken in where nothing was touched here
  const refresh = () => {
    const doc = now(); if (!doc) { paintPic(); return; }
    const cur = flat(doc), mine = tidy(), sameNeed = equal(d.need, base.need);
    for (const k in cur) if (!equal(cur[k], base[k])) { if (equal(mine[k], base[k])) d[k] = cur[k]; base[k] = cur[k]; }
    if (oneDay) { const t = hoursThen(); if (text(once) === text(onceWas)) once = t; onceWas = t; }
    if (name !== document.activeElement && name.value !== d.name) name.value = d.name;
    main.set(mode === 'once' ? once : d);
    if (sameNeed) { every = common(d.need); own = odd(d.need); }
    paintOnce(); paintHrs(); paintHrsDay(); paintSingle(); paintEvery(); paintNeed(); openNeed(); lk.paint(); changed();
  };
  let off, m;
  const open = () => {
    off = ctx.store.on(['shiftTypes', 'assign', 'weeks', 'avail'], () => { if (!done) refresh(); });
    m = modal({
      title: isNew ? 'משמרת חדשה' : `${shiftEmoji(st)} ${st.name}`, body,
      actions: [{ label: 'ביטול', kind: 'ghost' }, { label: 'שמירה', kind: 'primary', onClick: save }],
      onClose: () => { off(); if (!done && dirty()) setTimeout(ask, 0); },
    });
  };
  // closed with changes in it: nothing is lost without a word
  const ask = () => {
    let leave = false;
    modal({ title: 'לא שמרת את השינויים', body: h('p', { class: 'confirm-text' }, isNew ? 'המשמרת החדשה עוד לא נוספה.' : 'השינויים במשמרת עוד לא נשמרו.'),
      onClose: () => { if (!leave) setTimeout(() => { refresh(); open(); }, 0); },
      actions: [{ label: 'לצאת בלי לשמור', kind: 'danger ghost', onClick: () => { leave = true; } }, { label: 'להמשיך לערוך', kind: 'primary' }] });
  };
  open();
}
