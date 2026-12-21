// מדבקות סימון — label maker + live expiry tracker.
// Answers inspection finding 1.2.1: every box / open pack / grated cheese gets a name, a made time
// and a use-by time. Every printed label is logged, so the log doubles as an expiry tracker:
// what is about to expire, what must be thrown out now.
import { h, mount, clear, modal, toast, confirmDialog, formDialog, tabs, empty, haptic, DAYS_SHORT } from '../ui.js';

const ID = 'labels';
const ALLERGENS = ['גלוטן', 'חלב', 'ביצים', 'שומשום', 'דגים', 'סויה', 'אגוזים'];
const STORAGE = [
  { value: 'מקרר', icon: '❄️' },
  { value: 'מקפיא', icon: '🧊' },
  { value: 'יבש', icon: '📦' },
];
const SHELF = [4, 8, 12, 24, 48, 72, 120, 168, 336, 720];
const EMOJIS = ['🧀', '🫒', '🌽', '🍄', '🧅', '🍅', '🐟', '🥚', '🥔', '🍆', '🥫', '🥛', '🥟', '🥐', '🌶️', '🌿', '🥬', '🍳', '🫙', '🧈', '🍫', '🥜', '🍞', '🧂'];
const SIZES = {
  s50: { label: 'מדבקה 50×30 מ״מ', short: '50×30', page: '@page{size:50mm 30mm;margin:0}', k: 1.75 },
  a4: { label: 'דף A4 (3×8)', short: 'A4', page: '@page{size:A4;margin:0}', k: 1.25 },
};
const LS_SIZE = 'hg:labels:size';
const DAY_END_HOUR = 3; // the bakery's work day ends around 03:00
const HOUR = 3600000;
const STALE_DAYS = 14;  // labels that expired more than this long ago drop off the tracker (forgotten test prints etc.)
const MAX_HOURS = 8760; // a year: nothing we label lasts longer
const MAX_QTY = 99;

// ---------- small helpers ----------
const pad = n => String(n).padStart(2, '0');
const storageIcon = s => (STORAGE.find(x => x.value === s) || STORAGE[0]).icon;
const getSize = () => (SIZES[localStorage.getItem(LS_SIZE)] ? localStorage.getItem(LS_SIZE) : 's50');
const setSize = s => localStorage.setItem(LS_SIZE, s);

function fmtStamp(ts, refYear) {
  const d = new Date(ts);
  const yr = refYear != null && d.getFullYear() !== refYear ? `/${String(d.getFullYear()).slice(2)}` : '';
  return `יום ${DAYS_SHORT[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}${yr} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fmtShort(ts) { const d = new Date(ts); return `${d.getDate()}/${d.getMonth() + 1} ${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function fmtShelf(hours, sameDay) {
  if (sameDay) return 'לאותו יום';
  const hr = Number(hours) || 0;
  if (hr < 72 || hr % 24) return `${hr} שע׳`;
  const d = hr / 24;
  return d === 7 ? 'שבוע' : d === 14 ? 'שבועיים' : `${d} ימים`;
}
function fmtSpan(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `${Math.max(1, m)} דק׳`;
  const hrs = Math.floor(m / 60);
  if (hrs < 24) return hrs === 1 ? 'שעה' : hrs === 2 ? 'שעתיים' : `${hrs} שע׳`;
  const d = Math.floor(hrs / 24);
  return d === 1 ? 'יום' : d === 2 ? 'יומיים' : `${d} ימים`;
}
const fmtLeft = ms => (ms >= 0 ? `עוד ${fmtSpan(ms)}` : `פג לפני ${fmtSpan(-ms)}`);
function toLocalInput(ts) { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function fromLocalInput(s) { if (!s) return null; const d = new Date(s); return isNaN(d) ? null : d; }
const tms = s => { const t = new Date(s).getTime(); return isNaN(t) ? 0 : t; };
// search / duplicate check: ignore geresh, gershayim, quotes and spaces ("תפו״א" = "תפוא")
const norm = s => String(s || '').replace(/["'`״׳\u05B0-\u05C7]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const qtyOf = l => Math.max(1, Math.round(Number(l.qty) || 1));
// role=button rows: also work from the keyboard
const pressable = fn => ({ role: 'button', tabindex: '0', onClick: fn, onKeydown: e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); fn(e); } } });

// whole-number stepper with a ceiling (ui.stepper allows decimals and has no max)
function intStepper(value, onChange, { min = 1, max = MAX_QTY, title = 'כמה?', tooMany = '' } = {}) {
  let v = value;
  const out = h('button', { class: 'stepper-val num', type: 'button', 'aria-label': 'הקלדת מספר', onClick: async () => {
    const r = await formDialog(title, [{ key: 'q', label: `מספר (${min}–${max})`, type: 'number', value: v, autofocus: true }], { ok: 'אישור' });
    if (r && r.q != null) set(r.q, true);
  } }, String(v));
  const set = (n, typed) => {
    const want = Math.round(Number(n));
    const c = Math.max(min, Math.min(max, isNaN(want) ? min : want));
    if (typed && want > max && tooMany) toast(tooMany, { kind: 'warn' });
    v = c; out.textContent = String(v); onChange(v); haptic(6);
  };
  return h('div', { class: 'stepper' },
    h('button', { class: 'stepper-btn', type: 'button', 'aria-label': 'פחות', onClick: () => set(v - 1) }, '−'),
    out,
    h('button', { class: 'stepper-btn', type: 'button', 'aria-label': 'עוד', onClick: () => set(v + 1) }, '+'));
}

// end of the work day a thing was made in (03:00 the next morning, or this morning after midnight)
function endOfWorkDay(made) {
  const d = new Date(made);
  const end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), DAY_END_HOUR, 0, 0, 0);
  if (d.getHours() >= DAY_END_HOUR) end.setDate(end.getDate() + 1);
  return end;
}
function computeExpiry(made, hours, sameDay) {
  const byHours = new Date(new Date(made).getTime() + (Number(hours) || 24) * HOUR);
  if (!sameDay) return byHours;
  const e = endOfWorkDay(made);
  return e < byHours ? e : byHours;
}
const endOfToday = () => { const d = new Date(); d.setHours(23, 59, 59, 999); return d.getTime(); };

// status of a log entry right now
function statusOf(log, now = Date.now()) {
  const exp = new Date(log.expiresAt).getTime();
  if (exp <= now) return 'expired';
  if (exp <= Math.max(endOfToday(), now + 6 * HOUR)) return 'today';
  return 'valid';
}
function openLogs(store, now = Date.now()) {
  const cut = now - STALE_DAYS * 86400000;
  return store.list('labelLog').filter(l => !l.discarded && l.expiresAt && tms(l.expiresAt) > cut)
    .sort((a, b) => tms(a.expiresAt) - tms(b.expiresAt));
}
const sortItems = items => items.slice().sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || String(a.name).localeCompare(String(b.name), 'he'));
const boxes = n => (n === 1 ? 'קופסה אחת' : `${n} קופסאות`);

function discard(ctx, logs, reason = 'expired') {
  const at = new Date().toISOString();
  const by = ctx.me() ? ctx.me().name : '';
  const prev = logs.map(l => ({ id: l.id, discarded: !!l.discarded }));
  logs.forEach(l => ctx.store.update('labelLog', l.id, { discarded: true, reason, discardedAt: at, discardedBy: by }));
  haptic(14);
  const what = logs.length === 1 ? (logs[0].name || 'הפריט') : `${logs.length} פריטים`;
  toast(reason === 'used' ? `✓ ${what} — נגמר` : `🗑️ ${what} — נזרק`, {
    kind: 'ok', action: 'ביטול',
    onAction: () => prev.forEach(p => ctx.store.update('labelLog', p.id, { discarded: p.discarded, reason: null, discardedAt: null, discardedBy: null })),
  });
}

