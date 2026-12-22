// הזמנות סחורה: the shared ordering list for Lidor, Arik and Kobi.
// One cart doc per line (doc id = productId, or a generated id for free text), live for everyone.
import * as ui from '../../ui/index.js';
const { h, mount, modal, formDialog, confirmDialog, fmtQty } = ui;

const UNITS = ['יח׳', 'ק״ג', 'שק', 'ארגז', 'קרטון', 'חבילה', 'ליטר', 'תבנית'];
const TABS = [
  { id: 'list', label: 'הרשימה' },
  { id: 'catalog', label: 'קטלוג' },
  { id: 'suppliers', label: 'ספקים' },
  { id: 'history', label: 'היסטוריה' },
];
const SS_PENDING = 'hg:orders:pending';
const LS_SWIPE = 'hg:orders:swipeHintSeen';
const view = { catSup: 'all', catSearch: '', histSup: 'all', histAll: false };
let flash = { id: null, at: 0 };
let lastToast = null;
let dragging = false;

// ---------- small helpers ----------
const nowISO = () => new Date().toISOString();
const r2 = n => Math.round(Number(n) * 100) / 100;
const pad = n => String(n).padStart(2, '0');
const meOf = ctx => (ctx.me && ctx.me()) || {};
const firstName = s => String(s || '').trim().split(/\s+/)[0] || '';
const clean = d => { const o = { ...d }; delete o._at; delete o._by; return o; };
// "5 תבניות", "1 ארגז", "20 ק״ג": the unit as you would say it after the number
const PLURAL = { 'שק': 'שקים', 'ארגז': 'ארגזים', 'קרטון': 'קרטונים', 'חבילה': 'חבילות', 'תבנית': 'תבניות', 'יחידה': 'יחידות', 'קופסה': 'קופסאות', 'דלי': 'דליים', 'פח': 'פחים' };
const unitFor = (q, unit) => (unit && Number(q) > 1 && PLURAL[unit]) || unit || '';
const unitsWord = unit => (unit === 'יח׳' || !unit ? 'יחידות' : PLURAL[unit] || unit);
const qtyTxt = (q, unit) => `${fmtQty(q)}${unit ? ' ' + unitFor(q, unit) : ''}`;
const qtyEl = (q, unit) => [h('span', { class: 'num' }, fmtQty(q)), unit ? ' ' + unitFor(q, unit) : ''];
const plusQ = (q, unit) => h('b', { class: 'qa-q' }, h('span', { class: 'num' }, '+' + fmtQty(q)), unit ? ' ' + unitFor(q, unit) : '');
const dowNow = () => new Date().getDay();
const ddmm = iso => { const d = ui.parseISO(iso); return `${d.getDate()}/${d.getMonth() + 1}`; };
const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'he');

const allSups = ctx => ctx.store.list('suppliers').sort(byName);
const allProds = ctx => ctx.store.list('products');
const cartList = ctx => ctx.store.list('cart').filter(c => Number(c.qty) > 0);
const supOf = (ctx, id) => (id ? ctx.store.get('suppliers', id) : null);
const empOf = (ctx, id) => (id ? ctx.store.get('employees', id) : null);
const prodEmoji = (ctx, item) => {
  const p = item.productId ? ctx.store.get('products', item.productId) : null;
  return (p && p.emoji) || item.emoji || guessEmoji(item.name) || '📝';
};
function personAvatar(ctx, name, id, cls = 'sm') {
  const e = empOf(ctx, id);
  const a = ui.avatar(name || (e && e.name) || '?', (e && e.color) || ui.colorFor(name || ''));
  a.classList.add(cls);
  a.title = name || '';
  return a;
}
function emojiDot(e, cls = '') { return h('span', { class: 'mo-emo ' + cls, 'aria-hidden': 'true' }, e || '🚚'); }

// A sheet that also closes when the route changes (phone back button), so it never floats over another screen.
function sheet(opts) {
  let m = null, closed = false;
  const onHash = () => m && m.close();
  m = modal({ ...opts, onClose: () => { if (closed) return; closed = true; window.removeEventListener('hashchange', onHash); opts.onClose && opts.onClose(); } });
  window.addEventListener('hashchange', onHash);
  return m;
}
function toastOnce(msg, opts) {
  if (lastToast && lastToast.isConnected) lastToast.remove();
  ui.toast(msg, opts);
  const w = document.querySelector('.toasts');
  lastToast = w ? w.lastElementChild : null;
}

// ---------- Hebrew text matching ----------
const FINALS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
export function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/[\u0591-\u05C7]/g, '')
    .replace(/[״׳"'`]/g, '')
    .replace(/[ךםןףץ]/g, c => FINALS[c])
    .replace(/[-–—_/.()+]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
function variants(w) {
  const v = [w];
  if (w.length >= 4 && w[0] === 'ה') v.push(w.slice(1));
  for (const x of [...v]) if (x.length >= 5 && /(ימ|ות)$/.test(x)) v.push(x.slice(0, -2));
  for (const x of [...v]) if (x.length >= 4 && /[הת]$/.test(x)) v.push(x.slice(0, -1));
  return v;
}
const NUMW = Object.fromEntries(Object.entries({
  'אחד': 1, 'אחת': 1, 'שניים': 2, 'שנים': 2, 'שתיים': 2, 'שתים': 2, 'שני': 2, 'שתי': 2, 'שלוש': 3, 'שלושה': 3,
  'ארבע': 4, 'ארבעה': 4, 'חמש': 5, 'חמישה': 5, 'שש': 6, 'שישה': 6, 'שבע': 7, 'שבעה': 7, 'שמונה': 8,
  'תשע': 9, 'תשעה': 9, 'עשר': 10, 'עשרה': 10, 'חצי': 0.5, 'תריסר': 12, 'עשרים': 20, 'שלושים': 30,
  'ארבעים': 40, 'חמישים': 50, 'מאה': 100,
}).map(([k, v]) => [norm(k), v]));
const UNIT_WORDS = {};
Object.entries({
  'יח׳': ['יח׳', 'יחידה', 'יחידות'], 'ק״ג': ['ק״ג', 'קילו', 'קילוגרם', 'קילוגרמים', 'קילואים'],
  'שק': ['שק', 'שקים', 'שקי'], 'ארגז': ['ארגז', 'ארגזים'], 'קרטון': ['קרטון', 'קרטונים'],
  'חבילה': ['חבילה', 'חבילות'], 'ליטר': ['ליטר', 'ליטרים'], 'תבנית': ['תבנית', 'תבניות'],
}).forEach(([u, ws]) => ws.forEach(w => { UNIT_WORDS[norm(w)] = u; }));
const isNumTok = n => /^\d/.test(n) || NUMW[n] != null;

function usageMap(ctx) {
  const since = Date.now() - 60 * 86400000, u = {};
  for (const o of ctx.store.list('orders')) {
    if (new Date(o.sentAt).getTime() < since) continue;
    for (const l of o.lines || []) if (l.productId) u[l.productId] = (u[l.productId] || 0) + 1;
  }
  return u;
}
function scoreProduct(qn, p, usage) {
  if (!qn) return 0;
  const pn = norm(p.name);
  const qw = qn.split(' '), pw = pn.split(' ');
  const qv = qw.map(variants), pv = pw.map(variants);
  let s = 0;
  if (pn === qn || (qw.length === pw.length && qv.every((vs, i) => vs.some(x => pv[i].includes(x))))) s = 100;
  else if (pn.startsWith(qn)) s = 85;
  else {
    const hit = qv.map(vs => pv.some(ps => vs.some(x => x.length >= 2 && ps.some(y => y.startsWith(x)))));
    const n = hit.filter(Boolean).length;
    if (n === qw.length) s = 70;
    else if (pn.includes(qn)) s = 55;
    else if (n) s = 30 * n / qw.length;
  }
  if (!s) return 0;
  return s + Math.min(8, usage[p.id] || 0) + Math.min(2, (Number(p.par) || 0) / 10) - pn.length * 0.02;
}
function rankProducts(ctx, name, usage = usageMap(ctx)) {
  const qn = norm(name);
  if (!qn) return [];
  return allProds(ctx).map(p => ({ p, s: scoreProduct(qn, p, usage) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s);
}
function findExact(ctx, name) {
  const r = rankProducts(ctx, name, {});
  return r.length && r[0].s >= 99 ? r[0].p : null;
}
// one clear winner (e.g. "חלב" -> "חלב 3%"), never a coin toss between "קמח לבן" and "קמח מלא"
function findLikely(ctx, name) {
  const r = rankProducts(ctx, name);
  if (!r.length) return null;
  if (r[0].s >= 99) return r[0].p;
  return r[0].s >= 70 && (!r[1] || r[1].s < r[0].s - 12) ? r[0].p : null;
}
function wordBank(ctx) {
  const set = new Set();
  for (const p of allProds(ctx)) for (const w of norm(p.name).split(' ')) variants(w).forEach(v => set.add(v));
  return [...set];
}
// "10 קמח" | "קמח 10" | "2 ארגזים של עגבניות" | "שמרים" -> {qty|null, unit|null, name}
export function parseOne(str) {
  const toks = String(str).replace(/(\d)([^\d\s.,])/g, '$1 $2').replace(/([^\d\s.,x×*])(\d)/g, '$1 $2').trim().split(/\s+/).filter(Boolean);
  let qty = null, unit = null;
  const name = [];
  for (const t of toks) {
    const n = norm(t);
    const m = String(t).trim().match(/^[x×*]?(\d+(?:[.,]\d+)?|[.,]\d+)[x×*]?$/);
    if (m && qty == null) { qty = parseFloat(m[1].replace(',', '.').replace(/^\./, '0.')); continue; }
    if (qty == null && NUMW[n] != null && toks.length > 1) { qty = NUMW[n]; continue; }
    if (!unit && UNIT_WORDS[n]) { unit = UNIT_WORDS[n]; continue; }
    if (n === 'של' || n === 'עוד') continue;
    name.push(t);
  }
  return { qty, unit, name: name.join(' ').trim() };
}
// "10 קמח, 2 שמרים וגם ארגז עגבניות ובצל" -> ["10 קמח", "2 שמרים", "ארגז עגבניות", "בצל"]
export function splitItems(text, bank = []) {
  const isWord = w => w.length >= 2 && (!!UNIT_WORDS[w] || variants(w).some(v => bank.some(b => b.startsWith(v))));
  const parts = String(text || '').replace(/(\d),(\d)/g, '$1.$2').split(/[,،;\n]+|\s+(?:וגם|ועוד)\s+|\s\+\s/).map(s => s.trim()).filter(Boolean);
  const out = [];
  for (const part of parts) {
    const toks = part.replace(/(^|\s)ו-(?=\S)/g, '$1ו').split(/\s+/);
    let cur = [], hasName = false;
    for (const t of toks) {
      const n = norm(t);
      if (cur.length && n.length >= 2 && n[0] === 'ו') {
        const rest = n.slice(1);
        const restNum = isNumTok(rest);
        if ((restNum && hasName) || (hasName && isWord(rest) && !isWord(n))) {
          out.push(cur.join(' '));
          cur = [t.slice(1)];
          hasName = !restNum && !UNIT_WORDS[rest];
          continue;
        }
      }
      cur.push(t);
      if (!isNumTok(n) && !UNIT_WORDS[n]) hasName = true;
    }
    if (cur.length) out.push(cur.join(' '));
  }
  return out;
}
function resolveItem(ctx, raw, usage) {
  const p = parseOne(raw);
  if (!p.name) return null;
  const best = rankProducts(ctx, p.name, usage)[0];
  if (best && best.s >= 55) {
    const pr = best.p;
    return { product: pr, name: pr.name, qty: p.qty ?? (Number(pr.step) || 1), unit: p.unit || pr.unit || '' };
  }
  return { product: null, name: p.name, qty: p.qty ?? 1, unit: p.unit || '' };
}

const EMOJI_GUESS = [[/קמח/, '🌾'], [/שמר/, '🧫'], [/מלח/, '🧂'], [/סוכר/, '🍚'], [/שמנ |שמנ$|שמן/, '🫗'], [/מרגרינ|חמא/, '🧈'],
  [/שומשומ/, '⚪'], [/זעתר/, '🌿'], [/נוטל|שוקו/, '🍫'], [/גבינ|בולגרי|צהוב|מוצרל|פרמז/, '🧀'], [/ביצ/, '🥚'], [/טונה|דג/, '🐟'],
  [/זית|קלמט/, '🫒'], [/תירס/, '🌽'], [/פטרי/, '🍄'], [/תפוח|תפוא/, '🥔'], [/בצל/, '🧅'], [/חציל/, '🍆'], [/תרד|חסה|פטרוזיל|כוסבר/, '🥬'],
  [/עגבני|רוטב|קטשופ/, '🍅'], [/אריסה|סחוג|חריפ|פלפל/, '🌶️'], [/מימ|מים/, '💧'], [/סודה/, '🫧'], [/קולה|ספרייט|פאנטה|שתיי|מיצ/, '🥤'],
  [/קפה/, '☕'], [/חלב|שמנת/, '🥛'], [/כוס|מכס/, '🥤'], [/שקית|שקיות/, '🛍️'], [/קופס|אריז/, '📦'], [/מפית|נייר|טואלט|מגבת/, '🧻'],
  [/כפפ/, '🧤'], [/סבונ|ניקוי|אקונומ|ספוג|נוזל/, '🧽'], [/זבל/, '🗑️'], [/מדבק/, '🏷️'], [/לימונ/, '🍋'], [/שומ /, '🧄']];
function guessEmoji(name) {
  const n = norm(name);
  for (const [re, e] of EMOJI_GUESS) if (re.test(n)) return e;
  return '';
}

// ---------- supplier days / cutoff ----------
const isOrderDay = (sup, d = dowNow()) => !!sup && Array.isArray(sup.days) && sup.days.map(Number).includes(d);
function daysUntilOrder(sup, from = 0) {
  if (!sup || !Array.isArray(sup.days) || !sup.days.length) return null;
  for (let i = from; i < from + 7; i++) if (isOrderDay(sup, (dowNow() + i) % 7)) return i;
  return null;
}
const dayWord = d => (d === 0 ? 'היום' : d === 1 ? 'מחר' : d === 7 ? `יום ${ui.DAYS_SHORT[dowNow()]} הבא` : `יום ${ui.DAYS_SHORT[(dowNow() + d) % 7]}`);
function minsToCutoff(sup) {
  if (!sup || !/^\d{1,2}:\d{2}$/.test(sup.cutoff || '')) return null;
  const [hh, mm] = sup.cutoff.split(':').map(Number);
  const d = new Date(); d.setHours(hh, mm, 0, 0);
  return Math.round((d - Date.now()) / 60000);
}
const cutMin = sup => { const mm = /^(\d{1,2}):(\d{2})$/.exec((sup && sup.cutoff) || ''); return mm ? Number(mm[1]) * 60 + Number(mm[2]) : 1439; };
// today is an order day and the cutoff has not passed yet
const openToday = sup => { if (!isOrderDay(sup)) return false; const m = minsToCutoff(sup); return m == null || m > 0; };
function fmtDur(min) {
  if (min < 60) return `${min} דק׳`;
  const hr = Math.floor(min / 60), m = min % 60;
  const hs = hr === 1 ? 'שעה' : hr === 2 ? 'שעתיים' : `${hr} שע׳`;
  return m ? `${hs} ו-${m} דק׳` : hs;
}
function nextOrderLabel(sup) {
  const d = daysUntilOrder(sup);
  return d == null ? '' : dayWord(d);
}
// pills for a supplier: today / cutoff countdown / next order day
function supPills(sup) {
  const out = [];
  if (!sup) return out;
  if (isOrderDay(sup)) {
    const m = minsToCutoff(sup);
    if (m == null || m > 0) out.push(ui.pill('📅 יום הזמנה היום', 'gold'));
    if (m != null) {
      if (m > 0) out.push(ui.pill(`⏰ עד ${sup.cutoff} · עוד ${fmtDur(m)}`, m <= 60 ? 'bad' : m <= 180 ? 'warn' : 'info'));
      else {
        // today's window is over: what matters now is the next order day
        const nx = daysUntilOrder(sup, 1);
        out.push(ui.pill(`📅 היום נסגר ב-${sup.cutoff}${nx != null ? ` · הבא: ${dayWord(nx)}` : ''}`, ''));
      }
    }
  } else {
    const n = nextOrderLabel(sup);
    if (n) out.push(ui.pill(`📅 יום הזמנה: ${n}${sup.cutoff ? ' עד ' + sup.cutoff : ''}`, ''));
    else if (sup.cutoff) out.push(ui.pill(`⏰ עד ${sup.cutoff}`, ''));
  }
  return out;
}

// delivery date choices for the message: after midnight "the morning" is today
function deliveryOptions() {
  const t = ui.todayISO(), late = new Date().getHours() < 5;
  return [0, 1, 2, 3].map(i => {
    const iso = ui.addDays(t, i), dn = `יום ${ui.DAYS_SHORT[ui.dayOfWeek(iso)]} ${ddmm(iso)}`;
    const label = i === 0 ? (late ? 'הבוקר' : 'היום') : i === 1 ? 'מחר' : i === 2 ? 'מחרתיים' : `יום ${ui.DAYS_SHORT[ui.dayOfWeek(iso)]}`;
    const phrase = i === 0 ? (late ? `לבוקר, ${dn}` : `להיום, ${dn}`) : i === 1 ? `למחר, ${dn}` : i === 2 ? `למחרתיים, ${dn}` : `ל${dn}`;
    return { iso, label, phrase, date: ddmm(iso), def: late ? i === 0 : i === 1 };
  });
}
function buildMessage(ctx, sup, lines, phrase) {
  const me = meOf(ctx).name || '';
  // plain text on purpose: WhatsApp *bold* markers look like stray stars in the RTL editor above
  const body = lines.map(l => `• ${l.name} – ${qtyTxt(l.qty, l.unit)}${l.note ? ` (${l.note})` : ''}`);
  return [
    sup && sup.contact ? `שלום ${sup.contact} 👋` : 'שלום 👋',
    me ? `כאן ${me} ממאפיית הגבול (יפת 262).` : 'כאן ממאפיית הגבול (יפת 262).',
    `נבקש להזמין ${phrase}:`, '', ...body, '', 'תודה רבה! 🙏',
  ].join('\n');
}

// ---------- cart actions ----------
function markFlash(id) { flash = { id, at: Date.now() }; }
const isFlash = id => flash.id === id && Date.now() - flash.at < 1500;
const mergeNote = (a, b) => (!b ? a || '' : !a ? b : a.includes(b) ? a : `${a} · ${b}`);

function addOne(ctx, item) {
  const store = ctx.store;
  const q0 = Number(item.qty) > 0 ? r2(item.qty) : null;
  let p = item.productId ? store.get('products', item.productId) : null;
  if (!p && item.name && !item.free) p = item.guess ? findLikely(ctx, item.name) : findExact(ctx, item.name);
  const me = meOf(ctx);
  const who = { addedBy: me.name || '', addedById: me.id || null, addedAt: nowISO() };
  let prev, doc;
  if (p) {
    prev = store.get('cart', p.id);
    if (prev && !(Number(prev.qty) > 0)) prev = null;
    const q = q0 ?? (Number(p.step) || 1);
    doc = prev
      ? { ...prev, qty: r2(Number(prev.qty) + q), note: mergeNote(prev.note, item.note) }
      : { id: p.id, productId: p.id, name: p.name, unit: item.unit || p.unit || '', supplierId: p.supplierId || item.supplierId || null, qty: q, note: item.note || '', ...who };
    if (prev && !doc.via && item.via) doc.via = item.via;
  } else {
    const name = String(item.name || '').trim();
    if (!name) return null;
    prev = cartList(ctx).find(c => !c.productId && norm(c.name) === norm(name)) || null;
    const q = q0 ?? 1;
    doc = prev
      ? { ...prev, qty: r2(Number(prev.qty) + q), note: mergeNote(prev.note, item.note), supplierId: prev.supplierId || item.supplierId || null }
      : { productId: null, name, unit: item.unit || '', supplierId: item.supplierId || null, qty: q, note: item.note || '', ...who };
    if (prev && !doc.via && item.via) doc.via = item.via;
  }
  if (!prev && item.via) doc.via = item.via;
  const saved = store.put('cart', clean(doc));
  markFlash(saved.id);
  return { saved, prev: prev ? clean(prev) : null };
}
function undoAdds(ctx, res) {
  for (const r of res.slice().reverse()) r.prev ? ctx.store.put('cart', r.prev) : ctx.store.remove('cart', r.saved.id);
}
// Public: other modules call ctx.module('orders').addToCart(ctx, {...})
// item.via: where it came from ('board' = the team board), shown on the line, never sent to the supplier.
// onUndo: called when the person taps "ביטול" on the toast (so the caller can roll back its own state too).
export function addToCart(ctx, item = {}, { silent = false, guess = true, onUndo } = {}) {
  const r = addOne(ctx, { ...item, guess: guess && !item.productId });
  if (!r) return null;
  if (!silent) {
    ui.haptic(12);
    const added = r.prev ? r2(Number(r.saved.qty) - Number(r.prev.qty)) : r.saved.qty;
    const msg = r.prev
      ? `נוסף לרשימה ✓ ${r.saved.name} +${qtyTxt(added, r.saved.unit)} (סה״כ ${qtyTxt(r.saved.qty, r.saved.unit)})`
      : `נוסף לרשימה ✓ ${r.saved.name} · ${qtyTxt(r.saved.qty, r.saved.unit)}`;
    toastOnce(msg, { kind: 'ok', action: 'ביטול', onAction: () => { undoAdds(ctx, [r]); onUndo && onUndo(); } });
  }
  return r.saved;
}
function addMany(ctx, items, msg, onUndo) {
  const res = items.map(i => addOne(ctx, i)).filter(Boolean);
  if (!res.length) return [];
  ui.haptic(18);
  toastOnce(msg || `נוספו לרשימה ${res.length} פריטים ✓`, { kind: 'ok', action: 'ביטול', onAction: () => { undoAdds(ctx, res); onUndo && onUndo(); }, ms: 4200 });
  return res;
}
function removeLine(ctx, item) {
  const prev = clean(ctx.store.get('cart', item.id) || item);
  ctx.store.remove('cart', item.id);
  ui.haptic(15);
  toastOnce(`${item.name} ירד מהרשימה`, { action: 'ביטול', onAction: () => ctx.store.put('cart', prev) });
}

// ---------- quick add bar (text + voice) ----------
function quickAdd(ctx, { autofocus = false, onAdded } = {}) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let opts = [], sel = 0, rec = null, hideT = null;
  const input = h('input', {
    class: 'qa-input', type: 'text', autocomplete: 'off', enterkeyhint: 'enter', autofocus: autofocus || null,
    placeholder: 'מה חסר? "10 קמח, 2 שמרים"…', 'aria-label': 'הוספה מהירה לרשימה',
    onInput: () => refresh(),
    onFocus: () => { clearTimeout(hideT); refresh(); },
    onBlur: () => { hideT = setTimeout(() => { drop.hidden = true; }, 220); },
    onKeydown: e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (opts.length) { sel = (sel + (e.key === 'ArrowDown' ? 1 : opts.length - 1)) % opts.length; paint(); } }
      else if (e.key === 'Enter') { e.preventDefault(); commit(); }
      else if (e.key === 'Escape') { input.value = ''; refresh(); }
    },
  });
  const drop = h('div', { class: 'qa-drop', hidden: true, role: 'listbox' });
  const mic = SR ? h('button', { class: 'qa-mic', type: 'button', 'aria-label': 'הוספה בקול', title: 'להגיד מה חסר', onClick: () => listen() }, '🎤') : null;
  const addBtn = h('button', { class: 'qa-add', type: 'button', 'aria-label': 'הוספה', onMousedown: e => e.preventDefault(), onClick: () => commit() }, '+');
  const el = h('div', { class: 'qa' }, h('div', { class: 'qa-box' }, mic, input, addBtn), drop);

  function refresh() {
    const txt = input.value.trim();
    opts = []; sel = 0;
    if (txt) {
      const usage = usageMap(ctx);
      const parts = splitItems(txt, wordBank(ctx));
      if (parts.length > 1) {
        const items = parts.map(p => resolveItem(ctx, p, usage)).filter(Boolean);
        if (items.length) opts.push({ kind: 'all', items });
      } else {
        const p = parseOne(parts[0] || txt);
        if (p.name) {
          const ranked = rankProducts(ctx, p.name, usage).filter(x => x.s >= 20).slice(0, 5);
          for (const { p: pr, s } of ranked) opts.push({ kind: 'prod', p: pr, s, qty: p.qty ?? (Number(pr.step) || 1), unit: p.unit || pr.unit || '' });
          if (!ranked.length || ranked[0].s < 99) {
            const free = { kind: 'free', name: p.name, qty: p.qty ?? 1, unit: p.unit || '' };
            if (!ranked.length || ranked[0].s < 55) opts.unshift(free); else opts.push(free);
          }
        }
      }
    }
    paint();
  }
  function paint() {
    const inCart = id => { const c = ctx.store.get('cart', id); return c && Number(c.qty) > 0 ? c : null; };
    const rows = opts.map((o, i) => {
      const cls = 'qa-opt' + (i === sel ? ' sel' : '');
      const go = { onMousedown: e => e.preventDefault(), onClick: () => choose(o) };
      if (o.kind === 'all') {
        return h('div', { class: 'qa-all' },
          h('div', { class: 'qa-all-t' }, `🗣️ זיהינו ${o.items.length} פריטים:`),
          o.items.map(it => h('div', { class: 'qa-all-i' }, h('span', { class: 'e' }, (it.product && it.product.emoji) || guessEmoji(it.name) || '📝'),
            h('span', { class: 'n' }, it.name, !it.product && h('small', ' · חדש')), plusQ(it.qty, it.unit))),
          h('button', { class: 'btn primary block' + (i === sel ? ' sel' : ''), type: 'button', ...go }, `להוסיף הכול (${o.items.length})`));
      }
      if (o.kind === 'prod') {
        const c = inCart(o.p.id), sup = supOf(ctx, o.p.supplierId);
        return h('button', { class: cls, type: 'button', role: 'option', ...go },
          h('span', { class: 'e' }, o.p.emoji || guessEmoji(o.p.name) || '📦'),
          h('span', { class: 'n' }, o.p.name, h('small', [sup ? sup.name : 'בלי ספק', c ? ` · ברשימה ${qtyTxt(c.qty, c.unit)}` : ''].join(''))),
          plusQ(o.qty, o.unit));
      }
      return h('button', { class: cls + ' free', type: 'button', role: 'option', ...go },
        h('span', { class: 'e' }, '✍️'),
        h('span', { class: 'n' }, `להוסיף "${o.name}"`, h('small', 'פריט חדש, נשייך לספק אחר כך')),
        plusQ(o.qty, o.unit));
    });
    mount(drop, rows);
    drop.hidden = !opts.length;
  }
  function choose(o) {
    if (!o) return;
    if (o.kind === 'all') addMany(ctx, o.items.map(it => ({ productId: it.product && it.product.id, name: it.name, qty: it.qty, unit: it.unit })));
    else if (o.kind === 'prod') addToCart(ctx, { productId: o.p.id, qty: o.qty, unit: o.unit !== o.p.unit ? o.unit : undefined });
    else addToCart(ctx, { name: o.name, qty: o.qty, unit: o.unit, free: true });
    input.value = '';
    refresh();
    input.focus({ preventScroll: true });
    onAdded && onAdded();
  }
  function commit() {
    if (!input.value.trim()) { input.focus(); return; }
    if (!opts.length) refresh();
    if (!opts.length) { toastOnce('מה להוסיף? למשל "10 קמח" או "2 ארגזים עגבניות"'); return; }
    choose(opts[sel]);
  }
  function listen() {
    if (rec) { rec.stop(); return; }
    try {
      rec = new SR();
      rec.lang = 'he-IL'; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
      const base = input.value.trim();
      rec.onresult = e => {
        let t = '';
        for (const r of e.results) t += r[0].transcript;
        input.value = (base ? base + ', ' : '') + t.trim();
        refresh();
      };
      rec.onerror = e => {
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toastOnce('צריך לאשר גישה למיקרופון 🎤', { kind: 'warn' });
        else if (e.error === 'no-speech') toastOnce('לא שמעתי כלום… ננסה שוב?');
        else if (e.error !== 'aborted') toastOnce('לא הצלחתי לשמוע, אפשר להקליד', { kind: 'warn' });
      };
      rec.onend = () => { rec = null; mic.classList.remove('on'); input.placeholder = 'מה חסר? "10 קמח, 2 שמרים"…'; if (input.value.trim()) { input.focus({ preventScroll: true }); refresh(); } };
      rec.start();
      mic.classList.add('on');
      input.placeholder = 'מקשיב… "10 קמח ו-2 שמרים"';
      ui.haptic(10);
    } catch (e) { rec = null; mic.classList.remove('on'); toastOnce('ההקלטה לא זמינה במכשיר הזה', { kind: 'warn' }); }
  }
  el.focus = () => input.focus();
  el.stopVoice = () => { if (rec) try { rec.abort(); } catch { /* ignore */ } };
  return el;
}

function frequentProducts(ctx, n = 8) {
  const usage = usageMap(ctx);
  return allProds(ctx).sort((a, b) => (usage[b.id] || 0) - (usage[a.id] || 0) || (Number(b.par) || 0) - (Number(a.par) || 0) || byName(a, b)).slice(0, n);
}
function freqChips(ctx, n = 8) {
  const list = frequentProducts(ctx, n);
  if (!list.length) return null;
  return h('div', { class: 'mo-freq' },
    h('div', { class: 'mo-freq-t' }, 'בלחיצה אחת:'),
    h('div', { class: 'chips' }, list.map(p => h('button', { class: 'chip', type: 'button', onClick: () => addToCart(ctx, { productId: p.id }) },
      h('span', p.emoji || guessEmoji(p.name) || '📦'), p.name, h('small', { class: 'muted num' }, '+' + fmtQty(Number(p.step) || 1))))));
}

function openQuickSheet(ctx) {
  injectCSS();
  const count = h('div', { class: 'mo-sheet-sum' });
  const paintCount = () => {
    const n = cartList(ctx).length;
    mount(count, n ? h('button', { class: 'btn ghost block', type: 'button', onClick: () => { m.close(); ctx.nav('orders'); } }, `🧺 ברשימה ${n} פריטים · לרשימה ←`) : h('p', { class: 'muted' }, 'הרשימה ריקה כרגע. מה שתוסיפו יופיע אצל כולם מיד.'));
  };
  const qa = quickAdd(ctx, { autofocus: true });
  const body = h('div', { class: 'm-orders' }, qa, freqChips(ctx), count);
  const off = ctx.store.on('cart', paintCount);
  paintCount();
  const m = sheet({ title: 'מה צריך להזמין? 🧺', body, onClose: () => { off(); qa.stopVoice(); } });
}

// ---------- screen: the list ----------
function groupsOf(ctx) {
  const sups = new Map(allSups(ctx).map(s => [s.id, s]));
  const map = new Map();
  for (const c of cartList(ctx)) {
    const sid = c.supplierId && sups.has(c.supplierId) ? c.supplierId : '';
    if (!map.has(sid)) map.set(sid, { sup: sups.get(sid) || null, items: [] });
    map.get(sid).items.push(c);
  }
  const groups = [...map.values()];
  groups.forEach(g => g.items.sort((a, b) => String(a.addedAt || a._at).localeCompare(String(b.addedAt || b._at))));
  const rank = g => {
    if (!g.sup) return [9, 0];
    const d = daysUntilOrder(g.sup);
    if (d === 0) {
      const m = minsToCutoff(g.sup);
      if (m == null || m > 0) return [0, m == null ? 9999 : m];
      const nx = daysUntilOrder(g.sup, 1);
      return [2, nx == null ? 99999 : nx * 1440 + cutMin(g.sup)];
    }
    return [2, d == null ? 99999 : d * 1440 + cutMin(g.sup)];
  };
  groups.sort((a, b) => { const x = rank(a), y = rank(b); return x[0] - y[0] || x[1] - y[1] || byName(a.sup || {}, b.sup || {}); });
  return groups;
}

function swipeable(wrap, row, onRemove) {
  let x0 = null, y0 = 0, dx = 0, drag = false, pid = null, moved = false;
  const reset = () => { row.style.transform = ''; wrap.classList.remove('arm', 'dragging'); drag = false; dragging = false; x0 = null; };
  row.addEventListener('pointerdown', e => {
    if (e.button > 0 || e.target.closest('.stepper,button,a')) return;
    x0 = e.clientX; y0 = e.clientY; dx = 0; drag = false; moved = false; pid = e.pointerId;
  });
  row.addEventListener('pointermove', e => {
    if (x0 == null || e.pointerId !== pid) return;
    const ddx = e.clientX - x0, ddy = e.clientY - y0;
    if (!drag) {
      if (Math.abs(ddx) > 12 && Math.abs(ddx) > Math.abs(ddy) * 1.3) { drag = true; dragging = true; moved = true; wrap.classList.add('dragging'); try { row.setPointerCapture(pid); } catch { /* ignore */ } }
      else if (Math.abs(ddy) > 12) { x0 = null; return; }
    }
    if (drag) { dx = ddx; row.style.transform = `translateX(${dx}px)`; wrap.classList.toggle('arm', Math.abs(dx) > 90); }
  });
  const up = () => {
    if (!drag) { x0 = null; return; }
    if (Math.abs(dx) > 90) {
      row.style.transition = 'transform .18s ease, opacity .18s';
      row.style.transform = `translateX(${dx > 0 ? 120 : -120}%)`;
      row.style.opacity = '0';
      wrap.classList.add('gone');
      try { localStorage.setItem(LS_SWIPE, '1'); } catch { /* ignore */ }
      setTimeout(() => { dragging = false; onRemove(); }, 170);
      drag = false; x0 = null;
    } else { row.style.transition = 'transform .18s ease'; reset(); setTimeout(() => { row.style.transition = ''; }, 200); }
  };
  row.addEventListener('pointerup', up);
  row.addEventListener('pointercancel', () => { reset(); });
  row.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
}

function lineEl(ctx, item, sup) {
  const p = item.productId ? ctx.store.get('products', item.productId) : null;
  const step = (p && Number(p.step)) || 1;
  const edited = item._by && item.addedBy && item._by !== item.addedBy;
  const row = h('div', { class: 'ol' + (isFlash(item.id) ? ' flash' : ''), onClick: e => { if (!e.target.closest('.stepper')) editLine(ctx, item); } },
    h('span', { class: 'ol-emo' }, prodEmoji(ctx, item)),
    h('div', { class: 'ol-main' },
      h('div', { class: 'ol-name' }, item.name),
      h('div', { class: 'ol-who' }, personAvatar(ctx, item.addedBy, item.addedById, 'xs'),
        h('span', `${firstName(item.addedBy) || 'מישהו'} · ${ui.relTime(item.addedAt || item._at)}`),
        item.via === 'board' && h('span', { class: 'ol-via' }, '💬 מהלוח'),
        edited && h('span', { class: 'ol-ed' }, `· עודכן ע״י ${firstName(item._by)}`)),
      item.note ? h('div', { class: 'ol-note' }, '✎ ' + item.note) : null,
      !sup && h('button', { class: 'chip mo-assign', type: 'button', onClick: e => { e.stopPropagation(); assignSupplier(ctx, item); } }, '🔗 שייך לספק')),
    h('div', { class: 'ol-qty' },
      ui.stepper(item.qty, v => { if (v <= 0) removeLine(ctx, item); else ctx.store.update('cart', item.id, { qty: v }); }, { step, min: 0, unit: item.unit }),
      item.unit ? h('span', { class: 'ol-unit' }, unitFor(item.qty, item.unit)) : null));
  const wrap = h('div', { class: 'ol-wrap' }, h('div', { class: 'ol-bg', 'aria-hidden': 'true' }, h('span', '🗑️ הסרה'), h('span', 'הסרה 🗑️')), row);
  swipeable(wrap, row, () => removeLine(ctx, item));
  return wrap;
}

function groupEl(ctx, g) {
  const { sup, items } = g;
  const today = sup && openToday(sup);
  const head = h('div', { class: 'og-head' },
    emojiDot(sup ? sup.emoji || '🚚' : '❔', 'lg'),
    h('div', { class: 'grow' },
      h('h3', sup ? sup.name : 'בלי ספק'),
      h('div', { class: 'og-pills' }, ui.pill(`${items.length} ${items.length === 1 ? 'פריט' : 'פריטים'}`, ''), supPills(sup))),
    sup && ctx.isManager() && h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'עריכת ספק', onClick: () => editSupplier(ctx, sup) }, '✎'));
  const foot = sup
    ? h('div', { class: 'og-foot' },
      sup.minOrder ? h('div', { class: 'og-min' }, `💡 מינימום הזמנה: ${sup.minOrder}`) : null,
      h('button', { class: 'btn wa big og-send', type: 'button', onClick: () => openSend(ctx, sup.id) }, waIcon(), 'שליחה בווצאפ'))
    : h('div', { class: 'og-foot' }, h('p', { class: 'og-hint' }, 'שייכו כל פריט לספק, ואז אפשר לשלוח. 👆'),
      h('button', { class: 'btn ghost sm og-share', type: 'button', onClick: () => ui.shareText(['🧺 צריך להזמין · מאפיית הגבול', '', ...items.map(i => `• ${i.name} – ${qtyTxt(i.qty, i.unit)}${i.note ? ` (${i.note})` : ''}`)].join('\n'), 'צריך להזמין') }, '📤 או לשתף את הפריטים האלה כטקסט'));
  return h('div', { class: 'card og' + (today ? ' today' : '') + (!sup ? ' nosup' : '') }, head, h('div', { class: 'og-lines' }, items.map(i => lineEl(ctx, i, sup))), foot);
}
function waIcon() {
  const s = h('span', { class: 'wa-ic', 'aria-hidden': 'true' });
  s.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z"/></svg>';
  return s;
}