// ---------- the label itself (same DOM on screen and on paper) ----------
function labelEl(d, size, idx, total) {
  const name = String(d.name || '').trim() || 'ללא שם';
  const len = [...name].length;
  const madeYear = new Date(d.madeAt).getFullYear();
  const fit = len > 24 ? ' xl' : len > 17 ? ' l' : len > 12 ? ' m' : '';
  const alg = (d.allergens || []).filter(Boolean);
  return h('div', { class: 'lbl ' + size },
    h('div', { class: 'lbl-name' + fit }, name),
    h('div', { class: 'lbl-made' }, 'הוכן: ', fmtStamp(d.madeAt, madeYear)),
    h('div', { class: 'lbl-exp' }, h('span', { class: 'lbl-exp-k' }, 'לשימוש עד: '), h('span', { class: 'lbl-exp-v' }, fmtStamp(d.expiresAt, madeYear))),
    h('div', { class: 'lbl-meta' }, [d.storage || 'מקרר', d.sameDay ? 'לאותו יום בלבד' : null, d.by ? `ע״י: ${d.by}` : null].filter(Boolean).join(' · ')),
    alg.length ? h('div', { class: 'lbl-alg' }, 'אלרגנים: ', alg.join(', ')) : null,
    h('div', { class: 'lbl-foot' }, h('span', 'מאפיית הגבול'), total > 1 ? h('span', { class: 'lbl-n' }, `${idx}/${total}`) : null),
  );
}

// ---------- printing ----------
let printing = null;
function printLabels(list, size = getSize(), skip = 0) {
  ensureStyle();
  finishPrint();
  const labels = [];
  for (const d of list) { const n = Math.min(MAX_QTY, qtyOf(d)); for (let i = 1; i <= n; i++) labels.push(labelEl(d, size, i, n)); }
  let sheet;
  if (size === 'a4') {
    const cells = [...Array(Math.max(0, Math.min(23, skip))).fill(null).map(() => h('div', { class: 'lbl a4 blank' })), ...labels];
    const pages = [];
    for (let i = 0; i < cells.length; i += 24) pages.push(h('div', { class: 'lbl-page' }, cells.slice(i, i + 24)));
    sheet = h('div', { class: 'lbl-sheet a4' }, pages);
  } else sheet = h('div', { class: 'lbl-sheet s50' }, labels);
  const rootEl = h('div', { class: 'm-labels lbl-print-root', 'aria-hidden': 'true' }, sheet);
  document.body.appendChild(rootEl);
  document.body.classList.add('printing-labels');
  const styleEl = document.getElementById('css-' + ID);
  styleEl.textContent = CSS + SIZES[size].page;
  const started = Date.now();
  const done = () => finishPrint();
  const onDown = () => { if (Date.now() - started > 1500) done(); };
  printing = { rootEl, done, onDown };
  window.addEventListener('afterprint', done, { once: true });
  // some phones never fire afterprint: clean up on the next touch once the print sheet is gone
  setTimeout(() => document.addEventListener('pointerdown', onDown, true), 400);
  const fire = () => { try { window.print(); } catch (e) { console.warn(e); done(); } };
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => setTimeout(fire, 60));
  else setTimeout(fire, 120);
  return labels.length;
}
function finishPrint() {
  if (!printing) return;
  const p = printing; printing = null;
  window.removeEventListener('afterprint', p.done);
  document.removeEventListener('pointerdown', p.onDown, true);
  p.rootEl.remove();
  document.body.classList.remove('printing-labels');
  const styleEl = document.getElementById('css-' + ID);
  if (styleEl) styleEl.textContent = CSS;
}