function renderList(body, ctx) {
  const qa = quickAdd(ctx);
  const top = h('div', { class: 'mo-live' });
  const listEl = h('div', { class: 'mo-groups' });
  mount(body, qa, top, listEl);
  const paint = () => {
    if (dragging) { setTimeout(paint, 250); return; }
    const y = window.scrollY;
    const items = cartList(ctx);
    const groups = groupsOf(ctx);
    if (!items.length) {
      mount(top);
      const sentToday = ctx.store.list('orders').filter(o => o.sentAt && ui.isoDate(o.sentAt) === ui.todayISO()).length;
      mount(listEl, h('div', { class: 'card mo-empty' },
        h('div', { class: 'mo-empty-art', 'aria-hidden': 'true' }, '🧺'),
        h('h3', sentToday ? 'הרשימה ריקה. הכול יצא! 🎉' : 'הרשימה ריקה'),
        h('p', { class: 'muted' }, sentToday ? `נשלחו היום ${sentToday} הזמנות. מה שייגמר, מוסיפים כאן.` : 'משהו נגמר? כותבים למעלה או לוחצים 🎤. לידור, אריק וקובי רואים את אותה רשימה בזמן אמת.'),
        h('div', { class: 'row wrap mo-empty-acts' },
          h('button', { class: 'btn gold', type: 'button', onClick: () => openCount(ctx) }, '📋 ספירת מלאי'),
          h('button', { class: 'btn ghost', type: 'button', onClick: () => ctx.nav('orders/catalog') }, '📒 לקטלוג')),
        freqChips(ctx, 6)));
    } else {
      const people = [];
      for (const c of items) if (c.addedBy && !people.some(p => p.name === c.addedBy)) people.push({ name: c.addedBy, id: c.addedById });
      const latest = items.reduce((a, b) => (String(a._at) > String(b._at) ? a : b));
      const nSup = groups.filter(g => g.sup).length;
      mount(top, h('div', { class: 'mo-sum' },
        h('div', { class: 'mo-stack' }, people.slice(0, 4).map(p => personAvatar(ctx, p.name, p.id, 'sm'))),
        h('div', { class: 'grow' },
          h('b', `${items.length} פריטים${nSup ? ` · ${nSup} ${nSup === 1 ? 'ספק' : 'ספקים'}` : ''}`),
          h('div', { class: 'mo-sum-sub' }, h('span', { class: 'mo-dot' }), `רשימה משותפת · עודכן ${ui.relTime(latest._at)}${latest._by ? ' ע״י ' + firstName(latest._by) : ''}`)),
        h('button', { class: 'icon-btn', type: 'button', title: 'שיתוף כל הרשימה', 'aria-label': 'שיתוף כל הרשימה', onClick: () => shareAll(ctx) }, '📤')));
      let hint = false;
      try { hint = !localStorage.getItem(LS_SWIPE); } catch { /* ignore */ }
      mount(listEl, groups.map(g => groupEl(ctx, g)),
        hint && h('p', { class: 'mo-tip' }, '💡 טיפ: מחליקים שורה הצידה כדי להוריד אותה. לחיצה על שורה = הערה, יחידה או ספק.'));
    }
    window.scrollTo(0, y);
  };
  const off = ctx.store.on(['cart', 'suppliers', 'products', 'employees', 'orders'], paint);
  paint();
  const t = setInterval(paint, 60000);
  return () => { off(); clearInterval(t); qa.stopVoice(); };
}

function shareAll(ctx) {
  const groups = groupsOf(ctx);
  const txt = ['🧺 רשימת הזמנות · מאפיית הגבול', ...groups.map(g => [``, `*${g.sup ? g.sup.name : 'בלי ספק'}*`, ...g.items.map(i => `• ${i.name} – ${qtyTxt(i.qty, i.unit)}${i.note ? ` (${i.note})` : ''}`)].join('\n'))].join('\n');
  ui.shareText(txt, 'רשימת הזמנות');
}

async function editLine(ctx, item) {
  const sups = allSups(ctx);
  const units = UNITS.includes(item.unit) || !item.unit ? UNITS : [item.unit, ...UNITS];
  const fields = [
    !item.productId && { key: 'name', label: 'מה', value: item.name, required: true },
    { key: 'qty', label: 'כמות', type: 'number', value: item.qty, half: true },
    { key: 'unit', label: 'יחידה', type: 'select', value: item.unit || '', half: true, options: [{ value: '', label: '—' }, ...units.map(u => ({ value: u, label: u }))] },
    { key: 'note', label: 'הערה לספק', value: item.note || '', placeholder: 'למשל: רק מגוררת דק / תאריך ארוך' },
    { key: 'supplierId', label: 'ספק', type: 'select', value: item.supplierId || '', options: [{ value: '', label: 'בלי ספק' }, ...sups.map(s => ({ value: s.id, label: `${s.emoji || ''} ${s.name}`.trim() }))] },
  ].filter(Boolean);
  const meta = h('p', { class: 'muted mo-meta' }, `נוסף ע״י ${item.addedBy || '—'} · ${ui.relTime(item.addedAt || item._at)}`);
  const del = h('button', { class: 'btn danger ghost block', type: 'button', onClick: e => { removeLine(ctx, item); e.currentTarget.closest('.modal').querySelector('.modal-head .icon-btn').click(); } }, '🗑️ להוריד מהרשימה');
  const v = await formDialog(`${prodEmoji(ctx, item)} ${item.name}`, fields, { extra: h('div', { class: 'm-orders mo-extra' }, meta, del) });
  if (!v) return;
  const cur = ctx.store.get('cart', item.id);
  if (!cur) { toastOnce(`"${item.name}" כבר ירד מהרשימה (אולי נשלח בינתיים)`, { kind: 'warn' }); return; }
  const qty = Number(v.qty);
  if (!(qty > 0)) { removeLine(ctx, cur); return; }
  ctx.store.put('cart', clean({ ...cur, qty: r2(qty), unit: v.unit, note: v.note, supplierId: v.supplierId || null, name: v.name || cur.name }));
  toastOnce('עודכן ✓', { kind: 'ok' });
}

function assignSupplier(ctx, item) {
  const sups = allSups(ctx);
  const isFree = !item.productId;
  const remember = h('input', { type: 'checkbox', checked: true, class: 'mo-cb' });
  let m;
  const pick = sid => {
    const cur = ctx.store.get('cart', item.id);
    if (!cur) { m.close(); return; }
    if (isFree && ctx.isManager() && remember.checked) {
      const sup = supOf(ctx, sid);
      const prod = ctx.store.put('products', { name: cur.name, unit: cur.unit || 'יח׳', supplierId: sid, par: null, step: 1, category: '', emoji: guessEmoji(cur.name) || '📦' });
      ctx.store.remove('cart', cur.id);
      const ex = ctx.store.get('cart', prod.id);
      ctx.store.put('cart', clean({ ...cur, id: prod.id, productId: prod.id, supplierId: sid, qty: r2(Number(cur.qty) + (ex ? Number(ex.qty) : 0)) }));
      toastOnce(`שויך ל${sup ? sup.name : 'ספק'} ונשמר בקטלוג ✓`, { kind: 'ok' });
    } else {
      ctx.store.update('cart', cur.id, { supplierId: sid });
      const p = cur.productId && ctx.store.get('products', cur.productId);
      if (p && !p.supplierId) ctx.store.update('products', p.id, { supplierId: sid });
      const sup = supOf(ctx, sid);
      toastOnce(`שויך ל${sup ? sup.name : 'ספק'} ✓`, { kind: 'ok' });
    }
    m.close();
  };
  const body = h('div', { class: 'm-orders' },
    sups.length ? h('div', { class: 'mo-pick' }, sups.map(s => h('button', { class: 'mo-pick-btn', type: 'button', onClick: () => pick(s.id) },
      emojiDot(s.emoji), h('span', { class: 'grow' }, s.name), openToday(s) && ui.pill('היום', 'gold'))))
      : ui.empty('🚚', 'עוד אין ספקים.', ctx.isManager() ? h('button', { class: 'btn primary', type: 'button', onClick: () => { m.close(); editSupplier(ctx, null); } }, '+ ספק ראשון') : h('p', { class: 'muted' }, 'מנהל יכול להוסיף ספקים במסך "ספקים".')),
    isFree && ctx.isManager() && sups.length ? h('label', { class: 'mo-remember' }, remember, h('span', `לשמור את "${item.name}" בקטלוג של הספק לפעם הבאה`)) : null);
  m = sheet({ title: `למי שייך "${item.name}"?`, body });
}

// ---------- send to supplier ----------
function openSend(ctx, supId) {
  const store = ctx.store;
  let sup = supOf(ctx, supId);
  let items = cartList(ctx).filter(c => c.supplierId === supId);
  if (!sup || !items.length) { toastOnce('אין מה לשלוח לספק הזה'); return; }
  const included = new Set(items.map(i => i.id));
  const opts = deliveryOptions();
  let di = Math.max(0, opts.findIndex(o => o.def));
  let dirty = false;
  const ta = h('textarea', { class: 'snd-text', rows: 10, dir: 'rtl', 'aria-label': 'ההודעה לספק', onInput: () => { dirty = true; grow(); } });
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 4, window.innerHeight * 0.5) + 'px'; };
  const linesNow = () => items.filter(i => included.has(i.id)).map(i => store.get('cart', i.id)).filter(c => c && Number(c.qty) > 0);
  const regen = () => { ta.value = buildMessage(ctx, sup, linesNow(), opts[di].phrase); dirty = false; requestAnimationFrame(grow); };

  const phoneBox = h('div');
  const paintPhone = () => {
    if (sup.phone) {
      mount(phoneBox, h('div', { class: 'snd-to' }, emojiDot(sup.emoji), h('div', { class: 'grow' }, h('b', sup.contact || sup.name), h('div', { class: 'muted num' }, sup.phone)),
        h('button', { class: 'btn ghost sm', type: 'button', onClick: () => { sup = { ...sup, phone: '' }; paintPhone(); } }, 'שינוי')));
      return;
    }
    const inp = h('input', { type: 'tel', inputmode: 'tel', dir: 'ltr', placeholder: '050-0000000', autocomplete: 'off', class: 'snd-phone' });
    const save = () => {
      const ph = inp.value.trim();
      if (ui.normPhone(ph).length < 11) { inp.classList.add('bad'); toastOnce('המספר נראה קצר מדי', { kind: 'warn' }); return; }
      sup = store.update('suppliers', sup.id, { phone: ph });
      toastOnce('המספר נשמר לספק ✓', { kind: 'ok' });
      paintPhone();
    };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
    mount(phoneBox, h('div', { class: 'snd-nophone' },
      h('b', `📱 אין עדיין מספר ווצאפ ל${sup.name}`),
      h('p', { class: 'muted' }, 'מוסיפים פעם אחת, ומעכשיו זה נשלח ישר אליו. אפשר גם לדלג ולבחור איש קשר בווצאפ.'),
      h('div', { class: 'row' }, inp, h('button', { class: 'btn primary', type: 'button', onClick: save }, 'שמירה'))));
  };

  const dayChips = h('div', { class: 'chips snd-days' });
  const paintDays = () => mount(dayChips, opts.map((o, i) => h('button', {
    class: 'chip' + (i === di ? ' on' : ''), type: 'button',
    onClick: () => {
      const old = opts[di].phrase; di = i; paintDays();
      if (dirty && ta.value.includes(old)) ta.value = ta.value.replace(old, opts[di].phrase); else regen();
    },
  }, o.label, h('span', { class: 'snd-date num' }, o.date))));

  const lineChips = h('div', { class: 'snd-lines' });
  const linesLbl = h('div', { class: 'snd-lbl' });
  const linesWrap = h('div', null, linesLbl, lineChips);
  const paintLines = () => { linesWrap.hidden = items.length <= 1; linesLbl.textContent = `📦 מה נכנס להזמנה (${included.size}/${items.length})`; mount(lineChips, items.map(i => h('button', {
    class: 'snd-line' + (included.has(i.id) ? ' on' : ''), type: 'button',
    onClick: () => {
      if (included.has(i.id)) { if (included.size === 1) { toastOnce('צריך לפחות פריט אחד'); return; } included.delete(i.id); } else included.add(i.id);
      paintLines();
      if (dirty) toastOnce('בנינו את ההודעה מחדש');
      regen();
    },
  }, h('span', { class: 'check' + (included.has(i.id) ? ' on' : '') }, included.has(i.id) ? '✓' : ''), h('span', { class: 'grow' }, i.name), h('b', qtyEl(i.qty, i.unit))))); };

  const body = h('div', { class: 'm-orders snd' });
  const foot = h('div', { class: 'modal-actions m-orders snd-foot' });
  // Live: if someone else adds, changes or sends these lines while this sheet is open, follow along.
  const sync = () => {
    if (state === 'gone') return;
    const now = cartList(ctx).filter(c => c.supplierId === supId);
    const before = new Set(items.map(i => i.id));
    const added = now.filter(c => !before.has(c.id));
    const changed = added.length || items.some(i => { const c = now.find(x => x.id === i.id); return !c || c.qty !== i.qty || c.unit !== i.unit || c.note !== i.note || c.name !== i.name; });
    if (!changed) return;
    added.forEach(c => included.add(c.id));
    for (const id of [...included]) if (!now.some(c => c.id === id)) included.delete(id);
    items = now;
    if (!now.length) { gone(); return; }
    if (!included.size) now.forEach(c => included.add(c.id));
    if (added.length) toastOnce(`${firstName(added[0].addedBy) || 'מישהו'} הוסיף/ה ${added.map(c => c.name).join(', ')} להזמנה`, { kind: 'ok' });
    // patch in place (no re-mount), so a half-typed message keeps its focus
    if (state === 'compose') { paintLines(); if (!dirty) regen(); else toastOnce('הרשימה השתנתה בזמן שערכת', { ms: 6000, action: 'לעדכן הודעה', onAction: regen }); }
  };
  const gone = () => {
    state = 'gone';
    try { sessionStorage.removeItem(SS_PENDING); } catch { /* ignore */ }
    const o = ctx.store.list('orders').filter(x => x.supplierId === supId && Date.now() - new Date(x.sentAt).getTime() < 30 * 60000).sort((a, b) => String(b.sentAt).localeCompare(String(a.sentAt)))[0];
    mount(body, h('div', { class: 'snd-ask' },
      h('div', { class: 'snd-ask-art', 'aria-hidden': 'true' }, '🙌'),
      h('h3', o ? `${firstName(o.sentBy) || 'מישהו'} כבר שלח/ה את ההזמנה` : 'הפריטים ירדו מהרשימה'),
      h('p', { class: 'muted' }, o ? `ההזמנה ל${sup.name} יצאה ${ui.relTime(o.sentAt)}. אין צורך לשלוח שוב.` : 'מישהו הוריד אותם בינתיים. אין מה לשלוח.')));
    mount(foot,
      o && h('button', { class: 'btn ghost', type: 'button', onClick: () => { m.close(); ctx.nav('orders/history'); } }, '🧾 להיסטוריה'),
      h('button', { class: 'btn primary', type: 'button', onClick: () => m.close() }, 'סגירה'));
  };
  const offSync = store.on('cart', sync);
  const m = sheet({ title: `${sup.emoji || '🚚'} הזמנה מ${sup.name}`, body, onClose: () => offSync() });
  m.el.appendChild(foot);
  let state = 'compose';

  const compose = () => {
    state = 'compose';
    mount(body,
      phoneBox,
      h('div', { class: 'snd-lbl' }, '🚚 לאיזה יום?'), dayChips,
      linesWrap,
      h('div', { class: 'snd-lbl' }, '💬 ההודעה (אפשר לערוך)'), ta,
      sup.minOrder ? h('p', { class: 'og-min' }, `💡 מינימום הזמנה: ${sup.minOrder}`) : null);
    mount(foot,
      h('button', { class: 'btn ghost', type: 'button', onClick: copy }, '📋 העתקה'),
      h('button', { class: 'btn wa snd-go', type: 'button', onClick: openWa }, waIcon(), 'פתיחת ווצאפ'));
    paintPhone(); paintDays(); paintLines();
    if (!ta.value) regen(); else requestAnimationFrame(grow);
  };
  const pending = () => ({ supplierId: sup.id, ids: [...included], text: ta.value, delivery: opts[di].iso, at: Date.now() });
  async function copy() {
    if (!linesNow().length) { gone(); return; }
    try { await navigator.clipboard.writeText(ta.value); toastOnce('ההודעה הועתקה ✓ אפשר להדביק בכל מקום', { kind: 'ok' }); }
    catch { ta.select(); document.execCommand && document.execCommand('copy'); toastOnce('סמנו והעתיקו את הטקסט'); }
    askSent(pending(), 'copy');
  }
  function openWa() {
    if (!linesNow().length) { sync(); if (state !== 'gone') gone(); return; }
    const p = pending();
    try { sessionStorage.setItem(SS_PENDING, JSON.stringify(p)); } catch { /* ignore */ }
    ui.openWhatsApp(sup.phone || '', ta.value);
    setTimeout(() => askSent(p, 'wa'), 400);
  }
  function askSent(p, how) {
    state = 'confirm';
    const n = p.ids.length;
    mount(body, h('div', { class: 'snd-ask' },
      h('div', { class: 'snd-ask-art', 'aria-hidden': 'true' }, how === 'wa' ? '📨' : '📋'),
      h('h3', `ההזמנה ל${sup.name} נשלחה?`),
      h('p', { class: 'muted' }, `אם כן, ${n} ${n === 1 ? 'הפריט עובר' : 'הפריטים עוברים'} להיסטוריה ויורדים מהרשימה, כדי שאף אחד לא יזמין שוב בטעות.`),
      how === 'wa' && h('button', { class: 'btn ghost sm', type: 'button', onClick: () => ui.openWhatsApp(sup.phone || '', p.text) }, 'לפתוח שוב את ווצאפ')));
    mount(foot,
      h('button', { class: 'btn ghost', type: 'button', onClick: () => { try { sessionStorage.removeItem(SS_PENDING); } catch { /* ignore */ } compose(); } }, 'עוד לא'),
      h('button', { class: 'btn primary snd-yes', type: 'button', onClick: () => { markSent(ctx, p); m.close(); } }, 'כן, נשלח ✓'));
  }
  compose();
}

function markSent(ctx, p) {
  try { sessionStorage.removeItem(SS_PENDING); } catch { /* ignore */ }
  const store = ctx.store;
  const sup = supOf(ctx, p.supplierId) || { id: p.supplierId, name: 'ספק' };
  const items = (p.ids || []).map(id => store.get('cart', id)).filter(c => c && Number(c.qty) > 0);
  if (!items.length) { toastOnce('הפריטים כבר לא ברשימה (אולי מישהו כבר שלח)'); return; }
  const me = meOf(ctx);
  const order = store.put('orders', {
    supplierId: sup.id, supplierName: sup.name, supplierEmoji: sup.emoji || '',
    lines: items.map(i => ({ productId: i.productId || null, name: i.name, qty: i.qty, unit: i.unit || '', note: i.note || '' })),
    sentBy: me.name || '', sentById: me.id || null, sentAt: nowISO(), status: 'sent', deliveryDate: p.delivery || null, text: p.text || '',
  });
  items.forEach(i => store.remove('cart', i.id));
  confetti();
  ui.haptic(30);
  toastOnce(`ההזמנה מ${sup.name} יצאה 🎉`, {
    kind: 'ok', ms: 4500, action: 'ביטול',
    onAction: () => { store.remove('orders', order.id); items.forEach(i => store.put('cart', clean(i))); },
  });
}
function resumePending(ctx) {
  let p = null;
  try { p = JSON.parse(sessionStorage.getItem(SS_PENDING) || 'null'); } catch { /* ignore */ }
  if (!p || Date.now() - p.at > 3 * 3600000 || document.querySelector('.modal-back')) return;
  const sup = supOf(ctx, p.supplierId);
  if (!sup || !p.ids.some(id => ctx.store.get('cart', id))) { try { sessionStorage.removeItem(SS_PENDING); } catch { /* ignore */ } return; }
  confirmDialog(`פתחנו ווצאפ להזמנה מ${sup.name}. היא נשלחה? אם כן, הפריטים עוברים להיסטוריה.`, { ok: 'כן, נשלח ✓', title: 'רגע, נשלח?' }).then(yes => {
    if (yes) markSent(ctx, p); else try { sessionStorage.removeItem(SS_PENDING); } catch { /* ignore */ }
  });
}
function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const E = ['🥐', '🥖', '🧀', '🌾', '✨', '🥨', '🎉'];
  const box = h('div', { class: 'm-orders mo-confetti', 'aria-hidden': 'true' });
  for (let i = 0; i < 22; i++) {
    const sp = h('span', { style: { left: Math.random() * 100 + '%', animationDelay: Math.random() * 0.35 + 's', animationDuration: 1.1 + Math.random() * 0.8 + 's', fontSize: 18 + Math.random() * 16 + 'px' } }, E[i % E.length]);
    sp.style.setProperty('--r', (Math.random() * 720 - 360).toFixed(0) + 'deg'); // custom properties need setProperty
    box.appendChild(sp);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 2400);
}

// ---------- screen: catalog ----------
function renderCatalog(body, ctx) {
  const search = h('input', { type: 'search', placeholder: 'חיפוש מוצר…', value: view.catSearch, autocomplete: 'off', 'aria-label': 'חיפוש מוצר', onInput: e => { view.catSearch = e.target.value; paint(); } });
  const countBtn = h('button', { class: 'mo-count-cta', type: 'button', onClick: () => openCount(ctx) },
    h('span', { class: 'mo-count-ic', 'aria-hidden': 'true' }, '📋'),
    h('span', { class: 'grow' }, h('b', 'ספירת מלאי'), h('small', 'עוברים על המדף, ואנחנו מחשבים כמה להזמין')),
    h('span', { class: 'mo-chev', 'aria-hidden': 'true' }, '‹'));
  const chips = h('div', { class: 'chips mo-hscroll' });
  const list = h('div');
  const fab = ctx.isManager() ? h('button', { class: 'fab', type: 'button', 'aria-label': 'מוצר חדש', onClick: () => editProduct(ctx, null, { supplierId: view.catSup !== 'all' && view.catSup !== 'none' ? view.catSup : '', name: view.catSearch }) }, '+') : null;
  mount(body, countBtn, h('div', { class: 'search' }, search), chips, list, fab);

  const paint = () => {
    const y = window.scrollY;
    const sups = allSups(ctx);
    const prods = allProds(ctx);
    if (view.catSup !== 'all' && view.catSup !== 'none' && !sups.some(s => s.id === view.catSup)) view.catSup = 'all';
    const hasNone = prods.some(p => !p.supplierId || !sups.some(s => s.id === p.supplierId));
    mount(chips, sups.length > 0 && h('button', { class: 'chip' + (view.catSup === 'all' ? ' on' : ''), type: 'button', onClick: () => { view.catSup = 'all'; paint(); } }, 'הכול'),
      sups.map(s => h('button', { class: 'chip' + (view.catSup === s.id ? ' on' : ''), type: 'button', onClick: () => { view.catSup = s.id; paint(); } }, s.emoji || '🚚', ' ', s.name)),
      hasNone && h('button', { class: 'chip' + (view.catSup === 'none' ? ' on' : ''), type: 'button', onClick: () => { view.catSup = 'none'; paint(); } }, '❔ בלי ספק'));
    if (!prods.length) {
      mount(list, ui.empty('📒', 'הקטלוג עוד ריק. כל מוצר שמוסיפים כאן הופך ללחיצה אחת ברשימה.',
        ctx.isManager() ? h('button', { class: 'btn primary', type: 'button', onClick: () => editProduct(ctx, null) }, '+ מוצר ראשון') : h('p', { class: 'muted' }, 'מנהל יכול להוסיף מוצרים.')));
      window.scrollTo(0, y);
      return;
    }
    const q = view.catSearch.trim();
    let shown = prods;
    if (q) { /* a search looks everywhere */ } else if (view.catSup === 'none') shown = shown.filter(p => !p.supplierId || !sups.some(s => s.id === p.supplierId));
    else if (view.catSup !== 'all') shown = shown.filter(p => p.supplierId === view.catSup);
    if (q) { const qn = norm(q); shown = shown.map(p => ({ p, s: scoreProduct(qn, p, {}) || (norm(p.category).includes(qn) ? 40 : 0) })).filter(x => x.s > 0).map(x => x.p); }
    if (!shown.length) {
      mount(list, ui.empty('🔍', q ? `לא מצאנו "${q}"` : 'אין מוצרים כאן עדיין.', h('div', { class: 'row wrap', style: { justifyContent: 'center' } },
        q && h('button', { class: 'btn primary', type: 'button', onClick: () => { const pr = parseOne(q); addToCart(ctx, { name: pr.name || q, qty: pr.qty, unit: pr.unit, supplierId: view.catSup !== 'all' && view.catSup !== 'none' ? view.catSup : null }); view.catSearch = ''; search.value = ''; paint(); } }, `🧺 להוסיף "${q}" לרשימה`),
        ctx.isManager() && h('button', { class: 'btn ghost', type: 'button', onClick: () => editProduct(ctx, null, { name: q, supplierId: view.catSup !== 'all' && view.catSup !== 'none' ? view.catSup : '' }) }, '+ מוצר חדש בקטלוג'))));
      window.scrollTo(0, y);
      return;
    }
    // group: by supplier when showing all, by category inside a supplier
    const groups = new Map();
    const byAll = view.catSup === 'all' || !!q;
    const keyOf = p => (byAll ? (sups.some(s => s.id === p.supplierId) ? p.supplierId : '') : (p.category || 'כללי'));
    shown.sort((a, b) => String(a.category || '').localeCompare(String(b.category || ''), 'he') || byName(a, b));
    for (const p of shown) { const k = keyOf(p); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); }
    let keys = [...groups.keys()];
    if (byAll) keys.sort((a, b) => (a === '') - (b === '') || byName(supOf(ctx, a) || {}, supOf(ctx, b) || {}));
    else keys.sort((a, b) => a.localeCompare(b, 'he'));
    mount(list, keys.map(k => {
      const s = byAll ? supOf(ctx, k) : null;
      const title = byAll ? (s ? `${s.emoji || '🚚'} ${s.name}` : '❔ בלי ספק') : k;
      return h('div', { class: 'card mo-cat' }, h('div', { class: 'mo-cat-h' }, h('span', title), h('small', { class: 'muted' }, `${groups.get(k).length}`)),
        groups.get(k).map(p => productRow(ctx, p)));
    }), h('p', { class: 'mo-tip' }, '💡 לחיצה על מוצר מוסיפה אותו לרשימה. לחיצה נוספת = עוד אחד.'));
    window.scrollTo(0, y);
  };
  const off = ctx.store.on(['products', 'suppliers', 'cart'], paint);
  paint();
  return () => off();
}
function productRow(ctx, p) {
  const c = ctx.store.get('cart', p.id);
  const inCart = c && Number(c.qty) > 0 ? c : null;
  const step = Number(p.step) || 1;
  const sub = [p.par ? `יעד מלאי ${qtyTxt(p.par, p.unit)}` : null, step !== 1 ? `קפיצות של ${fmtQty(step)}` : null, !p.par ? p.unit : null].filter(Boolean).join(' · ');
  return h('div', { class: 'mo-prow' + (inCart ? ' in' : '') + (isFlash(p.id) ? ' bump' : ''), role: 'button', tabindex: '0',
    onClick: e => { if (e.target.closest('.mo-edit')) return; addToCart(ctx, { productId: p.id }); },
    onKeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); addToCart(ctx, { productId: p.id }); } } },
  h('span', { class: 'li-emoji' }, p.emoji || guessEmoji(p.name) || '📦'),
  h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, p.name), h('div', { class: 'li-sub' }, sub)),
  inCart ? h('span', { class: 'mo-incart' }, h('small', 'ברשימה'), h('b', { class: 'num' }, fmtQty(inCart.qty))) : null,
  h('span', { class: 'mo-plus num', 'aria-hidden': 'true' }, '+' + fmtQty(step)),
  ctx.isManager() && h('button', { class: 'icon-btn mo-edit', type: 'button', 'aria-label': 'עריכת מוצר', onClick: () => editProduct(ctx, p) }, '✎'));
}