// a friendly date+time face ("היום · 14:30") over the phone's native picker
const relDay = d => {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const x = new Date(d); x.setHours(0, 0, 0, 0);
  const diff = Math.round((x - t) / 86400000);
  return diff === 0 ? 'היום' : diff === 1 ? 'מחר' : diff === -1 ? 'אתמול' : `יום ${DAYS_SHORT[x.getDay()]} ${x.getDate()}/${x.getMonth() + 1}`;
};
function dtPicker(get, set) {
  const big = h('b', { class: 'lbl-dt-big' });
  const small = h('span', { class: 'lbl-dt-small' });
  const input = h('input', { type: 'datetime-local', class: 'lbl-dt-native', 'aria-label': 'שינוי תאריך ושעה' });
  input.addEventListener('click', () => { try { input.showPicker && input.showPicker(); } catch { /* not allowed here */ } });
  input.addEventListener('change', () => { const d = fromLocalInput(input.value); if (d) set(d); });
  const el = h('div', { class: 'lbl-dt' }, h('span', { class: 'lbl-dt-ico', 'aria-hidden': 'true' }, '🕒'), h('div', { class: 'lbl-dt-txt' }, big, small), h('span', { class: 'lbl-dt-edit', 'aria-hidden': 'true' }, 'שינוי'), input);
  const refresh = () => {
    const d = get();
    big.textContent = `${relDay(d)} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    small.textContent = fmtStamp(d);
    input.value = toLocalInput(d);
  };
  refresh();
  return { el, refresh };
}

// ---------- the "make a label" sheet ----------
// item: a labelItems doc, or null for a one-off (manual) label. preset: overrides (reprint "another one").
function openMaker(ctx, item, preset = {}) {
  ensureStyle();
  const m = ctx.me() || { name: '' };
  const manual = !item;
  const now = new Date();
  const st = {
    name: item ? item.name : (preset.name || ''),
    emoji: item ? item.emoji : '🏷️',
    hours: Number(item ? item.hours : preset.hours) || 24,
    sameDay: !!(item && item.sameDay),
    qty: Math.min(MAX_QTY, qtyOf(preset)),
    madeAt: now,
    expTouched: false,
    storage: (item && item.storage) || preset.storage || 'מקרר',
    byId: m.id, by: m.name,
    allergens: [...((item && item.allergens) || preset.allergens || [])],
    keep: false,
    size: getSize(),
    skip: 0,
  };
  st.expiresAt = computeExpiry(st.madeAt, st.hours, st.sameDay);
  let printBtn = null;

  const stage = h('div', { class: 'lbl-stage' });
  const paintPreview = () => {
    const k = SIZES[st.size].k;
    const lab = labelEl({ ...st, madeAt: st.madeAt.toISOString(), expiresAt: st.expiresAt.toISOString(), name: st.name || 'שם המוצר' }, st.size, 1, st.qty);
    mount(stage, h('div', { class: 'lbl-scale ' + st.size, style: { '--k': k } }, lab));
    if (printBtn) printBtn.textContent = st.qty === 1 ? '🖨️ הדפסת מדבקה' : `🖨️ הדפסה · ${st.qty} מדבקות`;
  };

  // made / expiry inputs
  const madeDt = dtPicker(() => st.madeAt, d => { st.madeAt = d; recalc(); });
  const expDt = dtPicker(() => st.expiresAt, d => { st.expiresAt = d; st.expTouched = true; paintShelf(); paintExpHint(); paintPreview(); });
  const expHint = h('div', { class: 'lbl-hint' });
  const paintExpHint = () => {
    const ms = st.expiresAt - st.madeAt;
    const future = st.madeAt.getTime() > Date.now() + 15 * 60000;
    expHint.textContent = ms <= 0 ? '⚠️ התוקף לפני זמן ההכנה' : `${future ? '⚠️ זמן ההכנה בעתיד · ' : ''}תוקף של ${fmtSpan(ms)}${st.sameDay && !st.expTouched ? ' · עד סוף יום העבודה (03:00)' : ''}${st.expTouched ? ' · נקבע ידנית' : ''}`;
    expHint.classList.toggle('bad', ms <= 0 || future);
  };
  const recalc = () => {
    if (!st.expTouched) st.expiresAt = computeExpiry(st.madeAt, st.hours, st.sameDay);
    madeDt.refresh(); expDt.refresh(); paintExpHint(); paintPreview();
  };
  const madeChip = (label, agoMin) => h('button', { type: 'button', class: 'chip sm', onClick: () => { st.madeAt = new Date(Date.now() - agoMin * 60000); recalc(); haptic(); } }, label);

  // shelf-life chips
  const shelfRow = h('div', { class: 'lbl-chips scroll' });
  const shelfOpts = () => {
    const def = item ? [{ h: Number(item.hours) || 24, same: !!item.sameDay }] : [];
    const rest = SHELF.filter(x => !(item && !item.sameDay && x === Number(item.hours))).map(x => ({ h: x, same: false }));
    return [...def, ...rest];
  };
  const paintShelf = () => {
    const def = item ? { h: Number(item.hours), same: !!item.sameDay } : null;
    mount(shelfRow, shelfOpts().map(o => {
      const on = !st.expTouched && o.h === st.hours && o.same === st.sameDay;
      const isDef = def && def.h === o.h && def.same === o.same;
      return h('button', { type: 'button', class: 'chip' + (on ? ' on' : '') + (isDef ? ' def' : ''), onClick: () => {
        st.hours = o.h; st.sameDay = o.same; st.expTouched = false; paintShelf(); recalc(); haptic();
      } }, isDef ? '★ ' : '', fmtShelf(o.h, o.same));
    }));
  };

  const chipGroup = (opts, isOn, onPick) => {
    const wrap = h('div', { class: 'lbl-chips' });
    const paint = () => mount(wrap, opts.map(o => h('button', { type: 'button', class: 'chip' + (isOn(o) ? ' on' : ''), onClick: () => { onPick(o); paint(); paintPreview(); haptic(); } }, o.label)));
    paint();
    return wrap;
  };
  const storageChips = chipGroup(STORAGE.map(s => ({ value: s.value, label: `${s.icon} ${s.value}` })), o => o.value === st.storage, o => { st.storage = o.value; });
  const algChips = chipGroup(ALLERGENS.map(a => ({ value: a, label: a })), o => st.allergens.includes(o.value), o => {
    st.allergens = st.allergens.includes(o.value) ? st.allergens.filter(x => x !== o.value) : [...st.allergens, o.value];
  });

  // who made it
  const people = ctx.employees();
  if (m.id && !people.some(p => p.id === m.id)) people.unshift(m);
  const bySel = h('select', { class: 'lbl-by', onChange: e => { const p = people.find(x => x.id === e.target.value); st.byId = p ? p.id : null; st.by = p ? p.name : ''; paintPreview(); } },
    people.map(p => h('option', { value: p.id, selected: p.id === st.byId }, p.name)));

  // size + A4 start cell
  const skipWrap = h('div', { class: 'lbl-skip' });
  const paintSkip = () => {
    if (st.size !== 'a4') return clear(skipWrap);
    mount(skipWrap, h('div', { class: 'lbl-row' },
      h('div', { class: 'grow' }, h('b', 'מתחילים ממשבצת'), h('div', { class: 'lbl-hint' }, 'דף שכבר השתמשו בחלק ממנו? מדלגים על מה שנלקח (סופרים מימין למעלה)')),
      intStepper(st.skip + 1, v => { st.skip = v - 1; }, { min: 1, max: 24, title: 'מאיזו משבצת?' })));
  };
  const sizeSum = h('summary');
  const paintSum = () => { sizeSum.textContent = `🖨️ מדפסת: ${SIZES[st.size].label} · לשינוי`; };
  const sizeChips = chipGroup(Object.entries(SIZES).map(([value, s]) => ({ value, label: s.label })), o => o.value === st.size, o => { st.size = o.value; setSize(o.value); paintSkip(); paintSum(); });
  paintSum();

  const nameIn = manual ? h('input', { type: 'text', placeholder: 'מה בקופסה? למשל: רוטב שום', value: st.name, autocomplete: 'off', maxlength: 60, enterkeyhint: 'done', autofocus: true, onInput: e => { st.name = e.target.value; paintPreview(); } }) : null;
  const keepChip = manual && ctx.isManager() ? h('button', { type: 'button', class: 'chip', onClick: e => { st.keep = !st.keep; e.currentTarget.classList.toggle('on', st.keep); haptic(); } }, '⭐ לשמור כפריט קבוע') : null;

  const field = (label, ...kids) => h('div', { class: 'lbl-field' }, h('div', { class: 'lbl-flabel' }, label), ...kids);
  const body = h('div', { class: 'm-labels lbl-maker' },
    // keeps the sheet from focusing the hidden date input on a desktop (and from popping a keyboard on a phone)
    manual ? null : h('div', { class: 'lbl-focus', tabindex: '-1', autofocus: true }),
    stage,
    manual ? field('שם המוצר', nameIn) : null,
    h('div', { class: 'lbl-row qty' }, h('div', { class: 'grow' }, h('b', 'כמה מדבקות?'), h('div', { class: 'lbl-hint' }, 'אחת לכל קופסה / שקית')),
      intStepper(st.qty, v => { st.qty = v; paintPreview(); }, { min: 1, max: MAX_QTY, title: 'כמה מדבקות?', tooMany: `עד ${MAX_QTY} מדבקות בפעם אחת` })),
    field('הוכן', h('div', { class: 'lbl-row' }, madeDt.el, h('div', { class: 'lbl-made-chips' }, madeChip('עכשיו', 0), madeChip('לפני שעה', 60)))),
    field('לשימוש עד', shelfRow, expDt.el, expHint),
    field('איפה שומרים', storageChips),
    field('הוכן ע״י', bySel),
    field('אלרגנים', algChips),
    keepChip ? field('', keepChip) : null,
    h('details', { class: 'lbl-printer' },
      sizeSum,
      sizeChips, skipWrap,
      h('p', { class: 'lbl-hint' }, 'מדפסת מדבקות מתחברת בווייפיי/בלוטות׳ ובוחרים בה בחלון ההדפסה, בגודל 50×30. אין מדפסת? "שמירה בלי הדפסה" וכותבים בטוש — המעקב עובד בכל מקרה.')),
  );

  const save = () => {
    const name = String(st.name || '').trim();
    if (!name) { nameIn && nameIn.classList.add('bad'); nameIn && nameIn.focus(); toast('מה כותבים על המדבקה? חסר שם', { kind: 'warn' }); return null; }
    if (st.expiresAt <= st.madeAt) { toast('התוקף חייב להיות אחרי זמן ההכנה', { kind: 'warn' }); return null; }
    let itemId = item ? item.id : null;
    if (manual) {
      // a "manual" label for something that is already on the list still counts for that item
      const same = ctx.store.list('labelItems').find(i => norm(i.name) === norm(name));
      if (same) itemId = same.id;
      else if (st.keep) {
        const it = ctx.store.put('labelItems', { name, emoji: '🏷️', hours: Math.max(1, Math.round((st.expiresAt - st.madeAt) / HOUR)), storage: st.storage, allergens: st.allergens, order: 500 });
        itemId = it.id;
      }
    }
    return ctx.store.put('labelLog', {
      itemId, name, emoji: st.emoji || '🏷️', madeAt: st.madeAt.toISOString(), expiresAt: st.expiresAt.toISOString(),
      by: st.by, byId: st.byId, qty: st.qty, storage: st.storage, allergens: st.allergens, sameDay: st.sameDay && !st.expTouched, discarded: false,
    });
  };
  const undo = log => toast(`🏷️ ${log.qty} × ${log.name} · נכנס למעקב`, { kind: 'ok', ms: 4500, action: 'ביטול', onAction: () => ctx.store.remove('labelLog', log.id) });

  const dlg = modal({
    title: manual ? '✍️ מדבקה ידנית' : `${st.emoji || '🏷️'} ${st.name}`,
    body,
    actions: [
      { label: 'שמירה בלי הדפסה', kind: 'ghost', onClick: () => { const log = save(); if (!log) return false; undo(log); } },
      { label: 'הדפסה', kind: 'primary', onClick: () => {
        const log = save(); if (!log) return false;
        // straight away, while the tap still counts as the user's (some phones block a late print())
        printLabels([log], st.size, st.size === 'a4' ? st.skip : 0);
        undo(log);
      } },
    ],
  });
  printBtn = dlg.el.querySelector('.modal-actions .btn.primary');
  paintShelf(); paintExpHint(); paintSkip(); paintPreview();
  return dlg;
}

// a quick actions sheet for one logged label
function openLogActions(ctx, log) {
  const s = statusOf(log);
  const item = log.itemId ? ctx.store.get('labelItems', log.itemId) : null;
  const ms = new Date(log.expiresAt) - Date.now();
  const btn = (label, cls, fn) => h('button', { class: 'btn block ' + cls, onClick: () => { dlg.close(); fn(); } }, label);
  const dlg = modal({
    title: `${log.emoji || '🏷️'} ${log.name}`,
    body: h('div', { class: 'm-labels lbl-act' },
      h('div', { class: 'lbl-act-info' },
        h('div', h('span', { class: 'pill ' + (s === 'expired' ? 'bad' : s === 'today' ? 'warn' : 'ok') }, fmtLeft(ms))),
        h('div', { class: 'lbl-hint' }, `הוכן ${fmtShort(log.madeAt)} · ע״י ${log.by || '—'} · ${storageIcon(log.storage)} ${log.storage || 'מקרר'} · ${qtyOf(log) === 1 ? 'מדבקה אחת' : qtyOf(log) + ' מדבקות'}`),
        h('div', { class: 'lbl-hint' }, `לשימוש עד ${fmtStamp(log.expiresAt)}`)),
      s === 'expired' ? btn('🗑️ נזרק', 'danger', () => discard(ctx, [log], 'expired')) : btn('✓ נגמר — השתמשנו בהכול', 'primary', () => discard(ctx, [log], 'used')),
      s !== 'expired' ? btn('🗑️ נזרק', 'danger ghost', () => discard(ctx, [log], 'expired')) : null,
      btn('🖨️ הדפסה חוזרת של המדבקה', 'ghost', () => printLabels([{ ...log, qty: 1 }])),
      btn('➕ הכנו עוד — מדבקה חדשה', 'ghost', () => openMaker(ctx, item, item ? {} : { name: log.name, storage: log.storage, allergens: log.allergens, hours: Math.max(1, Math.round((new Date(log.expiresAt) - new Date(log.madeAt)) / HOUR)) })),
    ),
  });
}

// ---------- manager: item editor ----------
function openItemEditor(ctx, item) {
  ensureStyle();
  const st = item ? { ...item, allergens: [...(item.allergens || [])] } : { name: '', emoji: '🧀', hours: 24, storage: 'מקרר', allergens: [], sameDay: false };
  const nameIn = h('input', { type: 'text', value: st.name, placeholder: 'למשל: גבינה מגורדת', autocomplete: 'off', autofocus: !item });
  const emojiIn = h('input', { type: 'text', value: st.emoji || '', class: 'lbl-emoji-in', maxlength: 4, 'aria-label': 'אימוג׳י' });
  const emojiRow = h('div', { class: 'lbl-chips scroll' }, EMOJIS.map(e => h('button', { type: 'button', class: 'lbl-emo', onClick: () => { emojiIn.value = e; haptic(); } }, e)));
  const hoursIn = h('input', { type: 'text', inputmode: 'numeric', value: st.hours, class: 'lbl-hours-in', 'aria-label': 'שעות' });
  const shelfRow = h('div', { class: 'lbl-chips' });
  const paintShelf = () => mount(shelfRow,
    h('button', { type: 'button', class: 'chip' + (st.sameDay ? ' on' : ''), onClick: () => { st.sameDay = !st.sameDay; if (st.sameDay) { st.hours = 24; hoursIn.value = 24; } paintShelf(); } }, '☀️ לאותו יום'),
    SHELF.map(x => h('button', { type: 'button', class: 'chip' + (!st.sameDay && Number(st.hours) === x ? ' on' : ''), onClick: () => { st.hours = x; st.sameDay = false; hoursIn.value = x; paintShelf(); } }, fmtShelf(x))));
  hoursIn.addEventListener('input', () => { const n = parseInt(hoursIn.value, 10); if (n > 0) { st.hours = n; paintShelf(); } });
  const chipSet = (opts, isOn, toggle) => {
    const w = h('div', { class: 'lbl-chips' });
    const p = () => mount(w, opts.map(o => h('button', { type: 'button', class: 'chip' + (isOn(o) ? ' on' : ''), onClick: () => { toggle(o); p(); } }, o.label)));
    p(); return w;
  };
  const field = (label, ...kids) => h('div', { class: 'lbl-field' }, h('div', { class: 'lbl-flabel' }, label), ...kids);
  const body = h('div', { class: 'm-labels lbl-editor' },
    field('שם', nameIn),
    field('אימוג׳י', h('div', { class: 'lbl-row' }, emojiIn, emojiRow)),
    field('תוקף מרגע ההכנה', shelfRow, h('div', { class: 'lbl-row lbl-hours' }, hoursIn, h('span', { class: 'muted' }, 'שעות (אפשר להקליד)'))),
    field('איפה שומרים', chipSet(STORAGE.map(s => ({ value: s.value, label: `${s.icon} ${s.value}` })), o => st.storage === o.value, o => { st.storage = o.value; })),
    field('אלרגנים', chipSet(ALLERGENS.map(a => ({ value: a, label: a })), o => st.allergens.includes(o.value), o => {
      st.allergens = st.allergens.includes(o.value) ? st.allergens.filter(x => x !== o.value) : [...st.allergens, o.value];
    })),
    item ? h('button', { type: 'button', class: 'btn danger ghost block lbl-del', onClick: async () => {
      if (!(await confirmDialog(`למחוק את "${item.name}" מהרשימה? מדבקות שכבר הודפסו נשארות במעקב.`, { danger: true, ok: 'מחיקה' }))) return;
      ctx.store.remove('labelItems', item.id); dlg.close(); toast('נמחק', { kind: 'ok' });
    } }, 'מחיקת הפריט') : null,
  );
  paintShelf();
  const dlg = modal({
    title: item ? 'עריכת פריט' : 'פריט חדש',
    body,
    actions: [
      { label: 'ביטול', kind: 'ghost' },
      { label: 'שמירה', kind: 'primary', onClick: () => {
        const name = nameIn.value.trim();
        if (!name) { nameIn.classList.add('bad'); nameIn.focus(); toast('חסר שם', { kind: 'warn' }); return false; }
        const hours = Math.max(1, parseInt(hoursIn.value, 10) || Number(st.hours) || 24);
        const doc = { ...(item || { order: 500 }), name, emoji: emojiIn.value.trim() || '🏷️', hours, sameDay: !!st.sameDay, storage: st.storage, allergens: st.allergens };
        ctx.store.put('labelItems', doc);
        toast(item ? 'נשמר ✓' : `✓ ${name} נוסף לרשימה`, { kind: 'ok' });
      } },
    ],
  });
}

// ---------- screens ----------
let pendingOpen = null;
let mounted = null; // {root, ctx}

function render(root, ctx) {
  ensureStyle();
  const tab = ['log', 'items'].includes(ctx.params[0]) && (ctx.params[0] !== 'items' || ctx.isManager()) ? ctx.params[0] : 'make';
  root.classList.add('m-' + ID);
  let firstPaint = true;
  let q = '';

  const tabsHost = h('div');
  const alertHost = h('div');
  const dyn = h('div', { class: 'lbl-dyn' });
  const search = h('div', { class: 'search' }, h('input', { type: 'search', placeholder: 'מה מדביקים?', 'aria-label': 'חיפוש', onInput: e => { q = e.target.value.trim(); paintGrid(); } }));
  const gridHost = h('div');

  mount(root,
    h('a', { class: 'lbl-back', href: '#/safety' }, h('span', { 'aria-hidden': 'true' }, '→'), ' בטיחות מזון'),
    h('div', { class: 'lbl-hero' },
      h('div', { class: 'lbl-hero-t' }, 'מדבקות סימון'),
      h('div', { class: 'lbl-hero-s' }, 'כל קופסה עם שם, תאריך ותוקף. ככה גם המפקח מחייך 🙂')),
    tabsHost,
    tab === 'make' ? [alertHost, search, gridHost] : dyn);

  const paintTabs = () => {
    const logs = openLogs(ctx.store);
    const exp = logs.filter(l => statusOf(l) === 'expired').length;
    const list = [{ id: 'make', label: 'הדפסה' }, { id: 'log', label: 'מעקב תוקף', badge: exp || null }];
    if (ctx.isManager()) list.push({ id: 'items', label: 'פריטים' });
    mount(tabsHost, tabs(list, tab, id => { if (id !== tab) ctx.nav(id === 'make' ? ID : `${ID}/${id}`); }));
    const tb = tabsHost.querySelector('.tab .badge');
    if (tb) tb.classList.add('lbl-badge-bad');
  };

  // ----- maker -----
  const paintAlert = () => {
    const exp = openLogs(ctx.store).filter(l => statusOf(l) === 'expired');
    if (!exp.length) return clear(alertHost);
    const n = exp.reduce((s, l) => s + (l.qty || 1), 0);
    mount(alertHost, h('button', { class: 'lbl-strip', onClick: () => ctx.nav(`${ID}/log`) },
      h('span', { class: 'lbl-strip-dot' }), h('b', `${boxes(n)} ${n === 1 ? 'פג תוקפה' : 'פג תוקפן'} — לזרוק`), h('span', { class: 'grow' }), h('span', 'למעקב ←')));
  };
  function paintGrid() {
    const items = sortItems(ctx.store.list('labelItems'));
    const logs = openLogs(ctx.store);
    const now = Date.now();
    const per = {};
    for (const l of logs) if (l.itemId) { const p = (per[l.itemId] ||= { ok: 0, bad: 0 }); statusOf(l, now) === 'expired' ? p.bad++ : p.ok++; }
    const needle = q.toLowerCase();
    const shown = needle ? items.filter(i => String(i.name).toLowerCase().includes(needle)) : items;
    // recent: last distinct items labelled, for a one-tap "again"
    const recent = [];
    if (!needle) {
      const all = ctx.store.list('labelLog').filter(l => l.itemId).sort((a, b) => String(b.madeAt).localeCompare(String(a.madeAt)));
      for (const l of all) { if (recent.length >= 4) break; const it = items.find(i => i.id === l.itemId); if (it && !recent.includes(it)) recent.push(it); }
    }
    const size = getSize();
    const tile = (it, i) => {
      const p = per[it.id];
      return h('button', { class: 'lbl-tile' + (firstPaint ? ' anim' : ''), style: { '--i': i }, onClick: () => { haptic(); openMaker(ctx, it); } },
        p && p.bad ? h('span', { class: 'lbl-tile-badge bad' }, 'פג!') : p && p.ok ? h('span', { class: 'lbl-tile-badge' }, `${p.ok} בתוקף`) : null,
        h('span', { class: 'lbl-tile-emoji' }, it.emoji || '🏷️'),
        h('span', { class: 'lbl-tile-name' }, it.name),
        h('span', { class: 'lbl-tile-meta' }, h('span', { class: 'lbl-shelf' }, fmtShelf(it.hours, it.sameDay)), ' ', h('span', { title: it.storage }, storageIcon(it.storage))));
    };
    const manualTile = h('button', { class: 'lbl-tile dashed' + (firstPaint ? ' anim' : ''), onClick: () => openMaker(ctx, null, needle ? { name: q } : {}) },
      h('span', { class: 'lbl-tile-emoji' }, '✍️'), h('span', { class: 'lbl-tile-name' }, needle ? `"${q}"` : 'מדבקה ידנית'), h('span', { class: 'lbl-tile-meta' }, needle ? 'מדבקה ידנית' : 'כל דבר אחר'));
    const addTile = ctx.isManager() ? h('button', { class: 'lbl-tile dashed' + (firstPaint ? ' anim' : ''), onClick: () => openItemEditor(ctx, null) },
      h('span', { class: 'lbl-tile-emoji' }, '➕'), h('span', { class: 'lbl-tile-name' }, 'פריט חדש'), h('span', { class: 'lbl-tile-meta' }, 'לרשימה הקבועה')) : null;

    if (!items.length) {
      mount(gridHost, h('div', { class: 'card framed lbl-empty' },
        empty('🏷️', ctx.isManager() ? 'עוד אין פריטים. מוסיפים פעם אחת את מה שאנחנו מכינים (גבינה מגורדת, זיתים, בצק…) ומאז כל מדבקה זה לחיצה אחת.' : 'עוד אין פריטים קבועים. בינתיים אפשר מדבקה ידנית לכל דבר.',
          h('div', { class: 'lbl-empty-acts' },
            ctx.isManager() ? h('button', { class: 'btn primary', onClick: () => openItemEditor(ctx, null) }, '➕ פריט ראשון') : null,
            h('button', { class: 'btn ghost', onClick: () => openMaker(ctx, null) }, '✍️ מדבקה ידנית')))));
      firstPaint = false;
      return;
    }
    mount(gridHost,
      recent.length ? h('div', { class: 'lbl-recent' }, h('span', { class: 'lbl-recent-k' }, 'שוב:'),
        recent.map(it => h('button', { class: 'chip', onClick: () => openMaker(ctx, it) }, it.emoji || '🏷️', ' ', it.name))) : null,
      h('div', { class: 'lbl-grid' }, shown.map(tile), manualTile, needle ? null : addTile),
      !shown.length ? h('p', { class: 'lbl-none' }, 'לא מצאנו. אפשר מדבקה ידנית ☝️') : null,
      h('div', { class: 'lbl-foot-note' }, h('button', { class: 'lbl-size-link', onClick: () => { setSize(size === 's50' ? 'a4' : 's50'); paintGrid(); toast(`מדפיסים על: ${SIZES[getSize()].label}`); } },
        '🖨️ ', SIZES[size].label, ' · החלפה')));
    firstPaint = false;
  }

  // ----- tracker -----
  const paintLog = () => {
    const now = Date.now();
    const logs = openLogs(ctx.store, now);
    const g = { expired: [], today: [], valid: [] };
    logs.forEach(l => g[statusOf(l, now)].push(l));
    const weekAgo = now - 7 * 86400000;
    const week = ctx.store.list('labelLog').filter(l => new Date(l.madeAt).getTime() > weekAgo);
    const made = week.reduce((s, l) => s + (l.qty || 1), 0);
    const handled = ctx.store.list('labelLog').filter(l => l.discarded && new Date(l.discardedAt || l._at).getTime() > weekAgo)
      .sort((a, b) => String(b.discardedAt || '').localeCompare(String(a.discardedAt || '')));

    const row = (l, kind) => {
      const ms = new Date(l.expiresAt) - now;
      const total = new Date(l.expiresAt) - new Date(l.madeAt);
      const frac = total > 0 ? Math.max(0, Math.min(1, ms / total)) : 0;
      return h('div', { class: 'lbl-li ' + kind, role: 'button', tabindex: '0', onClick: e => { if (!e.target.closest('.lbl-li-btn')) openLogActions(ctx, l); } },
        h('span', { class: 'li-emoji' }, l.emoji || '🏷️'),
        h('div', { class: 'li-main' },
          h('div', { class: 'li-title' }, l.name, (l.qty || 1) > 1 ? h('span', { class: 'lbl-x num' }, `×${l.qty}`) : null),
          h('div', { class: 'li-sub' }, `${storageIcon(l.storage)} הוכן ${fmtShort(l.madeAt)}${l.by ? ' · ' + l.by : ''}`),
          h('div', { class: 'lbl-life' }, h('i', { style: { width: (frac * 100).toFixed(1) + '%' } }))),
        h('div', { class: 'lbl-li-side' },
          h('span', { class: 'lbl-left ' + kind }, fmtLeft(ms)),
          kind === 'expired' ? h('button', { class: 'btn danger sm lbl-li-btn', onClick: () => discard(ctx, [l], 'expired') }, 'נזרק ✓') : null));
    };
    const group = (kind, title, sub, list, cls) => list.length ? h('div', { class: 'card lbl-group ' + cls },
      h('div', { class: 'card-head' }, h('h3', title), h('span', { class: 'pill ' + (kind === 'expired' ? 'bad' : kind === 'today' ? 'warn' : 'ok') }, String(list.length))),
      sub ? h('p', { class: 'lbl-hint' }, sub) : null,
      h('div', { class: 'list' }, list.map(l => row(l, kind))),
      kind === 'expired' && list.length > 1 ? h('button', { class: 'btn danger block lbl-all', onClick: () => discard(ctx, list, 'expired') }, `🗑️ זרקנו את כל ה-${list.length}`) : null) : null;

    mount(dyn,
      h('div', { class: 'kpis lbl-kpis' },
        h('div', { class: 'kpi bad' + (g.expired.length ? ' on' : '') }, h('b', String(g.expired.length)), h('span', 'פג תוקף')),
        h('div', { class: 'kpi warn' + (g.today.length ? ' on' : '') }, h('b', String(g.today.length)), h('span', 'פג היום')),
        h('div', { class: 'kpi ok' }, h('b', String(g.valid.length)), h('span', 'בתוקף'))),
      logs.length ? null : h('div', { class: 'card framed' }, empty('✨', 'אין כרגע כלום במעקב. כל מדבקה שמדפיסים נכנסת לפה לבד — ונדע בדיוק מתי לזרוק.',
        h('button', { class: 'btn primary', onClick: () => ctx.nav(ID) }, '🏷️ למדבקה ראשונה'))),
      group('expired', '🗑️ פג תוקף — לזרוק', 'עברו את התאריך. זורקים, ומסמנים כאן.', g.expired, 'alert'),
      group('today', '⏳ פג היום', 'להשתמש קודם בהם.', g.today, 'warn'),
      group('valid', '✅ בתוקף', null, g.valid, 'good'),
      h('div', { class: 'lbl-week' }, `השבוע הודבקו `, h('b', { class: 'num' }, String(made)), ` מדבקות 🏷️`),
      handled.length ? h('details', { class: 'card lbl-hist' },
        h('summary', `טופלו השבוע (${handled.length})`),
        h('div', { class: 'list' }, handled.slice(0, 60).map(l => h('div', { class: 'lbl-li done' },
          h('span', { class: 'li-emoji' }, l.emoji || '🏷️'),
          h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, l.name),
            h('div', { class: 'li-sub' }, `${l.reason === 'used' ? 'נגמר' : 'נזרק'} ${l.discardedAt ? fmtShort(l.discardedAt) : ''} · ${l.discardedBy || ''}`)),
          h('button', { class: 'btn ghost sm', onClick: () => ctx.store.update('labelLog', l.id, { discarded: false, reason: null, discardedAt: null, discardedBy: null }) }, 'החזרה'))))) : null,
    );
  };

  // ----- items (manager) -----
  const paintItems = () => {
    const items = sortItems(ctx.store.list('labelItems'));
    mount(dyn,
      h('button', { class: 'btn primary block lbl-add', onClick: () => openItemEditor(ctx, null) }, '➕ פריט חדש'),
      items.length ? h('div', { class: 'card' }, h('div', { class: 'list' }, items.map(it => h('div', { class: 'li lbl-item-li', role: 'button', tabindex: '0', onClick: () => openItemEditor(ctx, it) },
        h('span', { class: 'li-emoji' }, it.emoji || '🏷️'),
        h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, it.name),
          h('div', { class: 'li-sub' }, [fmtShelf(it.hours, it.sameDay), `${storageIcon(it.storage)} ${it.storage || ''}`, (it.allergens || []).join(', ') || null].filter(Boolean).join(' · '))),
        h('span', { class: 'lbl-chev', 'aria-hidden': 'true' }, '‹'))))) :
        h('div', { class: 'card framed' }, empty('📋', 'הרשימה ריקה. מוסיפים כל מה שנכנס לקופסה: גבינות, ירקות חתוכים, רטבים פתוחים, בצקים.')),
      h('p', { class: 'lbl-hint center' }, 'התוקף נספר מרגע ההכנה/הפתיחה. "לאותו יום" = עד סוף יום העבודה (03:00).'));
  };

  const paint = () => {
    paintTabs();
    if (tab === 'make') { paintAlert(); paintGrid(); }
    else if (tab === 'log') paintLog();
    else paintItems();
  };
  const off = ui_live(ctx, tab === 'make' ? gridHost : dyn, paint);
  const timer = setInterval(() => { if (!document.hidden && tab !== 'items') { const y = window.scrollY; paint(); window.scrollTo(0, y); } }, 30000);
  mounted = { root, ctx };
  if (pendingOpen) {
    const id = pendingOpen; pendingOpen = null;
    setTimeout(() => openFromId(ctx, id), 60);
  }
  return () => { off(); clearInterval(timer); if (mounted && mounted.root === root) mounted = null; };
}
const ui_live = (ctx, host, paint) => ctx.ui.live(ctx.store, ['labelItems', 'labelLog'], host, paint);

function openFromId(ctx, id) {
  if (id === 'manual') return openMaker(ctx, null);
  const it = ctx.store.get('labelItems', id);
  if (it) openMaker(ctx, it);
}

// ---------- home widgets ----------
function widgets(ctx) {
  const logs = openLogs(ctx.store);
  if (!logs.length) return [];
  ensureStyle();
  const now = Date.now();
  const out = [];
  const expired = logs.filter(l => new Date(l.expiresAt).getTime() <= now);
  if (expired.length) {
    const n = expired.reduce((s, l) => s + (l.qty || 1), 0);
    out.push({ order: 8, el: h('div', { class: 'card alert m-labels lbl-w' },
      h('div', { class: 'card-head' }, h('span', { class: 'lbl-w-ico' }, '🗑️'), h('h3', `${boxes(n)} ${n === 1 ? 'פג תוקפה' : 'פג תוקפן'} - לזרוק`)),
      h('div', { class: 'list' }, expired.slice(0, 4).map(l => h('div', { class: 'lbl-li expired' },
        h('span', { class: 'li-emoji' }, l.emoji || '🏷️'),
        h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, l.name, (l.qty || 1) > 1 ? h('span', { class: 'lbl-x num' }, `×${l.qty}`) : null),
          h('div', { class: 'li-sub' }, `${storageIcon(l.storage)} ${l.storage || ''} · ${fmtLeft(new Date(l.expiresAt) - now)}`)),
        h('button', { class: 'btn danger sm', onClick: () => discard(ctx, [l], 'expired') }, 'נזרק ✓')))),
      h('button', { class: 'btn ghost sm lbl-w-more', onClick: () => ctx.nav(`${ID}/log`) }, expired.length > 4 ? `עוד ${expired.length - 4} · למעקב התוקף` : 'למעקב התוקף')) });
  }
  const soon = logs.filter(l => { const t = new Date(l.expiresAt).getTime(); return t > now && t - now <= 6 * HOUR; });
  if (soon.length) {
    out.push({ order: 30, el: h('div', { class: 'card warn m-labels lbl-w' },
      h('div', { class: 'card-head' }, h('span', { class: 'lbl-w-ico' }, '⏳'), h('h3', 'פג בשעות הקרובות'), h('span', { class: 'pill warn' }, String(soon.length))),
      h('div', { class: 'list' }, soon.slice(0, 4).map(l => h('div', { class: 'lbl-li today', role: 'button', tabindex: '0', onClick: () => openLogActions(ctx, l) },
        h('span', { class: 'li-emoji' }, l.emoji || '🏷️'),
        h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, l.name, (l.qty || 1) > 1 ? h('span', { class: 'lbl-x num' }, `×${l.qty}`) : null),
          h('div', { class: 'li-sub' }, `${storageIcon(l.storage)} ${l.storage || ''} · עד ${fmtShort(l.expiresAt)}`)),
        h('span', { class: 'lbl-left today' }, fmtLeft(new Date(l.expiresAt) - now))))),
      soon.length > 4 ? h('button', { class: 'btn ghost sm lbl-w-more', onClick: () => ctx.nav(`${ID}/log`) }, `עוד ${soon.length - 4} · למעקב`) : null) });
  }
  return out;
}

// ---------- styles ----------
const CSS = `
.m-labels .lbl-back{display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:0 4px;font-weight:700;font-size:14px;color:var(--gold-d);text-decoration:none}
.m-labels .lbl-hero{padding:2px 4px 12px}
.m-labels .lbl-hero-t{font:900 28px/1.1 var(--serif);color:var(--brown)}
.m-labels .lbl-hero-s{color:var(--muted);font-weight:600;font-size:14px;margin-top:3px}
.m-labels .lbl-badge-bad{background:var(--bad)!important;color:var(--card)!important}
.m-labels .lbl-strip{display:flex;align-items:center;gap:10px;width:100%;min-height:50px;padding:0 14px;margin-bottom:12px;border-radius:14px;background:var(--bad);color:var(--card);font-size:15px;box-shadow:0 8px 20px -10px rgba(168,58,44,.8);text-align:start}
.m-labels .lbl-strip:active{transform:scale(.98)}
.m-labels .lbl-strip-dot{width:10px;height:10px;border-radius:50%;background:var(--card);animation:lblPulse 1.2s infinite;flex:none}
@keyframes lblPulse{50%{opacity:.25;transform:scale(.7)}}
.m-labels .lbl-recent{display:flex;gap:8px;align-items:center;overflow-x:auto;scrollbar-width:none;margin:0 -14px 10px;padding:0 14px 2px}
.m-labels .lbl-recent::-webkit-scrollbar{display:none}
.m-labels .lbl-recent .chip{flex:none;min-height:38px}
.m-labels .lbl-recent-k{flex:none;font-weight:800;font-size:13px;color:var(--muted)}
.m-labels .lbl-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:9px}
@media (min-width:560px){.m-labels .lbl-grid{grid-template-columns:repeat(4,1fr)}}
.m-labels .lbl-tile{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:5px;min-height:132px;padding:22px 6px 10px;border-radius:18px;background:var(--card);border:1px solid var(--line);box-shadow:var(--shadow);text-align:center;transition:transform .12s ease,box-shadow .12s}
.m-labels .lbl-tile:active{transform:scale(.94);box-shadow:none}
.m-labels .lbl-tile.anim{animation:lblIn .32s cubic-bezier(.2,.9,.3,1.2) both;animation-delay:calc(var(--i,0) * 16ms)}
@keyframes lblIn{from{opacity:0;transform:translateY(8px) scale(.96)}}
.m-labels .lbl-tile.dashed{border:1.5px dashed var(--line-2);background:transparent;box-shadow:none}
.m-labels .lbl-tile-emoji{font-size:34px;line-height:1.1;filter:drop-shadow(0 3px 4px rgba(90,52,23,.18))}
.m-labels .lbl-tile-name{font:700 14px/1.2 var(--sans);color:var(--ink);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:2.4em}
.m-labels .lbl-tile-meta{font-size:12px;font-weight:700;color:var(--muted);margin-top:auto}
.m-labels .lbl-shelf{background:var(--paper-2);border-radius:999px;padding:2px 7px;color:var(--brown-2)}
.m-labels .lbl-tile-badge{position:absolute;top:6px;inset-inline-start:6px;font:800 10.5px/1 var(--sans);padding:4px 6px;border-radius:999px;background:var(--ok-bg);color:var(--ok)}
.m-labels .lbl-tile-badge.bad{background:var(--bad);color:var(--card);animation:lblPulse 1.6s infinite}
.m-labels .lbl-none{text-align:center;color:var(--muted);padding:12px}
.m-labels .lbl-foot-note{text-align:center;margin:16px 0 6px}
.m-labels .lbl-size-link{min-height:40px;padding:0 14px;border-radius:999px;color:var(--muted);font-weight:700;font-size:13px}
.m-labels .lbl-empty .empty p{max-width:320px;margin-inline:auto}
.m-labels .lbl-empty-acts{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}
.m-labels .lbl-hint{font-size:12.5px;color:var(--muted);font-weight:500;margin-top:3px}
.m-labels .lbl-hint.bad{color:var(--bad);font-weight:700}
.m-labels .lbl-hint.center{text-align:center;margin:10px 0}

/* maker sheet */
.m-labels.lbl-maker,.m-labels.lbl-editor{display:flex;flex-direction:column;gap:14px}
.m-labels .lbl-stage{display:flex;justify-content:center;align-items:center;padding:18px 8px 20px;margin:0 -16px;background:radial-gradient(ellipse at 50% 40%,rgba(184,145,58,.16),transparent 70%),repeating-linear-gradient(-45deg,transparent 0 9px,rgba(90,52,23,.035) 9px 10px)}
.m-labels .lbl-scale{width:calc(50mm * var(--k));height:calc(30mm * var(--k));flex:none;transform:rotate(-1.2deg);transition:transform .25s}
.m-labels .lbl-scale.a4{width:calc(70mm * var(--k));height:calc(37mm * var(--k))}
.m-labels .lbl-scale:active{transform:rotate(0) scale(1.02)}
.m-labels .lbl-scale .lbl{transform:scale(var(--k));transform-origin:top right;border-radius:2.2mm;box-shadow:0 1px 0 rgba(0,0,0,.08),0 10px 22px -10px rgba(40,24,10,.55),0 0 0 .3mm rgba(0,0,0,.08)}
.m-labels .lbl-row{display:flex;align-items:center;gap:10px}
.m-labels .lbl-row.qty{background:var(--paper);border-radius:14px;padding:10px 12px}
.m-labels .lbl-field{display:flex;flex-direction:column;gap:7px}
.m-labels .lbl-flabel{font:800 13px/1 var(--sans);color:var(--brown-2)}
.m-labels .lbl-flabel:empty{display:none}
.m-labels .lbl-sub{font:700 12px/1 var(--sans);color:var(--muted);margin-top:4px}
.m-labels .lbl-dt{position:relative;flex:1;min-width:0;display:flex;align-items:center;gap:10px;min-height:56px;padding:6px 14px;border-radius:14px;border:1.5px solid var(--line-2);background:var(--card)}
.m-labels .lbl-dt:focus-within{border-color:var(--gold);box-shadow:0 0 0 3px rgba(184,145,58,.2)}
.m-labels .lbl-dt-ico{font-size:20px}
.m-labels .lbl-dt-txt{flex:1;display:flex;flex-direction:column;min-width:0}
.m-labels .lbl-dt-big{font:800 17px/1.2 var(--sans);color:var(--ink)}
.m-labels .lbl-dt-small{font-size:12px;color:var(--muted);font-weight:600}
.m-labels .lbl-dt-edit{font-size:12.5px;font-weight:800;color:var(--gold-d)}
.m-labels .lbl-dt-native{position:absolute;inset:0;width:100%;height:100%;min-height:0;opacity:0;cursor:pointer;border:none;padding:0;z-index:1}
.m-labels .lbl-made-chips{display:flex;flex-direction:column;gap:6px;flex:none}
.m-labels .lbl-made-chips .chip{min-height:36px;justify-content:center}
.m-labels .lbl-chips{display:flex;flex-wrap:wrap;gap:7px}
.m-labels .lbl-chips.scroll{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;margin:0 -16px;padding:2px 16px}
.m-labels .lbl-chips.scroll::-webkit-scrollbar{display:none}
.m-labels .lbl-chips .chip{flex:none;min-height:40px}
.m-labels .chip.sm{min-height:40px}
.m-labels .chip.def:not(.on){border-color:var(--gold);color:var(--gold-d)}
.m-labels .lbl-by{font-weight:700}
.m-labels .lbl-printer{border:1px dashed var(--line-2);border-radius:14px;padding:4px 12px}
.m-labels .lbl-printer summary{min-height:40px;display:flex;align-items:center;font-weight:700;font-size:14px;color:var(--muted);cursor:pointer;list-style:none}
.m-labels .lbl-printer summary::-webkit-details-marker{display:none}
.m-labels .lbl-printer[open]{padding-bottom:12px}
.m-labels .lbl-printer[open] > *:not(summary){margin-top:8px}
.m-labels .lbl-emoji-in{width:64px;flex:none;text-align:center;font-size:24px;padding:6px}
.m-labels .lbl-emo{flex:none;width:42px;height:42px;border-radius:12px;font-size:24px;background:var(--paper)}
.m-labels .lbl-emo:active{transform:scale(.9)}
.m-labels .lbl-hours-in{width:90px;flex:none;text-align:center;font-weight:800}
.m-labels .lbl-hours{margin-top:4px}
.m-labels .lbl-del{margin-top:6px}

/* the label: black on white, always (also in dark mode) */
.m-labels .lbl{background:#fff;color:#000;direction:rtl;font-family:Heebo,Arial,sans-serif;display:flex;flex-direction:column;overflow:hidden;box-sizing:border-box;text-align:right;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.m-labels .lbl.s50{width:50mm;height:30mm;padding:1.5mm 2.2mm 1.1mm}
.m-labels .lbl.a4{width:70mm;height:37mm;padding:2.6mm 4mm 2mm}
.m-labels .lbl-name{font-weight:800;font-size:13pt;line-height:1.08;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:-.2pt}
.m-labels .lbl-name.m{font-size:11pt}.m-labels .lbl-name.l{font-size:9.5pt}.m-labels .lbl-name.xl{font-size:8pt;white-space:normal;max-height:2.2em}
.m-labels .lbl-made{font-size:7pt;font-weight:600;margin-top:.5mm;white-space:nowrap}
.m-labels .lbl-exp{margin-top:.8mm;border:.45mm solid #000;border-radius:1mm;padding:.4mm 1.2mm .5mm;font-size:8.1pt;line-height:1.2;white-space:nowrap;overflow:hidden}
.m-labels .lbl-exp-k{font-weight:700}
.m-labels .lbl-exp-v{font-weight:800}
.m-labels .lbl-meta{font-size:6.6pt;font-weight:700;margin-top:.6mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.m-labels .lbl-alg{font-size:6.4pt;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.m-labels .lbl-foot{margin-top:auto;display:flex;justify-content:space-between;align-items:flex-end;font-size:5.4pt;font-weight:700;letter-spacing:.2pt;opacity:.9}
.m-labels .lbl.a4 .lbl-name{font-size:16pt}.m-labels .lbl.a4 .lbl-name.m{font-size:14pt}.m-labels .lbl.a4 .lbl-name.l{font-size:12pt}.m-labels .lbl.a4 .lbl-name.xl{font-size:10pt}
.m-labels .lbl.a4 .lbl-made{font-size:8.6pt;margin-top:1mm}
.m-labels .lbl.a4 .lbl-exp{font-size:9.6pt;margin-top:1.2mm;padding:.6mm 1.8mm .8mm;border-width:.5mm}
.m-labels .lbl.a4 .lbl-meta{font-size:8pt;margin-top:1mm}
.m-labels .lbl.a4 .lbl-alg{font-size:7.8pt}
.m-labels .lbl.a4 .lbl-foot{font-size:6.6pt}

/* tracker */
.m-labels .lbl-kpis{margin-bottom:12px}
.m-labels .kpi.bad.on{background:var(--bad);}.m-labels .kpi.bad.on b,.m-labels .kpi.bad.on span{color:var(--card)}
.m-labels .kpi.warn.on{background:var(--warn-bg)}.m-labels .kpi.warn.on b{color:var(--warn)}
.m-labels .kpi.ok b{color:var(--ok)}
.m-labels .lbl-li{display:flex;align-items:center;gap:10px;padding:10px 2px;border-bottom:1px dashed var(--line);min-height:60px;cursor:pointer}
.m-labels .lbl-li:last-child{border-bottom:none}
.m-labels .lbl-li:active{background:var(--line);border-radius:10px}
.m-labels .lbl-li .li-title{white-space:nowrap}
.m-labels .lbl-li .li-sub{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.m-labels .lbl-x{color:var(--muted);font-weight:800;margin-right:6px}
.m-labels .lbl-li-side{display:flex;flex-direction:column;align-items:flex-end;gap:6px;flex:none}
.m-labels .lbl-left{font:800 12.5px/1.2 var(--sans);padding:4px 9px;border-radius:999px;white-space:nowrap;background:var(--ok-bg);color:var(--ok)}
.m-labels .lbl-left.today{background:var(--warn-bg);color:var(--warn)}
.m-labels .lbl-left.expired{background:var(--bad-bg);color:var(--bad)}
.m-labels .lbl-life{height:4px;border-radius:2px;background:var(--line);margin-top:6px;overflow:hidden;max-width:220px}
.m-labels .lbl-life i{display:block;height:100%;border-radius:2px;background:var(--ok);transition:width .4s}
.m-labels .lbl-li.today .lbl-life i{background:var(--warn)}
.m-labels .lbl-li.expired .lbl-life{background:var(--bad-bg)}
.m-labels .lbl-all{margin-top:10px}
.m-labels .lbl-week{text-align:center;color:var(--muted);font-weight:600;margin:14px 0}
.m-labels .lbl-week b{color:var(--brown);font-size:1.15em}
.m-labels .lbl-hist summary{min-height:40px;display:flex;align-items:center;font-weight:700;color:var(--brown-2);cursor:pointer}
.m-labels .lbl-li.done{opacity:.75;cursor:default}
.m-labels .lbl-add{margin-bottom:12px}
.m-labels .lbl-item-li{cursor:pointer}
.m-labels .lbl-chev{font-size:22px;color:var(--muted)}
.m-labels.lbl-act{display:flex;flex-direction:column;gap:10px;padding-bottom:6px}
.m-labels .lbl-act-info{display:flex;flex-direction:column;gap:4px;margin-bottom:4px}
.m-labels .lbl-act-info .pill{font-size:14px;padding:5px 12px}

/* home widgets */
.m-labels.lbl-w .card-head h3{font-size:17px}
.m-labels .lbl-w-ico{font-size:22px}
.m-labels .lbl-w-more{margin-top:8px}

/* printing */
.m-labels.lbl-print-root{display:none}
@media print{
  body.printing-labels{background:#fff!important;padding:0!important;margin:0!important}
  body.printing-labels > *:not(.lbl-print-root){display:none!important}
  .m-labels.lbl-print-root{display:block!important}
  .m-labels.lbl-print-root .lbl{border-radius:0;box-shadow:none}
  .m-labels .lbl-sheet.s50 .lbl{break-after:page;page-break-after:always}
  .m-labels .lbl-sheet.s50 .lbl:last-child{break-after:auto;page-break-after:auto}
  .m-labels .lbl-page{width:210mm;height:296mm;padding-top:.5mm;display:grid;grid-template-columns:repeat(3,70mm);grid-auto-rows:37mm;overflow:hidden;break-after:page;page-break-after:always}
  .m-labels .lbl-page:last-child{break-after:auto;page-break-after:auto}
  .m-labels .lbl.blank{visibility:hidden}
}
`;
function ensureStyle() {
  if (document.getElementById('css-' + ID)) return;
  document.head.appendChild(h('style', { id: 'css-' + ID }, CSS));
}

// ---------- module ----------
export default {
  id: ID,
  title: 'מדבקות סימון',
  render,
  widgets,
  quick: () => [{ emoji: '🏷️', label: 'מדבקה לקופסה', run: ctx => ctx.nav(ID) }],
  badge: () => null,
  // ctx.module('labels').openPrint(ctx, itemId?) — opens the label maker (optionally straight on an item; 'manual' = one-off)
  openPrint(ctx, itemId) {
    const onMaker = /^#\/labels\/?$/.test(location.hash);
    if (onMaker && mounted && mounted.root.isConnected) { if (itemId) openFromId(mounted.ctx, itemId); return; }
    pendingOpen = itemId || null;
    ctx.nav(ID);
  },
  // for other modules (safety): how many labelled boxes are past their date right now
  expiredCount(ctx) { const now = Date.now(); return openLogs(ctx.store, now).filter(l => new Date(l.expiresAt).getTime() <= now).length; },
};