async function editProduct(ctx, p, preset = {}) {
  const sups = allSups(ctx);
  const cats = [...new Set(allProds(ctx).map(x => x.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'he'));
  const cur = p || { unit: 'יח׳', step: 1, ...preset };
  const del = p ? h('button', { class: 'btn danger ghost block', type: 'button', onClick: async e => {
    const modalEl = e.currentTarget.closest('.modal');
    if (!(await confirmDialog(`למחוק את "${p.name}" מהקטלוג? (אם הוא ברשימה, הוא נשאר שם)`, { danger: true, ok: 'מחיקה' }))) return;
    const keep = clean(ctx.store.get('products', p.id) || p);
    ctx.store.remove('products', p.id);
    const c = ctx.store.get('cart', p.id);
    if (c) ctx.store.put('cart', clean({ ...c, productId: null }));
    toastOnce(`"${p.name}" נמחק מהקטלוג`, { ms: 5000, action: 'ביטול', onAction: () => {
      ctx.store.put('products', keep);
      const c2 = ctx.store.get('cart', p.id);
      if (c2) ctx.store.update('cart', p.id, { productId: p.id });
      toastOnce('חזר לקטלוג ✓', { kind: 'ok' });
    } });
    modalEl && modalEl.querySelector('.modal-head .icon-btn').click();
  } }, '🗑️ מחיקת המוצר') : null;
  const v = await formDialog(p ? 'עריכת מוצר' : 'מוצר חדש', [
    { key: 'name', label: 'שם המוצר', value: cur.name || '', required: true, autofocus: !p, placeholder: 'למשל: גבינה בולגרית' },
    { key: 'emoji', label: 'אימוג׳י', value: cur.emoji || '', half: true, placeholder: 'אוטומטי' },
    { key: 'unit', label: 'יחידה', type: 'select', value: cur.unit || 'יח׳', half: true, options: (UNITS.includes(cur.unit) || !cur.unit ? UNITS : [cur.unit, ...UNITS]).map(u => ({ value: u, label: u })) },
    { key: 'supplierId', label: 'ספק', type: 'select', value: cur.supplierId || '', options: [{ value: '', label: 'בלי ספק' }, ...sups.map(s => ({ value: s.id, label: `${s.emoji || ''} ${s.name}`.trim() }))] },
    { key: 'par', label: 'יעד מלאי (כמה רוצים שיהיה)', type: 'number', value: cur.par ?? '', half: true, hint: 'לספירת מלאי' },
    { key: 'step', label: 'כל לחיצה מוסיפה', type: 'number', value: cur.step ?? 1, half: true },
    { key: 'category', label: 'קטגוריה', type: 'select', value: cur.category || '', half: true, options: [{ value: '', label: '—' }, ...cats.map(c => ({ value: c, label: c }))] },
    { key: 'newCat', label: 'או קטגוריה חדשה', value: '', half: true, placeholder: 'למשל: יבשים' },
  ], { ok: p ? 'שמירה' : 'הוספה', extra: del && h('div', { class: 'm-orders mo-extra' }, del) });
  if (!v) return;
  const data = {
    name: v.name, emoji: v.emoji || guessEmoji(v.name) || '📦', unit: v.unit, supplierId: v.supplierId || null,
    par: v.par != null && v.par > 0 ? v.par : null, step: v.step > 0 ? v.step : 1, category: v.newCat || v.category || '',
  };
  const saved = ctx.store.put('products', { ...(p ? clean(p) : {}), ...data, id: p ? p.id : undefined });
  const c = ctx.store.get('cart', saved.id);
  if (c) ctx.store.update('cart', c.id, { name: saved.name, supplierId: saved.supplierId });
  toastOnce(p ? 'נשמר ✓' : `"${saved.name}" נוסף לקטלוג ✓`, { kind: 'ok' });
}

// ---------- stock count walkthrough ----------
function openCount(ctx) {
  injectCSS();
  const box = h('div', { class: 'm-orders cnt' });
  let stage = 'pick', list = [], idx = 0, vals = {}, skipped = 0, sup = null, cur = '';
  let onKey = null;
  const m = sheet({ title: '📋 ספירת מלאי', body: box, onClose: () => onKey && document.removeEventListener('keydown', onKey) });
  const cartQty = id => { const c = ctx.store.get('cart', id); return c ? Number(c.qty) || 0 : 0; };
  const stepOf = p => Number(p.step) || 1;
  const ceilStep = (n, st) => r2(Math.ceil(n / st - 1e-9) * st);
  const needOf = (p, onHand) => ceilStep(Math.max(0, Number(p.par) - onHand), stepOf(p));
  const render = () => mount(box, stage === 'pick' ? pickView() : stage === 'walk' ? walkView() : sumView());

  function start(s) {
    sup = s;
    const all = allProds(ctx).filter(p => (s === 'all' ? true : p.supplierId === s.id));
    list = all.filter(p => Number(p.par) > 0).sort((a, b) => String(a.category || '').localeCompare(String(b.category || ''), 'he') || byName(a, b));
    skipped = all.length - list.length;
    if (!list.length) { toastOnce(all.length ? 'לאף מוצר כאן אין יעד מלאי. מגדירים אותו בעריכת המוצר בקטלוג.' : 'אין מוצרים לספק הזה', { kind: 'warn', ms: 4500 }); return; }
    idx = 0; vals = {}; cur = ''; stage = 'walk'; render();
  }
  function pickView() {
    const sups = allSups(ctx);
    const prods = allProds(ctx);
    const n = s => prods.filter(p => p.supplierId === s.id && Number(p.par) > 0).length;
    return [
      h('p', { class: 'cnt-intro' }, 'בוחרים ספק, עוברים על המדף מוצר-מוצר, ואנחנו מחשבים כמה צריך להזמין. 💪'),
      h('div', { class: 'mo-pick' },
        sups.filter(s => n(s)).sort((a, b) => openToday(b) - openToday(a)).map(s => h('button', { class: 'mo-pick-btn', type: 'button', onClick: () => start(s) },
          emojiDot(s.emoji), h('span', { class: 'grow' }, s.name, h('small', `${n(s)} מוצרים לספירה`)), openToday(s) && ui.pill('מזמינים היום', 'gold'), h('span', { class: 'mo-chev' }, '‹'))),
        prods.some(p => Number(p.par) > 0) && h('button', { class: 'mo-pick-btn', type: 'button', onClick: () => start('all') }, emojiDot('🏪'), h('span', { class: 'grow' }, 'כל המאפייה', h('small', `${prods.filter(p => Number(p.par) > 0).length} מוצרים`)), h('span', { class: 'mo-chev' }, '‹'))),
      !prods.some(p => Number(p.par) > 0) && ui.empty('🎯', 'כדי לספור צריך "יעד מלאי" למוצרים. מגדירים אותו בעריכת מוצר בקטלוג.'),
    ];
  }
  function walkView() {
    const p = list[idx];
    if (cur === '' && vals[p.id] != null) cur = String(vals[p.id]);
    const disp = h('div', { class: 'cnt-val num' + (cur === '' ? ' empty' : '') }, cur === '' ? '?' : cur);
    const needEl = h('div', { class: 'cnt-need' });
    const upd = () => {
      disp.textContent = cur === '' ? '?' : cur;
      disp.classList.toggle('empty', cur === '');
      if (cur === '') { mount(needEl, h('span', { class: 'muted' }, `היעד: ${qtyTxt(p.par, p.unit)}`)); return; }
      const need = needOf(p, parseFloat(cur) || 0);
      const inC = cartQty(p.id);
      mount(needEl, need > 0
        ? h('span', { class: 'cnt-need-bad' }, `חסר ${qtyTxt(need, p.unit)}`, inC ? h('small', ` · ברשימה כבר ${fmtQty(inC)}`) : null)
        : h('span', { class: 'cnt-need-ok' }, '✓ יש מספיק'));
    };
    const press = k => {
      ui.haptic(6);
      if (k === '⌫') cur = cur.slice(0, -1);
      else if (k === '.') { if (!cur.includes('.')) cur = (cur || '0') + '.'; }
      else if (cur.length < 6) cur = cur === '0' ? k : cur + k;
      upd();
    };
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'];
    onKey && document.removeEventListener('keydown', onKey);
    onKey = e => {
      if (stage !== 'walk' || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^[0-9.]$/.test(e.key)) press(e.key);
      else if (e.key === ',') press('.');
      else if (e.key === 'Backspace') press('⌫');
      else if (e.key === 'Enter') { e.preventDefault(); next(); } // a focused button must not also get a click
    };
    document.addEventListener('keydown', onKey);
    upd();
    const pct = (idx / list.length) * 100;
    return [
      h('div', { class: 'cnt-prog' }, h('div', { class: 'cnt-bar' }, h('i', { style: { width: pct + '%' } })), h('span', { class: 'num' }, `${idx + 1}/${list.length}`)),
      idx === 0 && skipped ? h('p', { class: 'cnt-skip' }, `דילגנו על ${skipped === 1 ? 'מוצר אחד' : skipped + ' מוצרים'} בלי יעד מלאי (מגדירים יעד בעריכת מוצר בקטלוג).`) : null,
      h('div', { class: 'cnt-card' },
        h('div', { class: 'cnt-emo' }, p.emoji || guessEmoji(p.name) || '📦'),
        h('div', { class: 'cnt-name' }, p.name),
        h('div', { class: 'cnt-q' }, `כמה ${unitsWord(p.unit)} יש עכשיו?`),
        h('div', { class: 'cnt-disp' }, disp, h('span', { class: 'cnt-unit' }, p.unit || '')),
        needEl),
      h('div', { class: 'cnt-pad', dir: 'ltr' }, keys.map(k => h('button', { class: 'cnt-key' + (k === '⌫' ? ' fn' : ''), type: 'button', onClick: () => press(k) }, k))),
      h('div', { class: 'cnt-quick' },
        h('button', { class: 'chip', type: 'button', onClick: () => { cur = '0'; upd(); next(); } }, '🚫 נגמר לגמרי'),
        h('button', { class: 'chip', type: 'button', onClick: () => { cur = String(p.par); upd(); next(); } }, '👌 מלא')),
      h('div', { class: 'cnt-nav' },
        h('button', { class: 'btn ghost', type: 'button', disabled: idx === 0, onClick: () => { save(); idx--; cur = ''; render(); } }, '→ הקודם'),
        h('button', { class: 'btn ghost', type: 'button', onClick: () => { delete vals[p.id]; cur = ''; go(); } }, 'דילוג'),
        h('button', { class: 'btn primary', type: 'button', onClick: next }, idx === list.length - 1 ? 'לסיכום ✓' : 'הבא ←')),
    ];
  }
  function save() { const p = list[idx]; if (cur !== '') vals[p.id] = parseFloat(cur) || 0; }
  function go() { if (idx < list.length - 1) { idx++; cur = ''; render(); } else { stage = 'sum'; render(); } }
  function next() { save(); go(); }
  function sumView() {
    const counted = list.filter(p => vals[p.id] != null);
    const add = {}, rows = [], ok = [], covered = [];
    for (const p of counted) {
      const need = needOf(p, vals[p.id]);
      if (need <= 0) { ok.push(p); continue; }
      const a = ceilStep(Math.max(0, need - cartQty(p.id)), stepOf(p));
      if (a <= 0) { covered.push(p); continue; }
      add[p.id] = a; rows.push(p);
    }
    const notCounted = list.filter(p => vals[p.id] == null);
    if (!rows.length) {
      return [h('div', { class: 'snd-ask' }, h('div', { class: 'snd-ask-art' }, '🎉'), h('h3', counted.length ? 'הכול במלאי!' : 'לא ספרנו כלום'),
        h('p', { class: 'muted' }, counted.length ? `ספרנו ${counted.length} מוצרים ואין מה להזמין${covered.length ? ` (${covered.length} כבר ברשימה)` : ''}.` : 'אפשר לחזור ולספור.'),
        h('div', { class: 'row wrap', style: { justifyContent: 'center' } },
          h('button', { class: 'btn ghost', type: 'button', onClick: () => { stage = 'walk'; idx = 0; cur = ''; render(); } }, 'חזרה לספירה'),
          h('button', { class: 'btn primary', type: 'button', onClick: () => m.close() }, 'סגירה')))];
    }
    const total = () => rows.filter(p => add[p.id] > 0).length;
    const btn = h('button', { class: 'btn primary big', type: 'button', onClick: () => {
      const items = rows.filter(p => add[p.id] > 0).map(p => ({ productId: p.id, qty: add[p.id] }));
      if (!items.length) { m.close(); return; }
      addMany(ctx, items, `נוספו ${items.length} פריטים לרשימה מהספירה ✓`);
      m.close();
      if (!/^#\/orders\/?$/.test(location.hash)) ctx.nav('orders');
    } }, `🧺 להוסיף לרשימה (${total()})`);
    return [
      h('div', { class: 'cnt-sum-h' }, h('b', 'להוסיף לרשימה:'), h('span', { class: 'muted' }, sup === 'all' ? 'כל המאפייה' : `${sup.emoji || ''} ${sup.name}`)),
      h('div', { class: 'card cnt-sum' }, rows.map(p => h('div', { class: 'row line' },
        h('span', { class: 'li-emoji' }, p.emoji || '📦'),
        h('div', { class: 'grow' }, h('b', p.name), h('div', { class: 'muted' }, `יש ${qtyTxt(vals[p.id], p.unit)} מתוך ${fmtQty(p.par)}${cartQty(p.id) ? ` · ברשימה ${fmtQty(cartQty(p.id))}` : ''}`)),
        ui.stepper(add[p.id], v => { add[p.id] = v; btn.textContent = `🧺 להוסיף לרשימה (${total()})`; }, { step: stepOf(p), min: 0, unit: p.unit })))),
      ok.length ? h('p', { class: 'cnt-ok' }, `במלאי טוב ✓ ${ok.map(p => p.name).join(', ')}`) : null,
      covered.length ? h('p', { class: 'cnt-ok' }, `כבר ברשימה בכמות מספיקה: ${covered.map(p => p.name).join(', ')}`) : null,
      notCounted.length ? h('p', { class: 'muted cnt-nc' }, `לא נספרו: ${notCounted.map(p => p.name).join(', ')}`) : null,
      btn,
    ];
  }
  render();
}

// ---------- screen: suppliers ----------
function renderSuppliers(body, ctx) {
  const list = h('div');
  const fab = ctx.isManager() ? h('button', { class: 'fab', type: 'button', 'aria-label': 'ספק חדש', onClick: () => editSupplier(ctx, null) }, '+') : null;
  mount(body, list, fab);
  const paint = () => {
    const y = window.scrollY;
    const sups = allSups(ctx).sort((a, b) => openToday(b) - openToday(a) || byName(a, b));
    const prods = allProds(ctx), cart = cartList(ctx);
    if (!sups.length) {
      mount(list, ui.empty('🚚', 'עוד אין ספקים. מוסיפים פעם אחת (שם, טלפון, ימי הזמנה) ומעכשיו שולחים הזמנה בלחיצה.',
        ctx.isManager() ? h('button', { class: 'btn primary', type: 'button', onClick: () => editSupplier(ctx, null) }, '+ ספק ראשון') : h('p', { class: 'muted' }, 'מנהל יכול להוסיף ספקים.')));
      window.scrollTo(0, y);
      return;
    }
    const today = dowNow();
    mount(list, sups.map(s => {
      const np = prods.filter(p => p.supplierId === s.id).length;
      const nc = cart.filter(c => c.supplierId === s.id).length;
      return h('div', { class: 'card mo-sup' + (openToday(s) ? ' today' : '') },
        h('div', { class: 'row' }, emojiDot(s.emoji, 'lg'),
          h('div', { class: 'grow' }, h('h3', s.name), h('div', { class: 'muted' }, [s.contact, s.phone && h('span', { class: 'num' }, s.phone)].filter(Boolean).reduce((a, x, i) => (i ? [...a, ' · ', x] : [x]), []), !s.contact && !s.phone ? 'אין עדיין פרטי קשר' : null)),
          s.phone && h('a', { class: 'icon-btn mo-call', href: 'tel:' + String(s.phone).replace(/[^\d+]/g, ''), 'aria-label': 'חיוג' }, '📞'),
          s.phone && h('button', { class: 'icon-btn mo-wa', type: 'button', 'aria-label': 'ווצאפ', onClick: () => ui.openWhatsApp(s.phone, '') }, waIcon()),
          ctx.isManager() && h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'עריכה', onClick: () => editSupplier(ctx, s) }, '✎')),
        h('div', { class: 'mo-days' }, ui.DAYS_SHORT.map((d, i) => h('span', { class: 'mo-day' + (isOrderDay(s, i) ? ' on' : '') + (i === today ? ' now' : '') }, d))),
        h('div', { class: 'og-pills' }, supPills(s), ui.pill(`📦 ${np} מוצרים`, ''), s.minOrder && ui.pill(`מינימום ${s.minOrder}`, ''),
          !s.phone && (ctx.isManager() ? h('button', { class: 'pill warn mo-pill-btn', type: 'button', onClick: () => editSupplier(ctx, s) }, '📱 חסר טלפון · להוסיף') : ui.pill('📱 חסר טלפון', 'warn'))),
        s.note ? h('p', { class: 'mo-sup-note' }, '📝 ' + s.note) : null,
        nc ? h('button', { class: 'btn ghost sm mo-sup-cart', type: 'button', onClick: () => ctx.nav('orders') }, `🧺 ${nc} ברשימה · לשליחה ←`) : null);
    }));
    window.scrollTo(0, y);
  };
  const off = ctx.store.on(['suppliers', 'products', 'cart'], paint);
  paint();
  return () => off();
}

async function editSupplier(ctx, s) {
  const del = s ? h('button', { class: 'btn danger ghost block', type: 'button', onClick: async e => {
    const modalEl = e.currentTarget.closest('.modal');
    const np = allProds(ctx).filter(p => p.supplierId === s.id);
    if (!(await confirmDialog(`למחוק את ${s.name}?${np.length ? ` ${np.length} המוצרים שלו יישארו בקטלוג תחת "בלי ספק".` : ''}`, { danger: true, ok: 'מחיקה' }))) return;
    const nc = cartList(ctx).filter(c => c.supplierId === s.id);
    const keep = clean(ctx.store.get('suppliers', s.id) || s);
    np.forEach(p => ctx.store.update('products', p.id, { supplierId: null }));
    nc.forEach(c => ctx.store.update('cart', c.id, { supplierId: null }));
    ctx.store.remove('suppliers', s.id);
    toastOnce(`${s.name} נמחק${nc.length ? ` · ${nc.length} פריטים ברשימה עברו ל"בלי ספק"` : ''}`, {
      ms: 6000, action: 'ביטול',
      onAction: () => {
        ctx.store.put('suppliers', keep);
        np.forEach(p => { if (ctx.store.get('products', p.id)) ctx.store.update('products', p.id, { supplierId: s.id }); });
        nc.forEach(c => { if (ctx.store.get('cart', c.id)) ctx.store.update('cart', c.id, { supplierId: s.id }); });
        toastOnce(`${s.name} חזר ✓`, { kind: 'ok' });
      },
    });
    modalEl && modalEl.querySelector('.modal-head .icon-btn').click();
  } }, '🗑️ מחיקת הספק') : null;
  const cur = s || { days: [], emoji: '' };
  const v = await formDialog(s ? 'עריכת ספק' : 'ספק חדש', [
    { key: 'name', label: 'שם הספק', value: cur.name || '', required: true, autofocus: !s, placeholder: 'למשל: טחנת קמח' },
    { key: 'emoji', label: 'אימוג׳י', value: cur.emoji || '', half: true, placeholder: '🚚' },
    { key: 'contact', label: 'איש קשר', value: cur.contact || '', half: true, placeholder: 'למשל: משה' },
    { key: 'phone', label: 'טלפון (ווצאפ)', type: 'tel', dir: 'ltr', value: cur.phone || '', placeholder: '050-0000000' },
    { key: 'days', label: 'ימי הזמנה', type: 'days', value: (cur.days || []).map(Number) },
    { key: 'cutoff', label: 'להזמין עד שעה', type: 'time', value: cur.cutoff || '', half: true },
    { key: 'minOrder', label: 'מינימום הזמנה', value: cur.minOrder || '', half: true, placeholder: 'למשל: 500 ₪' },
    { key: 'note', label: 'הערות', type: 'textarea', rows: 2, value: cur.note || '', placeholder: 'שעות פריקה, תשלום, מה לבדוק בקבלה…' },
  ], { ok: s ? 'שמירה' : 'הוספה', extra: del && h('div', { class: 'm-orders mo-extra' }, del) });
  if (!v) return;
  const saved = ctx.store.put('suppliers', { ...(s ? clean(s) : {}), ...v, emoji: v.emoji || guessEmoji(v.name) || '🚚', id: s ? s.id : undefined });
  toastOnce(s ? 'נשמר ✓' : `${saved.name} נוסף ✓`, { kind: 'ok' });
}

// ---------- screen: history ----------
function renderHistory(body, ctx) {
  const stats = h('div'), chips = h('div', { class: 'chips mo-hscroll' }), list = h('div');
  mount(body, stats, chips, list);
  const paint = () => {
    const y = window.scrollY;
    const orders = ctx.store.list('orders').sort((a, b) => String(b.sentAt).localeCompare(String(a.sentAt)));
    if (!orders.length) {
      mount(stats); mount(chips);
      mount(list, ui.empty('🧾', 'עוד לא נשלחו הזמנות. כל הזמנה שיוצאת בווצאפ נשמרת כאן, עם מי שלח ומה הגיע בפועל.',
        h('button', { class: 'btn primary', type: 'button', onClick: () => ctx.nav('orders') }, '🧺 לרשימה')));
      window.scrollTo(0, y);
      return;
    }
    const ws = new Date(ui.parseISO(ui.weekStart())).getTime();
    const week = orders.filter(o => new Date(o.sentAt).getTime() >= ws).length;
    const waiting = orders.filter(o => o.status === 'sent').length;
    const since = Date.now() - 30 * 86400000;
    const tally = new Map();
    for (const o of orders) {
      if (new Date(o.sentAt).getTime() < since) continue;
      for (const l of o.lines || []) {
        const k = l.productId || norm(l.name);
        const t = tally.get(k) || { name: l.name, n: 0, qty: 0, unit: l.unit, emoji: l.productId && (ctx.store.get('products', l.productId) || {}).emoji };
        t.n++; t.qty += Number(l.qty) || 0; tally.set(k, t);
      }
    }
    const top = [...tally.values()].sort((a, b) => b.n - a.n || b.qty - a.qty).slice(0, 5);
    const max = top.length ? top[0].n : 1;
    mount(stats, h('div', { class: 'card mo-stats' },
      h('div', { class: 'kpis' },
        h('div', { class: 'kpi' }, h('b', String(week)), h('span', 'הזמנות השבוע')),
        h('div', { class: 'kpi' + (waiting ? ' warn' : '') }, h('b', String(waiting)), h('span', 'מחכות לקבלה')),
        h('div', { class: 'kpi' }, h('b', String(orders.filter(o => new Date(o.sentAt).getTime() >= since).length)), h('span', '30 יום'))),
      top.length ? h('div', { class: 'mo-top' }, h('div', { class: 'mo-top-t' }, '🏆 הכי מוזמנים בחודש האחרון'),
        top.map(t => h('div', { class: 'mo-bar' }, h('span', { class: 'mo-bar-n' }, `${t.emoji || guessEmoji(t.name) || '📦'} ${t.name}`),
          h('span', { class: 'mo-bar-track' }, h('i', { style: { width: Math.max(8, (t.n / max) * 100) + '%' } })), h('b', { class: 'num' }, `×${t.n}`)))) : null));
    const supIds = [...new Set(orders.map(o => o.supplierId))];
    if (view.histSup !== 'all' && !supIds.includes(view.histSup)) view.histSup = 'all';
    mount(chips, h('button', { class: 'chip' + (view.histSup === 'all' ? ' on' : ''), type: 'button', onClick: () => { view.histSup = 'all'; paint(); } }, 'כל הספקים'),
      supIds.map(id => { const o = orders.find(x => x.supplierId === id); const s = supOf(ctx, id); return h('button', { class: 'chip' + (view.histSup === id ? ' on' : ''), type: 'button', onClick: () => { view.histSup = id; paint(); } }, (s && s.emoji) || o.supplierEmoji || '🚚', ' ', (s && s.name) || o.supplierName); }));
    const shown = orders.filter(o => view.histSup === 'all' || o.supplierId === view.histSup);
    const lim = view.histAll ? shown : shown.slice(0, 30);
    mount(list, lim.map(o => orderCard(ctx, o)),
      shown.length > lim.length && h('button', { class: 'btn ghost block', type: 'button', onClick: () => { view.histAll = true; paint(); } }, `להציג עוד ${shown.length - lim.length}`));
    window.scrollTo(0, y);
  };
  const off = ctx.store.on(['orders', 'suppliers'], paint);
  paint();
  return () => off();
}
const STATUS = { sent: ['📨 נשלחה', 'info'], received: ['✓ התקבלה', 'ok'], partial: ['⚠️ הגיעה חלקית', 'warn'] };
function missingOf(o) {
  return (o.lines || []).map(l => {
    if (l.recv === 'missing') return { ...l, miss: l.qty };
    if (l.recv === 'partial') return { ...l, miss: r2(Math.max(0, Number(l.qty) - (Number(l.recvQty) || 0))) };
    return null;
  }).filter(l => l && l.miss > 0);
}
function orderCard(ctx, o) {
  const s = supOf(ctx, o.supplierId);
  const [st, sk] = STATUS[o.status] || STATUS.sent;
  const miss = missingOf(o);
  const old = o.status === 'sent' && Date.now() - new Date(o.sentAt).getTime() > 86400000;
  return h('div', { class: 'card mo-order' + (old ? ' old' : '') },
    h('div', { class: 'row' }, emojiDot((s && s.emoji) || o.supplierEmoji, ''),
      h('div', { class: 'grow' }, h('b', (s && s.name) || o.supplierName || 'ספק'),
        h('div', { class: 'muted mo-o-meta' }, personAvatar(ctx, o.sentBy, o.sentById, 'xs'),
          h('span', `${firstName(o.sentBy) || '—'} · ${Date.now() - new Date(o.sentAt).getTime() < 12 * 3600000 ? ui.relTime(o.sentAt) : ui.fmtDateTime(o.sentAt)}`))),
      ui.pill(st, sk)),
    o.deliveryDate ? h('div', { class: 'mo-o-del' }, `🚚 לאספקה: ${ui.fmtDayDate(o.deliveryDate)}`) : null,
    h('ul', { class: 'mo-o-lines' }, (o.lines || []).map(l => h('li', { class: l.recv ? 'r-' + l.recv : '' },
      h('span', { class: 'grow' }, l.name, l.note ? h('small', { class: 'muted' }, ` (${l.note})`) : null),
      h('b', qtyEl(l.qty, l.unit)),
      l.recv === 'ok' && h('span', { class: 'mo-r ok' }, '✓'),
      l.recv === 'missing' && h('span', { class: 'mo-r bad' }, 'חסר'),
      l.recv === 'partial' && h('span', { class: 'mo-r warn' }, `הגיע ${fmtQty(l.recvQty || 0)}`)))),
    o.issues ? h('p', { class: 'mo-o-issues' }, '📝 ' + o.issues) : null,
    o.receivedAt ? h('p', { class: 'muted mo-o-recv' }, `נקלט ע״י ${o.receivedBy || '—'} · ${ui.fmtDateTime(o.receivedAt)}`) : null,
    h('div', { class: 'row wrap mo-o-acts' },
      o.status === 'sent' && h('button', { class: 'btn primary sm', type: 'button', onClick: () => openReceive(ctx, o) }, '📦 התקבלה'),
      o.status !== 'sent' && h('button', { class: 'btn ghost sm', type: 'button', onClick: () => openReceive(ctx, o) }, '✎ עדכון קבלה'),
      miss.length > 0 && !o.missingAddedAt && h('button', { class: 'btn gold sm', type: 'button', onClick: () => addMissing(ctx, o) }, `➕ להוסיף חסרים לרשימה (${miss.length})`),
      miss.length > 0 && o.missingAddedAt ? ui.pill('החסרים נוספו לרשימה ✓', 'ok') : null,
      h('button', { class: 'btn ghost sm', type: 'button', onClick: () => reorder(ctx, o) }, '🔁 להזמין שוב')));
}
function addMissing(ctx, o) {
  const miss = missingOf(o);
  if (!miss.length) return;
  addMany(ctx, miss.map(l => ({ productId: l.productId, name: l.name, qty: l.miss, unit: l.unit, supplierId: o.supplierId, note: l.note })), `${miss.length} חסרים חזרו לרשימה ✓`,
    () => { if (ctx.store.get('orders', o.id)) ctx.store.update('orders', o.id, { missingAddedAt: null }); });
  ctx.store.update('orders', o.id, { missingAddedAt: nowISO() });
}
function reorder(ctx, o) {
  addMany(ctx, (o.lines || []).map(l => ({ productId: l.productId && ctx.store.get('products', l.productId) ? l.productId : null, name: l.name, qty: l.qty, unit: l.unit, supplierId: o.supplierId, note: l.note })),
    `${(o.lines || []).length} פריטים מההזמנה הועתקו לרשימה ✓`);
  ctx.nav('orders');
}
function openReceive(ctx, o) {
  const st = (o.lines || []).map(l => ({ s: l.recv || 'ok', q: l.recvQty ?? '' }));
  const note = h('textarea', { rows: 2, placeholder: 'הערות: תוקף קצר, טמפ׳, מחיר לא נכון…' });
  note.value = o.issues || '';
  const rows = h('div', { class: 'rcv-rows' });
  const seg = (i, k, label) => h('button', { class: 'rcv-seg' + (st[i].s === k ? ' on ' + k : ''), type: 'button', onClick: () => { st[i].s = k; paintRow(i); } }, label);
  const rowEls = [];
  const paintRow = i => {
    const l = o.lines[i];
    const qIn = st[i].s === 'partial' ? h('input', { class: 'rcv-q', type: 'text', inputmode: 'decimal', placeholder: 'כמה הגיע?', value: st[i].q, onInput: e => { st[i].q = e.target.value; } }) : null;
    const el = h('div', { class: 'rcv-row s-' + st[i].s },
      h('div', { class: 'row' }, h('b', { class: 'grow' }, l.name), h('span', { class: 'muted' }, qtyEl(l.qty, l.unit))),
      h('div', { class: 'rcv-segs' }, seg(i, 'ok', '✓ הגיע'), seg(i, 'partial', '½ חלקי'), seg(i, 'missing', '✕ חסר')),
      qIn);
    if (rowEls[i]) rowEls[i].replaceWith(el); else rows.appendChild(el);
    rowEls[i] = el;
    if (qIn && !st[i].q) setTimeout(() => qIn.focus(), 30);
  };
  o.lines.forEach((_, i) => paintRow(i));
  const allOk = h('button', { class: 'chip', type: 'button', onClick: () => { st.forEach((x, i) => { x.s = 'ok'; paintRow(i); }); } }, '✓ הכול הגיע');
  const body = h('div', { class: 'm-orders rcv' },
    h('p', { class: 'muted' }, `עוברים על מה שהגיע מ${o.supplierName || 'הספק'}. מה שחסר, אפשר להחזיר לרשימה בלחיצה.`),
    h('div', { class: 'rcv-top' }, allOk), rows, h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'הערות'), note));
  sheet({
    title: '📦 קבלת סחורה', body,
    actions: [
      { label: 'ביטול', kind: 'ghost' },
      { label: 'שמירה ✓', kind: 'primary', onClick: () => {
        const me = meOf(ctx);
        const lines = o.lines.map((l, i) => {
          const x = { ...l, recv: st[i].s };
          if (st[i].s === 'partial') { const q = parseFloat(String(st[i].q).replace(',', '.')); x.recvQty = isNaN(q) ? 0 : q; if (x.recvQty >= Number(l.qty)) { x.recv = 'ok'; delete x.recvQty; } } else delete x.recvQty;
          return x;
        });
        const allGood = lines.every(l => l.recv === 'ok');
        const upd = ctx.store.update('orders', o.id, { lines, status: allGood ? 'received' : 'partial', receivedBy: me.name || '', receivedAt: nowISO(), issues: note.value.trim() });
        const miss = missingOf(upd);
        if (!miss.length) { toastOnce('הסחורה נקלטה ✓ תודה!', { kind: 'ok' }); return; }
        setTimeout(() => {
          const mm = sheet({
            title: `חסרו ${miss.length} פריטים`,
            body: h('div', { class: 'm-orders' }, h('ul', { class: 'mo-o-lines' }, miss.map(l => h('li', h('span', { class: 'grow' }, l.name), h('b', qtyEl(l.miss, l.unit))))),
              h('p', { class: 'muted' }, 'להחזיר אותם לרשימה כדי שלא נשכח?')),
            actions: [{ label: 'לא צריך', kind: 'ghost' }, { label: '➕ להוסיף חסרים לרשימה', kind: 'primary', onClick: () => addMissing(ctx, ctx.store.get('orders', o.id)) }],
          });
          return mm;
        }, 220);
      } },
    ],
  });
}

// ---------- home widgets ----------
function widgets(ctx) {
  try {
    injectCSS();
    const out = [];
    const cart = cartList(ctx);
    const sups = allSups(ctx);
    const orders = ctx.store.list('orders');
    // (a) today's order days
    const since = Date.now() - 45 * 86400000;
    const todays = sups.filter(s => isOrderDay(s)).map(s => {
      const n = cart.filter(c => c.supplierId === s.id).length;
      const regular = orders.filter(o => o.supplierId === s.id && new Date(o.sentAt).getTime() > since).length >= 2;
      const sentToday = orders.some(o => o.supplierId === s.id && ui.isoDate(o.sentAt) === ui.todayISO());
      return { s, n, regular, sentToday, m: minsToCutoff(s) };
    }).filter(x => (x.n || (x.regular && !x.sentToday)) && (x.m == null || x.m > 0));
    if (todays.length) {
      todays.sort((a, b) => (a.m ?? 9999) - (b.m ?? 9999));
      const urgent = todays.some(x => x.n && x.m != null && x.m > 0 && x.m <= 90);
      out.push({ order: urgent ? 12 : 30, el: h('div', { class: 'card m-orders mo-w' + (urgent ? ' warn' : ' framed') },
        h('div', { class: 'card-head' }, h('span', { class: 'mo-w-ic' }, '📅'), h('h3', `היום מזמינים מ: ${todays.map(x => x.s.name).join(', ')}`)),
        h('div', { class: 'mo-w-rows' }, todays.map(x => h('div', { class: 'mo-w-row' }, emojiDot(x.s.emoji), h('span', { class: 'grow' }, x.s.name),
          x.n ? ui.pill(`${x.n} ברשימה`, 'gold') : ui.pill('עוד לא הוזמן', ''),
          x.m != null ? (x.m > 0 ? ui.pill(`⏰ עוד ${fmtDur(x.m)}`, x.m <= 90 ? 'bad' : 'info') : ui.pill('נסגר', '')) : null))),
        h('button', { class: 'btn primary block', type: 'button', onClick: () => ctx.nav('orders') }, '🧺 לרשימה ולשליחה')) });
    }
    // (a2) evening / night shift: tomorrow's order day, for suppliers that already have lines waiting
    const hr = new Date().getHours();
    if (hr >= 14) {
      const shown = new Set(todays.map(x => x.s.id));
      const tmr = sups.filter(s => !shown.has(s.id) && isOrderDay(s, (dowNow() + 1) % 7))
        .map(s => ({ s, n: cart.filter(c => c.supplierId === s.id).length })).filter(x => x.n);
      if (tmr.length) {
        out.push({ order: 40, el: h('div', { class: 'card m-orders mo-w framed' },
          h('div', { class: 'card-head' }, h('span', { class: 'mo-w-ic' }, '🌙'), h('h3', `מחר מזמינים מ: ${tmr.map(x => x.s.name).join(', ')}`)),
          h('div', { class: 'mo-w-rows' }, tmr.map(x => h('div', { class: 'mo-w-row' }, emojiDot(x.s.emoji), h('span', { class: 'grow' }, x.s.name),
            ui.pill(`${x.n} ברשימה`, 'gold'), x.s.cutoff ? ui.pill(`עד ${x.s.cutoff}`, '') : null))),
          h('p', { class: 'muted mo-w-p' }, 'אפשר לשלוח כבר עכשיו, שיהיה מוכן לבוקר.'),
          h('button', { class: 'btn ghost block', type: 'button', onClick: () => ctx.nav('orders') }, '🧺 לרשימה')) });
      }
    }
    // (b) cart summary
    if (cart.length) {
      const people = [];
      for (const c of cart) if (c.addedBy && !people.some(p => p.name === c.addedBy)) people.push({ name: c.addedBy, id: c.addedById });
      const nSup = new Set(cart.map(c => c.supplierId).filter(id => id && ctx.store.get('suppliers', id))).size;
      out.push({ order: 45, el: h('div', { class: 'card m-orders mo-w mo-w-cart', role: 'button', tabindex: '0', onClick: () => ctx.nav('orders') },
        h('div', { class: 'row' }, h('span', { class: 'mo-w-big' }, '🧺'),
          h('div', { class: 'grow' }, h('b', `ברשימה: ${cart.length === 1 ? 'פריט אחד' : cart.length + ' פריטים'}${nSup ? ` אצל ${nSup === 1 ? 'ספק אחד' : nSup + ' ספקים'}` : ''}`),
            h('div', { class: 'muted mo-w-names' }, cart.slice().sort((a, b) => String(b.addedAt || b._at).localeCompare(String(a.addedAt || a._at))).slice(0, 4).map(c => c.name).join(' · '))),
          h('div', { class: 'mo-stack' }, people.slice(0, 3).map(p => personAvatar(ctx, p.name, p.id, 'sm'))),
          h('span', { class: 'mo-chev', 'aria-hidden': 'true' }, '‹'))) });
    }
    // (c) not received
    const late = orders.filter(o => o.status === 'sent' && Date.now() - new Date(o.sentAt).getTime() > 86400000);
    if (late.length) {
      const names = [...new Set(late.map(o => o.supplierName))];
      out.push({ order: 22, el: h('div', { class: 'card warn m-orders mo-w' },
        h('div', { class: 'card-head' }, h('span', { class: 'mo-w-ic' }, '📦'), h('h3', late.length === 1 ? `הזמנה מ${names[0]} עוד לא סומנה כהתקבלה` : `${late.length} הזמנות עוד לא סומנו כהתקבלו`)),
        h('p', { class: 'muted' }, late.length === 1 ? `נשלחה ${ui.relTime(late[0].sentAt)} ע״י ${firstName(late[0].sentBy) || '—'}. הגיעה? חסר משהו?` : names.join(', ')),
        h('button', { class: 'btn ghost block', type: 'button', onClick: () => ctx.nav('orders/history') }, 'לסימון קבלה ←')) });
    }
    return out;
  } catch (e) { console.error('orders widgets', e); return []; }
}

// ---------- module ----------
const SCREENS = { list: renderList, catalog: renderCatalog, suppliers: renderSuppliers, history: renderHistory };
export default {
  id: 'orders', title: 'הזמנות סחורה',
  render(root, ctx) {
    injectCSS();
    const tab = SCREENS[ctx.params[0]] ? ctx.params[0] : 'list';
    const wrap = h('div', { class: 'm-orders' });
    const body = h('div', { class: 'mo-body mo-' + tab });
    let tabsEl = null;
    const paintTabs = () => {
      const n = cartList(ctx).length;
      const w = ctx.store.list('orders').filter(o => o.status === 'sent').length;
      const t = ui.tabs(TABS.map(x => ({ ...x, badge: x.id === 'list' ? n || null : x.id === 'history' ? w || null : null })), tab,
        id => ctx.nav(id === 'list' ? 'orders' : 'orders/' + id));
      tabsEl ? tabsEl.replaceWith(t) : wrap.prepend(t);
      tabsEl = t;
    };
    mount(root, wrap);
    wrap.appendChild(body);
    paintTabs();
    const off = ctx.store.on(['cart', 'orders'], paintTabs);
    const stop = SCREENS[tab](body, ctx);
    setTimeout(() => resumePending(ctx), 300);
    return () => { off(); stop && stop(); };
  },
  widgets,
  quick(ctx) { return [{ emoji: '🧺', label: 'להוסיף לרשימה', run: c => openQuickSheet(c || ctx) }]; },
  badge(ctx) { try { const n = cartList(ctx).length; return n || null; } catch { return null; } },
  addToCart,
  // for the board: "2 ארגזים, הקטנים" -> {qty:2, unit:'ארגז', name:'הקטנים'}; "חלב" -> the catalog's "חלב 3%" (only a clear winner)
  parseQty: str => parseOne(String(str || '').replace(/[,،;]/g, ' ')),
  matchProduct: (ctx, name) => { try { return findLikely(ctx, name); } catch { return null; } },
  openQuickAdd: openQuickSheet,
  openCount,
};

// ---------- styles ----------
function injectCSS() {
  if (document.getElementById('css-orders')) return;
  document.head.appendChild(h('style', { id: 'css-orders' }, CSS));
}
const CSS = `
.m-orders .mo-body{padding-bottom:24px}
.m-orders .tabs{gap:2px}
.m-orders .tabs .tab{flex:1 0 auto;justify-content:center;padding:0 10px}
.m-orders .mo-emo{flex:none;width:34px;height:34px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:19px;background:var(--paper-2);box-shadow:inset 0 0 0 1px var(--line)}
.m-orders .mo-emo.lg{width:46px;height:46px;font-size:25px}
.m-orders .avatar.xs{width:20px;height:20px;font-size:9px;box-shadow:none}
.m-orders .mo-chev{color:var(--muted);font-size:22px;line-height:1}
.m-orders .mo-hscroll{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;margin:0 -14px 10px;padding:2px 14px}
.m-orders .mo-hscroll::-webkit-scrollbar{display:none}
.m-orders .mo-hscroll .chip{flex:none;min-height:40px}
.m-orders .ol-name,.m-orders .li-title,.m-orders .qa-opt .n,.m-orders .qa-all-i .n,.m-orders .snd-line .grow,.m-orders .mo-o-lines .grow,.m-orders .rcv-row b,.m-orders .cnt-name,.m-orders .og-head h3,.m-orders .mo-sup h3,.m-orders .ol-note{overflow-wrap:anywhere}
.m-orders .mo-pill-btn{border:none;cursor:pointer;font:700 12px/1.3 var(--sans)}
.m-orders .og-share{align-self:center}
.m-orders .mo-tip{text-align:center;color:var(--muted);font-size:13px;margin:6px 10px 14px}
.m-orders .mo-extra{margin-top:12px;display:flex;flex-direction:column;gap:8px}
.m-orders .mo-meta{font-size:13px}

/* quick add */
.m-orders .qa{margin:2px 0 12px;position:relative;z-index:4}
.m-orders .qa-box{display:flex;align-items:center;gap:4px;padding:5px;border-radius:999px;background:var(--card);border:1.5px solid var(--line-2);box-shadow:var(--shadow);transition:border-color .15s,box-shadow .15s}
.m-orders .qa-box:focus-within{border-color:var(--gold);box-shadow:0 0 0 4px rgba(184,145,58,.18),var(--shadow)}
.m-orders .qa-input{flex:1;min-width:0;border:none;background:transparent;box-shadow:none;min-height:46px;padding:0 10px;font-size:17px;font-weight:500}
.m-orders .qa-input:focus{box-shadow:none;border:none}
.m-orders .qa-mic,.m-orders .qa-add{flex:none;width:46px;height:46px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:20px;transition:transform .1s}
.m-orders .qa-mic:active,.m-orders .qa-add:active{transform:scale(.9)}
.m-orders .qa-add{background:var(--brown);color:var(--card);font:600 30px/1 var(--sans)}
.m-orders .qa-mic{background:var(--paper-2)}
.m-orders .qa-mic.on{background:var(--bad);animation:moPulse 1.1s infinite}
@keyframes moPulse{0%{box-shadow:0 0 0 0 rgba(168,58,44,.55)}100%{box-shadow:0 0 0 16px rgba(168,58,44,0)}}
.m-orders .qa-drop{margin-top:6px;background:var(--card);border:1px solid var(--line-2);border-radius:18px;box-shadow:0 14px 34px -14px rgba(60,30,10,.45);overflow:hidden;animation:moDrop .16s ease}
@keyframes moDrop{from{opacity:0;transform:translateY(-5px)}}
.m-orders .qa-opt{display:flex;align-items:center;gap:10px;width:100%;min-height:54px;padding:8px 14px;text-align:start;border-bottom:1px dashed var(--line)}
.m-orders .qa-opt:last-child{border-bottom:none}
.m-orders .qa-opt.sel{background:var(--paper-2)}
.m-orders .qa-opt .e,.m-orders .qa-all-i .e{font-size:22px;width:30px;text-align:center;flex:none}
.m-orders .qa-opt .n,.m-orders .qa-all-i .n{flex:1;min-width:0;font-weight:700}
.m-orders .qa-opt .n small{display:block;font-weight:500;color:var(--muted);font-size:12.5px}
.m-orders .qa-all-i .n small{color:var(--warn);font-weight:600}
.m-orders .qa-q{font-weight:800;color:var(--ok);white-space:nowrap;font-size:15px}
.m-orders .qa-all{padding:12px 14px;display:flex;flex-direction:column;gap:6px}
.m-orders .qa-all-t{font-weight:700;color:var(--brown-2);font-size:14px}
.m-orders .qa-all-i{display:flex;align-items:center;gap:8px;min-height:36px}
.m-orders .qa-all .btn{margin-top:4px}

/* live summary */
.m-orders .mo-sum{display:flex;align-items:center;gap:10px;padding:4px 4px 12px}
.m-orders .mo-sum b{font:700 17px/1.2 var(--serif);color:var(--brown)}
.m-orders .mo-sum-sub{font-size:12.5px;color:var(--muted);display:flex;align-items:center;gap:6px}
.m-orders .mo-dot{width:7px;height:7px;border-radius:50%;background:var(--ok);box-shadow:0 0 0 0 rgba(61,122,74,.5);animation:moLive 2s infinite;flex:none}
@keyframes moLive{0%{box-shadow:0 0 0 0 rgba(61,122,74,.5)}70%{box-shadow:0 0 0 7px rgba(61,122,74,0)}100%{box-shadow:0 0 0 0 rgba(61,122,74,0)}}
.m-orders .mo-stack{display:flex;flex:none}
.m-orders .mo-stack .avatar{border:2px solid var(--card);margin-inline-start:-9px}
.m-orders .mo-stack .avatar:first-child{margin-inline-start:0}

/* supplier group */
.m-orders .og{padding:0;overflow:hidden}
.m-orders .og.today{border-color:rgba(184,145,58,.55);box-shadow:0 0 0 1.5px rgba(184,145,58,.35),var(--shadow)}
.m-orders .og.nosup{border-style:dashed;border-color:var(--line-2)}
.m-orders .og-head{display:flex;align-items:flex-start;gap:11px;padding:14px 14px 8px}
.m-orders .og-head h3{margin:1px 0 5px;font-size:19px}
.m-orders .og-pills{display:flex;flex-wrap:wrap;gap:5px}
.m-orders .og-lines{border-top:1px solid var(--line)}
.m-orders .og-foot{padding:10px 14px 14px;display:flex;flex-direction:column;gap:8px}
.m-orders .og-min{font-size:13px;color:var(--muted);font-weight:600}
.m-orders .og-hint{color:var(--muted);font-size:14px;text-align:center;margin:2px 0}
.m-orders .og-send{min-height:54px;font-size:17.5px;box-shadow:0 8px 20px -10px rgba(31,157,85,.8)}
.m-orders .wa-ic{display:inline-flex}

/* line + swipe */
.m-orders .ol-wrap{position:relative;overflow:hidden;border-bottom:1px dashed var(--line)}
.m-orders .ol-wrap:last-child{border-bottom:none}
.m-orders .ol-bg{position:absolute;inset:0;display:flex;align-items:center;justify-content:space-between;padding:0 20px;background:var(--bad);color:#fff;font-weight:800;opacity:0;transition:opacity .15s}
.m-orders .ol-wrap.dragging .ol-bg,.m-orders .ol-wrap.gone .ol-bg{opacity:.55}
.m-orders .ol-wrap.arm .ol-bg{opacity:1}
.m-orders .ol{position:relative;display:flex;align-items:center;gap:10px;padding:10px 14px;min-height:64px;background:var(--card);touch-action:pan-y;cursor:pointer;user-select:none;-webkit-user-select:none}
.m-orders .ol:active{background:var(--paper)}
.m-orders .ol.flash{animation:moFlash 1.3s ease}
@keyframes moFlash{0%{background:rgba(184,145,58,.38)}100%{background:var(--card)}}
.m-orders .ol-emo{font-size:25px;width:32px;text-align:center;flex:none}
.m-orders .ol-main{flex:1;min-width:0}
.m-orders .ol-name{font-weight:700;font-size:16.5px;line-height:1.25}
.m-orders .ol-who{display:flex;align-items:center;gap:5px;font-size:12.5px;color:var(--muted);margin-top:3px;flex-wrap:wrap}
.m-orders .ol-ed{color:var(--muted)}
.m-orders .ol-via{color:var(--brown-2);font-weight:600}
.m-orders .ol-note{font-size:13px;color:var(--brown-2);background:var(--paper-2);border-radius:8px;padding:2px 8px;margin-top:5px;display:inline-block;max-width:100%}
.m-orders .mo-assign{min-height:32px;margin-top:6px;font-size:13px;border-color:var(--gold);color:var(--gold-d)}
.m-orders .ol-qty{display:flex;flex-direction:column;align-items:center;gap:2px;flex:none}
.m-orders .ol-unit{font-size:12px;color:var(--muted);font-weight:700}
.m-orders .ol .stepper-val{min-width:40px}

/* empty */
.m-orders .mo-empty{text-align:center;padding:26px 16px 18px}
.m-orders .mo-empty-art{font-size:62px;line-height:1;margin-bottom:8px;animation:moBob 3s ease-in-out infinite;filter:drop-shadow(0 8px 10px rgba(90,52,23,.22))}
@keyframes moBob{50%{transform:translateY(-6px) rotate(-4deg)}}
.m-orders .mo-empty h3{font-size:22px}
.m-orders .mo-empty p{max-width:330px;margin:4px auto 14px}
.m-orders .mo-empty-acts{justify-content:center;margin-bottom:12px}
.m-orders .mo-freq{margin-top:10px;text-align:start}
.m-orders .mo-freq-t{font-size:13px;font-weight:700;color:var(--muted);margin-bottom:7px}
.m-orders .mo-freq .chip{min-height:40px}
.m-orders .mo-freq .chip small{font-weight:700}
.m-orders .mo-sheet-sum{margin-top:14px}

/* send sheet */
.m-orders.snd .snd-lbl{font:700 13.5px/1 var(--sans);color:var(--brown-2);margin:14px 2px 8px}
.m-orders .snd-text{min-height:200px;font-size:15.5px;line-height:1.55;background:var(--paper);white-space:pre-wrap}
.m-orders .snd-days{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
.m-orders .snd-days .chip{min-height:50px;flex-direction:column;justify-content:center;gap:1px;padding:4px 2px;border-radius:14px;line-height:1.1}
.m-orders .snd-date{font-size:12px;opacity:.75;font-weight:600}
.m-orders .snd-lines{display:flex;flex-direction:column;border:1px solid var(--line);border-radius:14px;overflow:hidden}
.m-orders .snd-line{display:flex;align-items:center;gap:10px;min-height:46px;padding:6px 12px;text-align:start;border-bottom:1px dashed var(--line);opacity:.55}
.m-orders .snd-line:last-child{border-bottom:none}
.m-orders .snd-line.on{opacity:1}
.m-orders .snd-line .check{width:24px;height:24px;font-size:14px}
.m-orders .snd-to{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;background:var(--ok-bg)}
.m-orders .snd-nophone{padding:12px;border-radius:14px;background:var(--warn-bg);display:flex;flex-direction:column;gap:6px}
.m-orders .snd-nophone p{font-size:13.5px}
.m-orders.snd-foot .snd-go{flex:1.6}
.m-orders .snd-ask{text-align:center;padding:16px 6px 6px;display:flex;flex-direction:column;align-items:center;gap:8px}
.m-orders .snd-ask-art{font-size:58px;animation:moBob 2.4s ease-in-out infinite}
.m-orders .snd-ask h3{font:700 22px/1.25 var(--serif);color:var(--brown)}
.m-orders .snd-ask p{max-width:340px}
.m-orders .mo-pick{display:flex;flex-direction:column;gap:8px}
.m-orders .mo-pick-btn{display:flex;align-items:center;gap:11px;min-height:58px;padding:8px 14px;border-radius:16px;background:var(--paper);border:1px solid var(--line);text-align:start;font-weight:700;font-size:16px}
.m-orders .mo-pick-btn:active{transform:scale(.98)}
.m-orders .mo-pick-btn small{display:block;font-weight:500;font-size:12.5px;color:var(--muted)}
.m-orders .mo-remember{display:flex;align-items:center;gap:10px;margin-top:14px;font-size:14px;color:var(--brown-2)}
.m-orders .mo-cb{width:22px;height:22px;min-height:0;flex:none;accent-color:var(--brown)}

/* catalog */
.m-orders .mo-count-cta{display:flex;align-items:center;gap:12px;width:100%;padding:14px 16px;margin-bottom:12px;border-radius:var(--r);text-align:start;color:#fffaf0;background:linear-gradient(135deg,#c9a34c,#8f6a24);box-shadow:0 10px 24px -12px rgba(143,106,36,.9)}
.m-orders .mo-count-cta b{display:block;font:700 18px/1.2 var(--serif)}
.m-orders .mo-count-cta small{font-size:13px;opacity:.92}
.m-orders .mo-count-cta .mo-chev{color:#fffaf0}
.m-orders .mo-count-ic{font-size:30px}
.m-orders .mo-cat{padding:4px 12px 4px}
.m-orders .mo-cat-h{display:flex;justify-content:space-between;align-items:center;font:700 16px/1 var(--serif);color:var(--brown);padding:12px 2px 6px;border-bottom:1px solid var(--line)}
.m-orders .mo-prow{display:flex;align-items:center;gap:10px;min-height:60px;padding:8px 2px;border-bottom:1px dashed var(--line);cursor:pointer;user-select:none;-webkit-user-select:none;border-radius:10px;transition:background .15s}
.m-orders .mo-prow:last-child{border-bottom:none}
.m-orders .mo-prow:active{background:var(--paper-2);transform:scale(.99)}
.m-orders .mo-prow.bump .li-emoji{animation:moBump .5s ease}
.m-orders .mo-prow.bump{animation:moFlash 1s ease}
@keyframes moBump{40%{transform:scale(1.45) rotate(-8deg)}}
.m-orders .mo-plus{flex:none;min-width:44px;height:36px;padding:0 10px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;font-weight:800;color:var(--brown);border:1.5px solid var(--line-2);background:var(--paper)}
.m-orders .mo-prow.in .mo-plus{border-color:var(--gold);color:var(--gold-d)}
.m-orders .mo-incart{flex:none;display:flex;flex-direction:column;align-items:center;line-height:1;padding:4px 8px;border-radius:10px;background:var(--gold);color:#fff}
.m-orders .mo-incart small{font-size:9.5px;font-weight:700;opacity:.9}
.m-orders .mo-incart b{font-size:16px}
.m-orders .mo-edit{width:40px;height:40px;font-size:16px;color:var(--muted)}

/* count */
.m-orders.cnt .cnt-intro{color:var(--brown-2);margin-bottom:12px}
.m-orders .cnt-prog{display:flex;align-items:center;gap:10px;font-weight:700;color:var(--muted);font-size:13px}
.m-orders .cnt-bar{flex:1;height:7px;border-radius:4px;background:var(--line);overflow:hidden}
.m-orders .cnt-bar i{display:block;height:100%;background:linear-gradient(90deg,var(--gold),var(--gold-d));border-radius:4px;transition:width .3s}
.m-orders .cnt-skip{font-size:12.5px;color:var(--muted);margin-top:8px}
.m-orders .cnt-card{text-align:center;padding:8px 8px 2px;animation:moIn .22s ease}
@keyframes moIn{from{opacity:0;transform:translateX(-14px)}}
.m-orders .cnt-emo{font-size:44px;line-height:1.1}
.m-orders .cnt-name{font:800 23px/1.2 var(--serif);color:var(--brown);margin-top:4px}
.m-orders .cnt-q{color:var(--muted);font-weight:600;margin-top:2px}
.m-orders .cnt-disp{display:flex;align-items:baseline;justify-content:center;gap:8px;margin-top:6px}
.m-orders .cnt-val{font:900 54px/1.05 var(--serif);color:var(--ink);min-width:60px}
.m-orders .cnt-val.empty{color:var(--line-2)}
.m-orders .cnt-unit{font-weight:700;color:var(--muted)}
.m-orders .cnt-need{min-height:26px;font-weight:800;margin-top:2px}
.m-orders .cnt-need-bad{color:var(--bad)} .m-orders .cnt-need-ok{color:var(--ok)}
.m-orders .cnt-need small{color:var(--muted);font-weight:600}
.m-orders .cnt-pad{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:10px 0}
.m-orders .cnt-key{height:50px;border-radius:14px;background:var(--paper);border:1px solid var(--line);font:700 24px/1 var(--sans);color:var(--ink);transition:transform .06s,background .1s}
.m-orders .cnt-key:active{transform:scale(.94);background:var(--paper-2)}
.m-orders .cnt-key.fn{font-size:20px;color:var(--muted)}
.m-orders .cnt-quick{display:flex;gap:8px;justify-content:center;margin-bottom:10px}
.m-orders .cnt-quick .chip{min-height:40px}
.m-orders .cnt-nav{display:flex;gap:8px}
.m-orders .cnt-nav .btn{flex:1;padding:0 8px}
.m-orders .cnt-nav .btn.primary{flex:1.5}
.m-orders .cnt-sum-h{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;font-size:17px}
.m-orders .cnt-sum{padding:4px 12px}
.m-orders .cnt-ok{font-size:13.5px;color:var(--ok);margin:4px 2px 8px}
.m-orders .cnt-nc{font-size:13px;margin:0 2px 10px}

/* suppliers */
.m-orders .mo-sup.today{border-color:rgba(184,145,58,.55)}
.m-orders .mo-sup h3{margin:0}
.m-orders .mo-days{display:flex;gap:5px;margin:12px 0 10px}
.m-orders .mo-day{flex:1;height:32px;border-radius:9px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;color:var(--muted);background:var(--paper);border:1.5px solid transparent}
.m-orders .mo-day.on{background:var(--brown);color:var(--card)}
.m-orders .mo-day.now{border-color:var(--gold)}
.m-orders .mo-sup-note{font-size:13.5px;color:var(--brown-2);margin-top:8px}
.m-orders .mo-sup-cart{margin-top:10px}
.m-orders .mo-wa{color:#1f9d55}
.m-orders .mo-call{text-decoration:none}

/* history */
.m-orders .mo-stats .kpi.warn b{color:var(--warn)}
.m-orders .mo-top{margin-top:14px}
.m-orders .mo-top-t{font-weight:700;color:var(--brown-2);font-size:14px;margin-bottom:8px}
.m-orders .mo-bar{display:flex;align-items:center;gap:8px;font-size:14px;margin:6px 0}
.m-orders .mo-bar-n{width:44%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.m-orders .mo-bar-track{flex:1;height:10px;border-radius:5px;background:var(--line)}
.m-orders .mo-bar-track i{display:block;height:100%;border-radius:5px;background:linear-gradient(90deg,var(--gold),var(--gold-d))}
.m-orders .mo-order.old{border-color:rgba(180,102,26,.45)}
.m-orders .mo-o-meta{display:flex;align-items:center;gap:4px;font-size:12.5px;flex-wrap:wrap}
.m-orders .mo-o-del{font-size:13px;color:var(--brown-2);font-weight:600;margin-top:8px}
.m-orders .mo-o-lines{list-style:none;margin:8px 0 4px;padding:6px 10px;border-radius:12px;background:var(--paper)}
.m-orders .mo-o-lines li{display:flex;align-items:center;gap:8px;padding:5px 0;border-bottom:1px dashed var(--line);font-size:14.5px}
.m-orders .mo-o-lines li:last-child{border-bottom:none}
.m-orders .mo-o-lines li.r-missing .grow{text-decoration:line-through;opacity:.7}
.m-orders .mo-r{font-size:12px;font-weight:800;padding:1px 7px;border-radius:999px}
.m-orders .mo-r.ok{color:var(--ok);background:var(--ok-bg)} .m-orders .mo-r.bad{color:var(--bad);background:var(--bad-bg)} .m-orders .mo-r.warn{color:var(--warn);background:var(--warn-bg)}
.m-orders .mo-o-issues{font-size:13.5px;color:var(--brown-2);margin:6px 2px}
.m-orders .mo-o-recv{font-size:12.5px;margin:2px}
.m-orders .mo-o-acts{margin-top:10px;gap:8px}
.m-orders .mo-o-acts .btn.sm{min-height:40px}
.m-orders.rcv .rcv-top{display:flex;justify-content:flex-end;margin:10px 0 4px}
.m-orders .rcv-row{padding:10px 0;border-bottom:1px dashed var(--line)}
.m-orders .rcv-segs{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:8px}
.m-orders .rcv-seg{min-height:40px;border-radius:11px;border:1.5px solid var(--line-2);font-weight:700;font-size:14px;color:var(--brown-2);background:var(--card)}
.m-orders .rcv-seg.on.ok{background:var(--ok);border-color:var(--ok);color:#fff}
.m-orders .rcv-seg.on.partial{background:var(--warn);border-color:var(--warn);color:#fff}
.m-orders .rcv-seg.on.missing{background:var(--bad);border-color:var(--bad);color:#fff}
.m-orders .rcv-q{margin-top:8px}
.m-orders.rcv .field{margin-top:12px}

/* widgets */
.m-orders.mo-w .card-head h3{font-size:17px}
.m-orders .mo-w-ic{font-size:24px}
.m-orders .mo-w-rows{display:flex;flex-direction:column;gap:6px;margin:4px 0 12px}
.m-orders .mo-w-row{display:flex;align-items:center;gap:8px;font-weight:600}
.m-orders .mo-w-row .mo-emo{width:28px;height:28px;font-size:15px}
.m-orders.mo-w-cart{cursor:pointer}
.m-orders .mo-w-big{font-size:32px}
.m-orders .mo-w-names{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.m-orders .mo-w-p{margin:-4px 0 10px;font-size:13.5px}

/* confetti */
.m-orders.mo-confetti{position:fixed;inset:0;pointer-events:none;z-index:300;overflow:hidden}
.m-orders.mo-confetti span{position:absolute;top:-40px;animation-name:moFall;animation-timing-function:cubic-bezier(.3,.6,.5,1);animation-fill-mode:forwards}
@keyframes moFall{to{transform:translateY(105vh) rotate(var(--r));opacity:.2}}

@media (prefers-color-scheme:dark){
  .m-orders .qa-add{background:#e8cf9f;color:#2a1a0c}
  .m-orders .mo-day.on{background:#e8cf9f;color:#2a1a0c}
  .m-orders .snd-text{background:#22170e}
  .m-orders .mo-count-cta{background:linear-gradient(135deg,#a9853a,#6f5119)}
  .m-orders .qa-drop{box-shadow:0 14px 34px -14px rgba(0,0,0,.8)}
}
@media (prefers-reduced-motion:reduce){.m-orders *{animation:none!important;transition:none!important}}
`;
