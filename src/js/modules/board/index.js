// לוח צוות + מסירת משמרת.
// Posts live in the `posts` collection, one document per post. Unread state is per device
// (localStorage, per employee). All data is set as text through h(), never as HTML.
import * as ui from '../../ui/index.js';

const { h, mount, modal, formDialog, confirmDialog, avatar, empty, relTime, fmtDateTime, fmtTime, todayISO, addDays, DAYS, haptic } = ui;

const COL = 'posts';
// one toast at a time: a new one replaces the last, so an old "ביטול" never sits next to a new button
let lastToast = null;
function toast(msg, opts) {
  if (lastToast && lastToast.isConnected) lastToast.remove();
  // also an older "added to the list" toast from the order module: the newest action is the one that counts
  document.querySelectorAll('.toasts .toast').forEach(t => { if (t.querySelector('.toast-act')) t.remove(); });
  ui.toast(msg, opts);
  const w = document.querySelector('.toasts');
  lastToast = w ? w.lastElementChild : null;
}
const DAY = 86400000;
const KINDS = {
  note:    { emoji: '📝', label: 'הודעה',       short: 'הודעה',  pill: '',     btn: 'לפרסם',            ph: 'מה חשוב שכולם יידעו?' },
  handoff: { emoji: '🔄', label: 'מסירת משמרת', short: 'מסירה',  pill: 'info', btn: 'למסור משמרת ✓' },
  urgent:  { emoji: '🚨', label: 'דחוף',        short: 'דחוף',   pill: 'bad',  btn: 'לשלוח לכולם 🚨',   ph: 'מה קרה? מה צריך לעשות עכשיו?' },
  missing: { emoji: '📦', label: 'נגמר / חסר',  short: 'חסר',    pill: 'warn', btn: 'לרשום שחסר' },
  praise:  { emoji: '🌟', label: 'כל הכבוד',    short: 'כל הכבוד', pill: 'gold', btn: 'לפרגן 🌟',        ph: 'על מה? למשל: הבצק היום יצא מושלם' },
};
const KIND_ORDER = ['note', 'handoff', 'urgent', 'missing', 'praise'];
const HANDOFF_FIELDS = [
  { key: 'done',    emoji: '✅', label: 'מה הוכן / נשאר מוכן',     ph: 'למשל: 3 מגשי בולגרית במקרר, בצק בורקס תופח' },
  { key: 'missing', emoji: '📦', label: 'מה חסר / נגמר',           ph: 'למשל: ביצים, שמנת, שקיות קטנות' },
  { key: 'todo',    emoji: '➡️', label: 'מה לעשות במשמרת הבאה',    ph: 'למשל: להוציא פיתות מהמקפיא ב-5:00' },
  { key: 'issues',  emoji: '🔧', label: 'תקלות / ציוד',            ph: 'למשל: התנור השמאלי מחמם לאט' },
];
const FILTERS = [
  { id: 'all', label: 'הכול' },
  { id: 'handoff', label: '🔄 מסירות' },
  { id: 'urgent', label: '🚨 דחוף' },
  { id: 'missing', label: '📦 חסרים' },
  { id: 'mine', label: '🙋 שלי' },
];
const PAGE = 30;

// screen state that survives re-renders (and leaving / coming back in the same session)
let filter = 'all';
let shown = PAGE;
const expanded = new Set();

// ---------- helpers ----------
const ts = p => Date.parse(p.at || p._at) || 0;
const byNewest = (a, b) => ts(b) - ts(a);
const posts = ctx => ctx.store.list(COL);
const ackers = p => (p.acks || []).filter(id => id && id !== p.byId);
const orders = ctx => { try { const m = ctx.module('orders'); return m && typeof m.addToCart === 'function' ? m : null; } catch { return null; } };
const schedule = ctx => { try { return ctx.module('schedule') || null; } catch { return null; } };
// the bakery is open until ~03:00, so before 05:00 still belongs to yesterday's work day
const workDay = () => { const d = new Date(); return d.getHours() < 5 ? addDays(todayISO(), -1) : todayISO(); };
const toMin = s => { const [a, b] = String(s || '0:0').split(':').map(Number); return (a || 0) * 60 + (b || 0); };
const firstName = n => String(n || '').trim().split(/\s+/)[0] || '';
const lines = s => String(s || '').trim();
const norm = s => lines(s).replace(/\s+/g, ' ').toLowerCase();
// "2 ארגזים" / "1.5" / "3,5 ק״ג" -> a number for the order list; 0, empty or text -> null
const parseQty = note => { const mm = String(note || '').match(/^\s*(\d+(?:[.,]\d+)?)/); if (!mm) return null; const n = parseFloat(mm[1].replace(',', '.')); return n > 0 ? Math.round(n * 100) / 100 : null; };
// exact name first, then the order module's matcher ("חלב" -> "חלב 3%", only when there is one clear winner)
const findProduct = (ctx, name) => {
  const n = norm(name); if (!n) return null;
  const exact = ctx.store.list('products').find(p => norm(p.name) === n);
  if (exact) return exact;
  const o = orders(ctx);
  try { return (o && o.matchProduct && o.matchProduct(ctx, name)) || null; } catch { return null; }
};
// "2 ארגזים, הקטנים" -> { qty: 2, unit: 'ארגז', rest: 'הקטנים' } (unit only when the order module knows it)
function splitQty(ctx, text) {
  const o = orders(ctx);
  const t = lines(text);
  if (!t) return { qty: null, unit: '', rest: '' };
  try { if (o && o.parseQty) { const r = o.parseQty(t); return { qty: r.qty > 0 ? Math.round(r.qty * 100) / 100 : null, unit: r.unit || '', rest: lines(r.name) }; } } catch { /* fall through */ }
  return { qty: parseQty(t), unit: '', rest: lines(t.replace(/^\s*\d+(?:[.,]\d+)?\s*/, '')) };
}
const splitList = txt => [...new Set(String(txt || '').split(/[,،\n;]+|\s+ו?גם\s+/).map(lines).filter(x => x && x.length <= 40))];
const openMissing = (ctx, days = 14) => ctx.store.list(COL).filter(p => p.kind === 'missing' && !p.handled && ts(p) > Date.now() - days * DAY);

const seenKey = id => 'hg:board:seen:' + id;
const draftKey = id => 'hg:board:draft:' + id;
function getSeen(id) { const v = Number(localStorage.getItem(seenKey(id))); return isFinite(v) ? v : 0; }
function markSeen(id) {
  try { localStorage.setItem(seenKey(id), String(Date.now())); } catch {}
  const b = document.querySelector('.bottom-nav .nav-item[data-id="board"] .nav-badge');
  if (b) { b.hidden = true; b.textContent = ''; }
}
const onBoard = () => /^#\/board(\/|$)/.test(location.hash);

function ensureCss() {
  if (document.getElementById('css-board')) return;
  const s = document.createElement('style');
  s.id = 'css-board';
  s.textContent = CSS;
  document.head.appendChild(s);
}

function whoAvatar(ctx, p, small) {
  if (p.byId === 'system') return h('span', { class: 'avatar bd-sys' + (small ? ' sm' : '') }, '🥖');
  const e = p.byId && ctx.store.get('employees', p.byId);
  const a = avatar(p.by || (e && e.name) || '?', e && e.color);
  if (small) a.classList.add('sm');
  return a;
}
function empAvatar(ctx, id, small) {
  const e = ctx.store.get('employees', id);
  const a = avatar(e ? e.name : '?', e && e.color);
  if (small) a.classList.add('sm');
  return a;
}

// Which shifts are running right now (handles shifts that cross midnight). Never throws.
function shiftsNow(ctx) {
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
function myShiftNow(ctx) {
  const m = ctx.me(); const cur = shiftsNow(ctx) || [];
  return cur.find(c => c.emps.some(e => e.id === m.id)) || null;
}

// ---------- writing ----------
function newPost(ctx, fields) {
  const m = ctx.me();
  return ctx.store.put(COL, {
    kind: 'note', text: '', pinned: false, acks: [],
    by: m ? m.name : '', byId: m ? m.id : '', at: new Date().toISOString(), shiftDate: workDay(),
    ...fields,
  });
}
function toggleAck(ctx, p, ev) {
  const m = ctx.me();
  const cur = ctx.store.get(COL, p.id); if (!cur) return;
  const set = new Set(cur.acks || []);
  const on = !set.has(m.id);
  on ? set.add(m.id) : set.delete(m.id);
  ctx.store.update(COL, p.id, { acks: [...set] });
  haptic(on ? 14 : 6);
  if (on && ev && ev.currentTarget) pop(ev.currentTarget);
  if (on && p.kind === 'praise' && ev) burst(ev.clientX, ev.clientY, 10);
}
function markHandled(ctx, p, addToOrder, { silent = false } = {}) {
  const m = ctx.me();
  if (addToOrder) {
    const o = orders(ctx);
    const prod = (p.productId && ctx.store.get('products', p.productId)) || findProduct(ctx, p.item);
    // "2 ארגזים, הקטנים": the number is the amount, the rest is a note for the supplier.
    // No number: the order list adds the product's usual step. Who/where stays on the line (via), not in the supplier's message.
    const q = splitQty(ctx, p.note);
    const before = { handled: !!p.handled, handledBy: p.handledBy || null, handledById: p.handledById || null, handledAt: p.handledAt || null };
    try {
      const saved = o.addToCart(ctx, {
        name: p.item || (prod && prod.name) || p.text, qty: q.qty || undefined, unit: q.unit || (prod && prod.unit) || '',
        productId: prod ? prod.id : undefined, supplierId: (prod && prod.supplierId) || p.supplierId || undefined,
        note: q.rest, via: 'board',
      }, { silent, onUndo: () => { if (ctx.store.get(COL, p.id)) ctx.store.update(COL, p.id, before); } });
      if (!saved) throw new Error('not added');
    } catch (e) { console.error(e); toast('לא הצלחתי להוסיף להזמנה', { kind: 'warn' }); return; }
  }
  ctx.store.update(COL, p.id, { handled: true, handledBy: m.name, handledById: m.id, handledAt: new Date().toISOString() });
  haptic(14);
  if (!addToOrder) toast(`סומן: ${p.item || 'טופל'} ✓`, { kind: 'ok' });
}
function unHandle(ctx, p) {
  ctx.store.update(COL, p.id, { handled: false, handledBy: null, handledById: null, handledAt: null });
  toast('חזר לרשימת החסרים');
}
async function deletePost(ctx, p) {
  if (!await confirmDialog('למחוק את ההודעה מהלוח?', { danger: true, ok: 'מחיקה', title: 'מחיקה' })) return;
  const saved = ctx.store.get(COL, p.id);
  ctx.store.remove(COL, p.id);
  toast('נמחק', { action: 'ביטול', ms: 5000, onAction: () => { if (saved) { ctx.store.put(COL, saved); toast('חזר ללוח 👌', { kind: 'ok' }); } } });
}
function togglePin(ctx, p) {
  ctx.store.update(COL, p.id, { pinned: !p.pinned });
  toast(p.pinned ? 'הנעיצה בוטלה' : 'ננעץ בראש הלוח 📌', { kind: 'ok' });
}
async function editPost(ctx, p) {
  let fields;
  if (p.kind === 'handoff') fields = HANDOFF_FIELDS.map(f => ({ key: f.key, label: `${f.emoji} ${f.label}`, type: 'textarea', rows: 2, value: p[f.key] || '' }));
  else if (p.kind === 'missing') fields = [{ key: 'item', label: 'מה חסר', value: p.item || '', required: true }, { key: 'note', label: 'כמה / הערה', value: p.note || '' }];
  else fields = [{ key: 'text', label: 'הטקסט', type: 'textarea', rows: 5, value: p.text || '', required: true }];
  const v = await formDialog('עריכה', fields, { ok: 'שמירה' });
  if (!v) return;
  let patch = { ...v, editedAt: new Date().toISOString() };
  if (p.kind === 'handoff') {
    if (!HANDOFF_FIELDS.some(f => lines(v[f.key]))) { toast('מסירה ריקה לא נשמרת. אפשר למחוק אותה מהתפריט', { kind: 'warn' }); return; }
    patch.text = handoffText(v, p.shiftName);
  }
  if (p.kind === 'missing') {
    patch.text = missingText(v.item, v.note);
    const prod = findProduct(ctx, v.item);
    patch.productId = prod ? prod.id : null; patch.supplierId = prod ? prod.supplierId || null : null;
  }
  ctx.store.update(COL, p.id, patch);
  toast('עודכן', { kind: 'ok' });
}
function sharePost(ctx, p) {
  const k = KINDS[p.kind] || KINDS.note;
  const head = `${k.emoji} ${p.kind === 'note' ? '' : k.label + ' · '}${p.by || ''}`;
  ui.shareText(`${head}\n${p.text || ''}\n\n— מלוח הצוות, ${ctx.CONFIG.BAKERY}`, k.label);
}
function handoffText(v, shiftName) {
  const parts = HANDOFF_FIELDS.filter(f => lines(v[f.key])).map(f => `${f.emoji} ${f.label}:\n${lines(v[f.key])}`);
  return (shiftName ? `מסירת משמרת ${shiftName}\n` : '') + parts.join('\n\n');
}
const missingText = (item, note) => `נגמר: ${lines(item)}${lines(note) ? '\n' + lines(note) : ''}`;

// ---------- little delights ----------
function pop(el) { el.classList.remove('bd-pop'); void el.offsetWidth; el.classList.add('bd-pop'); }
function burst(x, y, n = 18) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  ensureCss();
  const wrap = h('div', { class: 'm-board bd-burst', 'aria-hidden': 'true', style: { left: x + 'px', top: y + 'px' } });
  const em = ['🌟', '✨', '🥐', '⭐', '🥖', '💛'];
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * 2 * i) / n + Math.random() * .5, d = 60 + Math.random() * 90;
    const sp = h('span', { style: { animationDelay: (Math.random() * 80) + 'ms' } }, em[i % em.length]);
    sp.style.setProperty('--dx', Math.cos(a) * d + 'px');
    sp.style.setProperty('--dy', (Math.sin(a) * d - 40) + 'px');
    sp.style.setProperty('--r', (Math.random() * 360 - 180) + 'deg');
    wrap.appendChild(sp);
  }
  document.body.appendChild(wrap);
  setTimeout(() => wrap.remove(), 1300);
}
function grow(ta) { ta.style.height = 'auto'; const want = ta.scrollHeight + 2; ta.style.height = Math.min(want, 280) + 'px'; ta.style.overflowY = want > 280 ? 'auto' : 'hidden'; }

// ---------- one post ----------
function postCard(ctx, p, { unread = false, isNew = false, inWidget = false } = {}) {
  const m = ctx.me();
  const k = KINDS[p.kind] || KINDS.note;
  const kind = KINDS[p.kind] ? p.kind : 'note';
  const mine = p.byId === m.id;
  const acks = ackers(p);
  const ackedByMe = acks.includes(m.id);
  const canDel = mine || ctx.isManager();
  const cls = ['card', 'bd-post', 'k-' + kind];
  if (p.pinned && !inWidget) cls.push('pinned');
  if (unread) cls.push('unread');
  if (isNew) cls.push('bd-new');
  if (kind === 'urgent' && !mine && !ackedByMe) cls.push('needs-ack');
  if (kind === 'missing' && p.handled) cls.push('handled');

  const head = h('div', { class: 'bd-head' },
    whoAvatar(ctx, p),
    h('div', { class: 'bd-who' },
      h('div', { class: 'bd-name' }, p.by || 'מישהו מהצוות', mine ? h('span', { class: 'bd-me' }, ' (אני)') : null),
      h('div', { class: 'bd-meta' },
        kind !== 'note' ? h('span', { class: 'pill ' + k.pill }, `${k.emoji} ${k.short}`) : null,
        p.kind === 'handoff' && p.shiftName ? h('span', { class: 'bd-shiftname' }, p.shiftName) : null,
        h('time', { class: 'bd-time', title: fmtDateTime(ts(p)), datetime: p.at || '' }, relTime(ts(p))),
        p.editedAt ? h('span', { class: 'bd-edited' }, '· נערך') : null)),
    unread ? h('span', { class: 'bd-dot', title: 'חדש' }) : null,
    p.pinned && !inWidget ? h('span', { class: 'bd-pin', title: 'נעוץ' }, '📌') : null,
    inWidget ? null : h('button', { class: 'icon-btn bd-more', 'aria-label': 'אפשרויות', onClick: () => postMenu(ctx, p, { mine, canDel }) }, '⋯'));

  let body;
  if (kind === 'handoff') body = handoffBody(ctx, p);
  else if (kind === 'missing') body = missingBody(ctx, p);
  else body = textBody(ctx, p, inWidget);

  const stack = acks.length ? h('button', { class: 'bd-stack', 'aria-label': 'מי ראה', onClick: () => seenSheet(ctx, p) },
    acks.filter(id => ctx.store.get('employees', id)).slice(0, 5).map(id => empAvatar(ctx, id, true)),
    h('span', { class: 'bd-stack-txt' }, (mine ? 'ראו: ' : '') + ackNames(ctx, acks))) : null;
  const foot = h('div', { class: 'bd-foot' },
    mine
      ? (stack || (kind === 'missing' ? null : h('button', { class: 'bd-stack bd-stack-empty', onClick: () => seenSheet(ctx, p) }, '👀 עוד לא ראו')))
      : kind === 'missing' ? stack : h('button', {
        class: 'bd-ack' + (ackedByMe ? ' on' : ''), 'aria-pressed': ackedByMe ? 'true' : 'false',
        onClick: e => toggleAck(ctx, p, e),
      }, ackLabel(kind, ackedByMe, p.to === m.id)),
    mine || kind === 'missing' ? null : stack);

  return h('article', { class: cls.join(' '), dataset: { id: p.id } }, head, body, foot.childNodes.length ? foot : null);
}
function ackLabel(kind, on, toMe) {
  if (kind === 'handoff') return on ? '✓ קיבלתי' : 'קיבלתי 👍';
  if (kind === 'praise') return toMe ? (on ? '✓ תודה 💛' : 'תודה 💛') : (on ? '✓ פירגנתי' : '👏 גם אני');
  return on ? '✓ ראיתי' : 'ראיתי 👍';
}
function ackNames(ctx, acks) {
  const names = acks.map(id => firstName(ctx.empName(id))).filter(n => n && n !== '—');
  if (!names.length) return '';
  return names.length <= 2 ? names.join(', ') : `${names.slice(0, 2).join(', ')} +${names.length - 2}`;
}
function textBody(ctx, p, clampAlways) {
  const text = String(p.text || '');
  const long = text.length > 240 || text.split('\n').length > 6;
  const open = expanded.has(p.id);
  const wrap = h('div', { class: 'bd-body' });
  if (p.kind === 'praise' && p.to) {
    const e = ctx.store.get('employees', p.to);
    wrap.appendChild(h('div', { class: 'bd-praise-to' }, empAvatar(ctx, p.to), h('span', 'כל הכבוד ל', h('b', e ? e.name : (p.toName || '')), '!'), h('span', { class: 'bd-tw', 'aria-hidden': 'true' }, '✨')));
  }
  // a praise posted with only a name gets an automatic line; the header already says it
  const autoPraise = p.kind === 'praise' && p.to && /^כל הכבוד ל.+! 🌟$/.test(text.trim());
  if (text && !autoPraise) {
    const t = h('div', { class: 'bd-text' + (long && (!open || clampAlways) ? ' clamp' : '') }, text);
    wrap.appendChild(t);
    if (long && !clampAlways) wrap.appendChild(h('button', { class: 'bd-more-txt', onClick: e => { const nowOpen = t.classList.toggle('clamp') === false; nowOpen ? expanded.add(p.id) : expanded.delete(p.id); e.currentTarget.textContent = nowOpen ? 'פחות' : 'להמשך קריאה…'; } }, open ? 'פחות' : 'להמשך קריאה…'));
  }
  return wrap;
}
function handoffBody(ctx, p) {
  const secs = HANDOFF_FIELDS.filter(f => lines(p[f.key]));
  if (!secs.length) return h('div', { class: 'bd-body' }, h('div', { class: 'bd-text' }, p.text || ''));
  return h('div', { class: 'bd-body bd-hand' }, secs.map(f => h('div', { class: 'bd-hsec s-' + f.key },
    h('div', { class: 'bd-hlab' }, h('span', { class: 'bd-hemo' }, f.emoji), f.label),
    h('div', { class: 'bd-htxt' }, lines(p[f.key])),
    f.key === 'missing' ? handoffOrderAct(ctx, p) : null)));
}
// the "what's missing" line of a handoff goes to the order list in one tap (by whoever reads it first)
function handoffOrderAct(ctx, p) {
  const o = orders(ctx);
  const items = splitList(p.missing);
  if (!o || !items.length) return null;
  if (p.missingOrderedAt) return h('div', { class: 'bd-hact' }, h('span', { class: 'pill ok' }, `✓ ברשימת ההזמנות · ${firstName(p.missingOrderedBy)}`));
  // posted as "נגמר" items from this handoff and all of them already handled
  const kids = ctx.store.list(COL).filter(x => x.fromHandoff === p.id);
  if (kids.length && kids.every(x => x.handled)) return h('div', { class: 'bd-hact' }, h('span', { class: 'pill ok' }, '✓ טופל ברשימת החסרים'));
  return h('div', { class: 'bd-hact' }, h('button', { class: 'btn gold sm', type: 'button', onClick: () => orderHandoffMissing(ctx, p, items) },
    items.length === 1 ? '🧺 להוסיף להזמנה' : `🧺 להוסיף ${items.length} להזמנה`));
}
function orderHandoffMissing(ctx, p, items) {
  const o = orders(ctx); if (!o) return;
  const m = ctx.me();
  const open = openMissing(ctx);
  let n = 0;
  for (const it of items) {
    const q = splitQty(ctx, it);
    const name = q.rest || it;
    const prod = findProduct(ctx, name);
    try {
      if (o.addToCart(ctx, { name: prod ? prod.name : name, productId: prod ? prod.id : undefined, qty: q.qty || undefined, unit: q.unit || (prod && prod.unit) || '', supplierId: prod ? prod.supplierId || undefined : undefined, via: 'board' }, { silent: true })) n++;
    } catch (e) { console.error(e); }
    // the same item posted as "נגמר" is now taken care of too
    for (const mp of open) if (!mp.handled && (norm(mp.item) === norm(name) || norm(mp.item) === norm(it) || (prod && mp.productId === prod.id))) ctx.store.update(COL, mp.id, { handled: true, handledBy: m.name, handledById: m.id, handledAt: new Date().toISOString() });
  }
  if (!n) { toast('לא הצלחתי להוסיף להזמנה', { kind: 'warn' }); return; }
  ctx.store.update(COL, p.id, { missingOrderedAt: new Date().toISOString(), missingOrderedBy: m.name });
  haptic(16);
  toast(n === 1 ? 'נוסף לרשימת ההזמנות 🧺' : `${n} פריטים נוספו לרשימת ההזמנות 🧺`, { kind: 'ok', action: 'לרשימה', onAction: () => ctx.nav('orders') });
}
function missingBody(ctx, p) {
  const prod = p.productId ? ctx.store.get('products', p.productId) : null;
  const o = orders(ctx);
  const item = p.item || String(p.text || '').replace(/^נגמר:\s*/, '').split('\n')[0];
  let act;
  if (p.handled) {
    act = h('div', { class: 'bd-handled' },
      h('span', { class: 'pill ok' }, `✓ ${o ? 'בהזמנה' : 'טופל'} · ${firstName(p.handledBy)}`),
      p.handledAt ? h('span', { class: 'bd-time' }, relTime(p.handledAt)) : null,
      h('button', { class: 'bd-undo', onClick: () => unHandle(ctx, p), 'aria-label': 'ביטול סימון' }, '↺ ביטול'));
  } else {
    act = h('div', { class: 'bd-miss-acts' },
      o ? h('button', { class: 'btn gold sm', onClick: () => markHandled(ctx, p, true) }, '🧺 להוסיף להזמנה') : null,
      h('button', { class: 'btn ghost sm', onClick: () => markHandled(ctx, p, false) }, o ? 'הוספתי להזמנה ✓' : 'טופל ✓'));
  }
  return h('div', { class: 'bd-body' },
    h('div', { class: 'bd-miss' },
      h('span', { class: 'bd-miss-emo' }, (prod && prod.emoji) || '📦'),
      h('div', { class: 'bd-miss-main' },
        h('div', { class: 'bd-miss-item' }, h('span', { class: 'bd-miss-pre' }, 'נגמר: '), item),
        p.note ? h('div', { class: 'bd-miss-note' }, p.note) : null)),
    act);
}

function postMenu(ctx, p, { mine, canDel }) {
  let dlg;
  const item = (emoji, label, fn, cls = '') => h('button', { class: 'bd-menu-item ' + cls, onClick: () => { dlg.close(); fn(); } }, h('span', { class: 'bd-menu-emo' }, emoji), label);
  dlg = modal({
    title: (KINDS[p.kind] || KINDS.note).label + ' · ' + (p.by || ''),
    body: h('div', { class: 'm-board bd-menu' },
      ctx.isManager() ? item('📌', p.pinned ? 'לבטל נעיצה' : 'לנעוץ בראש הלוח', () => togglePin(ctx, p)) : null,
      item('👀', 'מי ראה', () => seenSheet(ctx, p)),
      mine && p.byId !== 'system' ? item('✏️', 'עריכה', () => editPost(ctx, p)) : null,
      item('📤', 'לשתף בווצאפ', () => sharePost(ctx, p)),
      canDel ? item('🗑️', 'מחיקה', () => deletePost(ctx, p), 'danger') : null),
  });
}
function seenSheet(ctx, p) {
  const acks = ackers(p);
  const seen = new Set(acks);
  const others = ctx.employees().filter(e => e.id !== p.byId && !seen.has(e.id));
  const what = p.kind === 'urgent' ? 'הודעה דחופה 🚨' : p.kind === 'handoff' ? 'מסירת משמרת 🔄' : 'הודעה';
  const excerpt = String(p.text || '').slice(0, 300);
  const remind = e => ui.openWhatsApp(e.phone, `היי ${firstName(e.name)}, יש ${what} בלוח הצוות:\n${excerpt}\n\nכשקראת - ללחוץ "ראיתי" באפליקציה 🙏`);
  const canRemind = ctx.isManager() || p.byId === ctx.me().id;
  const remindAll = () => ui.shareText(`יש ${what} בלוח הצוות (${p.by || ''}):\n${excerpt}\n\nמי שעוד לא ראה - להיכנס לאפליקציה וללחוץ "ראיתי" 🙏\nעוד לא ראו: ${others.map(e => firstName(e.name)).join(', ')}`, 'תזכורת');
  modal({
    title: 'מי ראה 👀',
    body: h('div', { class: 'm-board bd-seen' },
      acks.length ? h('div', { class: 'list' }, acks.map(id => {
        const e = ctx.store.get('employees', id);
        return h('div', { class: 'li' }, empAvatar(ctx, id), h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, e ? e.name : 'מישהו שכבר לא בצוות')), h('span', { class: 'pill ok' }, '✓ ראה/תה'));
      })) : h('p', { class: 'muted bd-seen-none' }, 'עוד אף אחד לא סימן "ראיתי".'),
      others.length ? [
        h('div', { class: 'bd-seen-sub' }, `עוד לא ראו (${others.length})`),
        h('div', { class: 'list' }, others.map(e => h('div', { class: 'li' }, avatar(e.name, e.color),
          h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, e.name), e.jobs && e.jobs.length ? h('div', { class: 'li-sub' }, e.jobs.join(' · ')) : null),
          e.phone && canRemind ? h('button', { class: 'btn wa sm', onClick: () => remind(e) }, 'להזכיר') : null))),
        canRemind ? h('button', { class: 'btn wa block bd-remind-all', onClick: remindAll }, '📣 תזכורת לקבוצת הווצאפ') : null,
      ] : h('p', { class: 'muted bd-seen-none' }, 'כל הצוות ראה 🙌')),
  });
}

// ---------- composer ----------
function createComposer(ctx, { onPosted } = {}) {
  const m = ctx.me();
  const load = () => { try { return JSON.parse(localStorage.getItem(draftKey(m.id)) || '{}'); } catch { return {}; } };
  const d = Object.assign({ kind: 'note', text: '', done: '', missing: '', todo: '', issues: '', item: '', note: '', to: '', productId: '', addOrder: true }, load());
  if (!KINDS[d.kind]) d.kind = 'note';
  let saveT;
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(draftKey(m.id), JSON.stringify(d)); } catch {} }, 250); };

  const kindsEl = h('div', { class: 'bd-kinds', role: 'tablist', 'aria-label': 'סוג הודעה' });
  const bodyEl = h('div', { class: 'bd-cbody' });
  const postBtn = h('button', { class: 'btn primary bd-post-btn', onClick: () => submit() });
  const clearBtn = h('button', { class: 'bd-clear', onClick: () => { resetKind(d.kind); paint(); focus(); } }, 'ניקוי');
  const el = h('div', { class: 'card bd-composer' },
    h('div', { class: 'bd-chead' }, avatar(m.name, m.color), kindsEl),
    bodyEl,
    h('div', { class: 'bd-cfoot' }, clearBtn, h('span', { class: 'grow' }), postBtn));

  const hasDraft = () => d.kind === 'handoff' ? HANDOFF_FIELDS.some(f => lines(d[f.key])) : d.kind === 'missing' ? !!lines(d.item) : !!lines(d.text) || (d.kind === 'praise' && !!d.to);
  const resetKind = k => {
    if (k === 'handoff') HANDOFF_FIELDS.forEach(f => { d[f.key] = ''; });
    else if (k === 'missing') { d.item = ''; d.note = ''; d.productId = ''; }
    else { d.text = ''; d.to = ''; }
    save();
  };
  const sync = () => { postBtn.disabled = !hasDraft(); clearBtn.hidden = !hasDraft(); el.className = 'card bd-composer ck-' + d.kind; };

  const ta = (key, ph, rows = 2) => {
    const t = h('textarea', { class: 'bd-ta', rows, placeholder: ph, dataset: { key },
      onInput: e => { d[key] = e.target.value; grow(e.target); save(); sync(); },
      onKeydown: e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } } });
    t.value = d[key] || '';
    requestAnimationFrame(() => grow(t));
    return t;
  };

  function paintKinds() {
    mount(kindsEl, KIND_ORDER.map(k => h('button', {
      class: 'bd-kind kk-' + k + (d.kind === k ? ' on' : ''), role: 'tab', 'aria-selected': d.kind === k ? 'true' : 'false',
      onClick: () => { if (d.kind !== k) { d.kind = k; save(); paint(); focus(); } },
    }, h('span', { class: 'bd-kind-emo' }, KINDS[k].emoji), KINDS[k].label)));
    requestAnimationFrame(() => {
      const on = kindsEl.querySelector('.bd-kind.on');
      if (!on) return;
      const kr = kindsEl.getBoundingClientRect(), r = on.getBoundingClientRect();
      if (r.left < kr.left + 8 || r.right > kr.right - 8) kindsEl.scrollBy({ left: (r.left + r.width / 2) - (kr.left + kr.width / 2), behavior: 'smooth' });
    });
  }

  function paintBody() {
    const k = d.kind;
    if (k === 'handoff') {
      const cur = myShiftNow(ctx) || (shiftsNow(ctx) || [])[0];
      d.shiftName = cur ? cur.shift.name : '';
      const sugg = [...new Set(openMissing(ctx, 2).map(p => p.item).filter(Boolean))].slice(0, 8);
      mount(bodyEl,
        h('div', { class: 'bd-hintline' }, h('b', cur ? `מסירת משמרת ${cur.shift.name}` : 'מסירת משמרת'), ' · חצי דקה, והמשמרת הבאה יודעת הכול'),
        HANDOFF_FIELDS.map(f => h('label', { class: 'bd-hfield s-' + f.key },
          h('span', { class: 'bd-hflab' }, h('span', { class: 'bd-hemo' }, f.emoji), f.label),
          ta(f.key, f.ph, 1),
          f.key === 'missing' && sugg.length ? h('div', { class: 'bd-sugg' }, h('span', { class: 'bd-sugg-lab' }, 'מהלוח:'), sugg.map(s => h('button', {
            type: 'button', class: 'chip bd-schip', onClick: e => {
              e.preventDefault();
              const t = bodyEl.querySelector('textarea[data-key="missing"]');
              const cur = lines(d.missing); const parts = cur ? cur.split(/\s*,\s*/) : [];
              if (!parts.includes(s)) { d.missing = cur ? `${cur}, ${s}` : s; t.value = d.missing; grow(t); save(); sync(); }
              e.currentTarget.classList.add('on');
            },
          }, s))) : null)));
    } else if (k === 'missing') {
      const o = orders(ctx);
      const item = h('input', { class: 'bd-item', type: 'text', placeholder: 'מה נגמר? למשל: ביצים', autocomplete: 'off', enterkeyhint: 'send',
        onInput: e => { d.item = e.target.value; const p = d.productId && ctx.store.get('products', d.productId); if (!p || p.name !== d.item.trim()) d.productId = ''; save(); sync(); paintSugg(); },
        onKeydown: e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } } });
      item.value = d.item;
      const note = h('input', { class: 'bd-note', type: 'text', placeholder: 'כמה? הערה? (לא חובה)', autocomplete: 'off', enterkeyhint: 'send',
        onInput: e => { d.note = e.target.value; save(); }, onKeydown: e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } } });
      note.value = d.note;
      const suggEl = h('div', { class: 'bd-sugg' });
      const paintSugg = () => {
        const q = lines(d.item).toLowerCase();
        const prods = ctx.store.list('products');
        let list;
        if (q) list = prods.filter(p => String(p.name || '').toLowerCase().includes(q) && p.name !== d.item.trim())
          .sort((a, b) => (!String(a.name).toLowerCase().startsWith(q)) - (!String(b.name).toLowerCase().startsWith(q)) || String(a.name).length - String(b.name).length).slice(0, 8).map(p => ({ name: p.name, emoji: p.emoji, id: p.id }));
        else {
          // smart default: what usually runs out, then the catalog
          const freq = {};
          for (const p of posts(ctx)) if (p.kind === 'missing' && p.item && ts(p) > Date.now() - 45 * DAY) freq[p.item] = (freq[p.item] || 0) + 1;
          const top = Object.keys(freq).sort((a, b) => freq[b] - freq[a]).slice(0, 4).map(n => { const pr = prods.find(x => x.name === n); return { name: n, emoji: pr && pr.emoji, id: pr && pr.id }; });
          const rest = prods.filter(p => !freq[p.name]).slice(0, 6 - top.length).map(p => ({ name: p.name, emoji: p.emoji, id: p.id }));
          list = [...top, ...rest];
        }
        mount(suggEl, list.length ? list.map(s => h('button', {
          type: 'button', class: 'chip bd-schip', onClick: () => {
            d.item = s.name; d.productId = s.id || ''; item.value = s.name; save(); sync(); paintSugg();
            note.focus();
          },
        }, s.emoji ? h('span', s.emoji) : null, s.name)) : null);
      };
      paintSugg();
      mount(bodyEl,
        h('div', { class: 'bd-miss-in' }, h('span', { class: 'bd-miss-emo' }, '📦'), item),
        suggEl,
        note,
        o ? h('button', { type: 'button', class: 'bd-toggle' + (d.addOrder ? ' on' : ''), 'aria-pressed': d.addOrder ? 'true' : 'false',
          onClick: e => { d.addOrder = !d.addOrder; save(); e.currentTarget.classList.toggle('on', d.addOrder); e.currentTarget.setAttribute('aria-pressed', String(d.addOrder)); } },
        h('span', { class: 'bd-tbox' }, '✓'), 'גם להוסיף לרשימת ההזמנות 🧺') : null);
    } else {
      const parts = [];
      if (k === 'praise') {
        const team = ctx.employees().filter(e => e.id !== m.id);
        if (team.length) parts.push(h('div', { class: 'bd-to' }, h('span', { class: 'bd-sugg-lab' }, 'למי?'), h('div', { class: 'bd-to-list' }, team.map(e => h('button', {
          type: 'button', class: 'bd-to-btn' + (d.to === e.id ? ' on' : ''), onClick: ev => {
            d.to = d.to === e.id ? '' : e.id; save(); sync();
            for (const b of bodyEl.querySelectorAll('.bd-to-btn')) b.classList.toggle('on', b === ev.currentTarget && !!d.to);
          },
        }, avatar(e.name, e.color), h('span', firstName(e.name)))))));
      }
      parts.push(ta('text', KINDS[k].ph, 2));
      if (k === 'urgent') parts.push(h('div', { class: 'bd-hintline bad' }, 'יקפוץ לכולם בראש דף הבית עד שיסמנו "ראיתי"'));
      mount(bodyEl, parts);
    }
    postBtn.textContent = KINDS[k].btn;
    sync();
  }
  function paint() { paintKinds(); paintBody(); }
  function focus() {
    const f = bodyEl.querySelector('input.bd-item, textarea');
    if (f) f.focus({ preventScroll: true });
  }

  function submit() {
    if (!hasDraft()) { focus(); return; }
    const k = d.kind, me = ctx.me();
    let doc;
    if (k === 'handoff') {
      const v = {}; HANDOFF_FIELDS.forEach(f => { v[f.key] = lines(d[f.key]); });
      doc = newPost(ctx, { kind: 'handoff', ...v, shiftName: d.shiftName || '', text: handoffText(v, d.shiftName) });
      // the "what's missing" line can become real missing items (one tap, nothing typed twice)
      const open = new Set(openMissing(ctx).map(p => norm(p.item)));
      const items = splitList(v.missing).filter(x => !open.has(norm(x)));
      if (items.length) toast('המסירה פורסמה 🙌', { kind: 'ok', ms: 7000, action: items.length === 1 ? `לרשום "${items[0]}" כחסר 📦` : `לרשום ${items.length} חסרים 📦`, onAction: () => {
        for (const it of items) {
          // "2 ארגזים עגבניות" -> item "עגבניות", note "2 ארגזים" (the amount travels to the order list)
          const q = splitQty(ctx, it), name = q.rest || it, note = q.rest ? lines(it.replace(q.rest, '')) : '';
          const pr = findProduct(ctx, name);
          newPost(ctx, { kind: 'missing', item: pr ? pr.name : name, note, productId: pr ? pr.id : null, supplierId: pr ? pr.supplierId || null : null, text: missingText(pr ? pr.name : name, note), handled: false, fromHandoff: doc.id });
        }
        toast(items.length === 1 ? 'נרשם ברשימת החסרים 📦' : `${items.length} פריטים נרשמו כחסרים 📦`, { kind: 'ok' });
      } });
      else toast('המסירה פורסמה 🙌 משמרת טובה!', { kind: 'ok' });
    } else if (k === 'missing') {
      const prod = (d.productId && ctx.store.get('products', d.productId)) || findProduct(ctx, d.item);
      const item = lines(prod && norm(prod.name) === norm(d.item) ? prod.name : d.item);
      const dup = openMissing(ctx).find(p => norm(p.item) === norm(item));
      if (dup) {
        // already on the board: don't post it twice, just refresh the note
        if (lines(d.note) && lines(d.note) !== lines(dup.note)) ctx.store.update(COL, dup.id, { note: lines(d.note), text: missingText(dup.item, d.note) });
        doc = ctx.store.get(COL, dup.id);
        if (d.addOrder && orders(ctx)) markHandled(ctx, doc, true);
        else toast(`${item} כבר ברשימת החסרים (${firstName(dup.by)}) 👍`, { kind: 'ok' });
      } else {
        doc = newPost(ctx, { kind: 'missing', item, note: lines(d.note), productId: prod ? prod.id : null, supplierId: prod ? prod.supplierId || null : null, text: missingText(item, d.note), handled: false });
        if (d.addOrder && orders(ctx)) markHandled(ctx, doc, true);
        else toast(`נרשם: ${item}. עוד משהו?`, { kind: 'ok' });
      }
    } else {
      const to = k === 'praise' && d.to ? ctx.store.get('employees', d.to) : null;
      let text = lines(d.text);
      if (k === 'praise' && !text && to) text = `כל הכבוד ל${to.name}! 🌟`;
      doc = newPost(ctx, { kind: k, text, to: to ? to.id : null, toName: to ? to.name : null });
      if (k === 'urgent') toast('נשלח לכולם 🚨', { kind: 'warn', action: 'גם לווצאפ', ms: 6000, onAction: () => ui.shareText(`🚨 דחוף - ${me.name}:\n${text}`, 'דחוף') });
      else if (k === 'praise') { const r = postBtn.getBoundingClientRect(); burst(r.left + r.width / 2, r.top, 22); toast('איזה פרגון 💛', { kind: 'ok' }); }
      else toast('פורסם בלוח ✓', { kind: 'ok' });
    }
    haptic(16);
    resetKind(k);
    if (k === 'handoff' || k === 'urgent' || k === 'praise') d.kind = 'note';
    save();
    if (document.activeElement && el.contains(document.activeElement)) document.activeElement.blur();
    paint();
    if (k === 'missing') focus();
    onPosted && onPosted(doc);
  }

  paint();
  return {
    el, focus, paint,
    setKind(k, doFocus = true) { if (KINDS[k]) { d.kind = k; save(); paint(); } if (doFocus) setTimeout(focus, 60); },
  };
}

// ---------- shift strip ----------
function shiftStrip(ctx) {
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

// ---------- feed ----------
// grouped by work day: the night shift until 05:00 still belongs to the evening before
function dayLabel(t) {
  const iso = ui.isoDate(new Date(t - 5 * 3600000)), today = workDay();
  if (iso === today) return 'היום';
  if (iso === addDays(today, -1)) return 'אתמול';
  return `יום ${DAYS[ui.dayOfWeek(iso)]} · ${ui.fmtDate(iso)}`;
}
function matches(ctx, p, f) {
  const m = ctx.me();
  if (f === 'all') return true;
  if (f === 'handoff') return p.kind === 'handoff';
  if (f === 'urgent') return p.kind === 'urgent';
  if (f === 'missing') return p.kind === 'missing';
  if (f === 'mine') return p.byId === m.id || p.to === m.id;
  return true;
}
function counts(ctx, list) {
  const m = ctx.me(), day = Date.now() - DAY;
  return {
    urgent: list.filter(p => p.kind === 'urgent' && p.byId !== m.id && ts(p) > day && !ackers(p).includes(m.id)).length,
    missing: list.filter(p => p.kind === 'missing' && !p.handled).length,
  };
}

function render(root, ctx) {
  ensureCss();
  const m = ctx.me();
  root.classList.add('m-board');
  const prevSeen = getSeen(m.id);
  markSeen(m.id);
  const rendered = new Set(); let firstPaint = true;

  const param = ctx.params[0];
  // a deep link picks the filter; a plain visit always opens the whole board (no "where did everything go?")
  filter = ['handoffs', 'urgent', 'missing', 'mine', 'all'].includes(param) ? (param === 'handoffs' ? 'handoff' : param) : 'all';
  shown = PAGE;

  const stripEl = h('div', { class: 'bd-strip-wrap' });
  const composer = createComposer(ctx, { onPosted: () => { if (filter !== 'all' && filter !== 'mine') { filter = 'all'; } paintFeed(); } });
  const filtersEl = h('div', { class: 'bd-filters', role: 'tablist' });
  const feedEl = h('div', { class: 'bd-feed', 'aria-live': 'polite' });
  const fab = h('button', { class: 'fab bd-fab', 'aria-label': 'הודעה חדשה', hidden: true, onClick: () => {
    composer.el.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(composer.focus, 350);
  } }, '✍️');
  mount(root, stripEl, composer.el, filtersEl, feedEl, fab);

  if (param === 'handoff' || param === 'new' || param === 'compose-missing') {
    composer.setKind(param === 'handoff' ? 'handoff' : param === 'compose-missing' ? 'missing' : 'note', true);
  }
  if (param) history.replaceState(null, '', '#/board');

  function paintFilters(list) {
    const c = counts(ctx, list);
    mount(filtersEl, FILTERS.map(f => {
      const n = f.id === 'urgent' ? c.urgent : f.id === 'missing' ? c.missing : 0;
      return h('button', {
        class: 'chip bd-fchip' + (filter === f.id ? ' on' : ''), role: 'tab', 'aria-selected': filter === f.id ? 'true' : 'false',
        onClick: () => { filter = f.id; shown = PAGE; paintFeed(); feedEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); },
      }, f.label, n ? h('span', { class: 'bd-fcount' + (f.id === 'urgent' ? ' bad' : '') }, n) : null);
    }));
  }

  function toComposer(k) { composer.setKind(k); composer.el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  function emptyFor(f) {
    if (f === 'handoff') return empty('🔄', 'עוד לא היו מסירות. בסוף המשמרת: חצי דקה, ומי שבא אחרייך יודע הכול.', h('button', { class: 'btn primary', onClick: () => { composer.setKind('handoff'); composer.el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, '🔄 למסור משמרת'));
    if (f === 'urgent') return empty('😌', 'אין שום דבר דחוף. ככה אנחנו אוהבים.');
    if (f === 'missing') return empty('🙌', 'לא חסר כלום. איזה כיף!', h('button', { class: 'btn ghost', onClick: () => { composer.setKind('missing'); composer.el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, '📦 משהו נגמר?'));
    if (f === 'mine') return empty('✍️', 'עוד לא כתבת כלום בלוח. מה שלומך היום?', h('button', { class: 'btn ghost', onClick: () => toComposer('note') }, 'לכתוב משהו'));
    return empty('🥐', 'הלוח עוד ריק. כתבו את ההודעה הראשונה - למשל מה כבר נאפה הבוקר.', h('button', { class: 'btn primary', onClick: () => toComposer('note') }, '✍️ לכתוב ללוח'));
  }

  function paintFeed() {
    if (!root.isConnected) return;
    const all = posts(ctx).sort(byNewest);
    paintFilters(all);
    mount(stripEl, shiftStrip(ctx));
    let list = all.filter(p => matches(ctx, p, filter));
    if (filter === 'missing') list.sort((a, b) => (!!a.handled - !!b.handled) || byNewest(a, b));
    const pinned = list.filter(p => p.pinned);
    const rest = list.filter(p => !p.pinned);
    const unread = p => p.byId !== m.id && ts(p) > prevSeen && ts(p) > Date.now() - 3 * DAY;
    const card = p => { const c = postCard(ctx, p, { unread: unread(p), isNew: !firstPaint && !rendered.has(p.id) }); rendered.add(p.id); return c; };
    const out = [];
    if (!list.length) out.push(emptyFor(filter));
    if (pinned.length) out.push(h('div', { class: 'bd-group' }, h('div', { class: 'bd-day' }, h('span', '📌 נעוץ')), pinned.map(card)));
    let lastDay = null, group = null;
    for (const p of rest.slice(0, shown)) {
      const lab = filter === 'missing' && p.handled ? 'טופלו' : dayLabel(ts(p));
      if (lab !== lastDay) { lastDay = lab; group = h('div', { class: 'bd-group' }, h('div', { class: 'bd-day' }, h('span', lab))); out.push(group); }
      group.appendChild(card(p));
    }
    if (rest.length > shown) out.push(h('button', { class: 'btn ghost block bd-moreposts', onClick: () => { shown += PAGE; paintFeed(); } }, `להציג עוד (${rest.length - shown})`));
    else if (rest.length > 6) out.push(h('div', { class: 'bd-end' }, '🥖 זה הכול. משמרת טובה!'));
    const y = window.scrollY;
    mount(feedEl, out);
    window.scrollTo(0, y);
    firstPaint = false;
    if (onBoard() && !document.hidden) markSeen(m.id);
  }

  const off = ctx.store.on([COL, 'employees', 'products', 'assign', 'shiftTypes'], paintFeed);
  paintFeed();
  const tick = setInterval(paintFeed, 60000);
  const onVis = () => { if (!document.hidden) paintFeed(); };
  document.addEventListener('visibilitychange', onVis);
  let io = null;
  if ('IntersectionObserver' in window) {
    io = new IntersectionObserver(([e]) => { fab.hidden = e.isIntersecting; }, { threshold: 0 });
    io.observe(composer.el);
  }
  return () => {
    off(); clearInterval(tick); document.removeEventListener('visibilitychange', onVis);
    io && io.disconnect();
    markSeen(m.id);
  };
}

// ---------- home widgets ----------
function widgets(ctx) {
  const m = ctx.me(); if (!m) return [];
  ensureCss();
  const all = posts(ctx).sort(byNewest);
  const out = [];
  const now = Date.now();

  // (a) urgent, not acknowledged by me, last 24h
  const urgent = all.filter(p => p.kind === 'urgent' && p.byId !== m.id && ts(p) > now - DAY && !ackers(p).includes(m.id));
  if (urgent.length) {
    out.push({ order: 6, el: h('div', { class: 'card alert m-board bd-w bd-w-urgent' },
      h('div', { class: 'card-head' }, h('span', { class: 'bd-w-emo bd-siren' }, '🚨'), h('h3', urgent.length > 1 ? `${urgent.length} הודעות דחופות` : 'הודעה דחופה'),
        h('button', { class: 'btn ghost sm', onClick: () => ctx.nav('board/urgent') }, 'ללוח')),
      urgent.slice(0, 3).map(p => h('div', { class: 'bd-w-row' },
        whoAvatar(ctx, p, true),
        h('div', { class: 'bd-w-main' },
          h('div', { class: 'bd-w-meta' }, h('b', p.by || ''), ' · ', relTime(ts(p))),
          h('div', { class: 'bd-text clamp3' }, p.text || '')),
        h('button', { class: 'bd-ack', onClick: e => toggleAck(ctx, p, e) }, 'ראיתי 👍'))),
      urgent.length > 3 ? h('div', { class: 'muted' }, `ועוד ${urgent.length - 3} בלוח`) : null) });
  }

  // (b) the handoff written for me: since my shift started (minus a little), else last 12h
  const myShift = myShiftNow(ctx);
  const since = myShift ? myShift.start - 4 * 3600000 : now - 12 * 3600000;
  const hand = all.find(p => p.kind === 'handoff' && p.byId !== m.id && ts(p) >= since);
  if (hand) {
    const acked = ackers(hand).includes(m.id);
    out.push({ order: 12, el: h('div', { class: 'card framed m-board bd-w bd-w-hand' + (acked ? ' acked' : '') },
      h('div', { class: 'card-head' }, h('span', { class: 'bd-w-emo' }, '🔄'),
        h('div', { class: 'grow' },
          h('h3', 'מסירת משמרת', hand.shiftName ? h('span', { class: 'bd-w-sub' }, hand.shiftName) : null),
          h('div', { class: 'bd-w-by' }, whoAvatar(ctx, hand, true), h('span', { class: 'bd-w-byname' }, firstName(hand.by)), h('span', '·'), h('span', { class: 'num' }, fmtTime(ts(hand))), h('span', `(${relTime(ts(hand))})`)))),
      handoffBody(ctx, hand),
      h('div', { class: 'bd-foot' },
        h('button', { class: 'bd-ack' + (acked ? ' on' : ''), onClick: e => toggleAck(ctx, hand, e) }, acked ? '✓ קיבלתי' : 'קיבלתי 👍'),
        ackers(hand).length ? h('span', { class: 'bd-stack-txt' }, 'ראו: ' + ackNames(ctx, ackers(hand))) : null,
        h('span', { class: 'grow' }),
        h('button', { class: 'btn ghost sm', onClick: () => ctx.nav('board/handoffs') }, 'כל המסירות'))) });
  }

  // (c) open "missing" items
  const miss = all.filter(p => p.kind === 'missing' && !p.handled && ts(p) > now - 14 * DAY);
  if (miss.length) {
    const o = orders(ctx);
    out.push({ order: 35, el: h('div', { class: 'card m-board bd-w bd-w-miss' },
      h('div', { class: 'card-head' }, h('span', { class: 'bd-w-emo' }, '📦'),
        h('h3', 'נגמר במאפייה', h('span', { class: 'bd-w-sub2' }, ' · מחכה להזמנה')),
        h('span', { class: 'bd-w-big num' }, String(miss.length))),
      h('div', { class: 'bd-w-items' }, miss.slice(0, 8).map(p => h('span', { class: 'bd-w-item' }, p.item || p.text)), miss.length > 8 ? h('span', { class: 'bd-w-item more' }, `+${miss.length - 8}`) : null),
      h('div', { class: 'row wrap bd-w-acts' },
        o ? h('button', { class: 'btn gold sm', onClick: () => {
          miss.forEach(p => markHandled(ctx, p, true, { silent: miss.length > 1 }));
          if (miss.length > 1) toast(`${miss.length} פריטים עברו לרשימת ההזמנות 🧺`, { kind: 'ok', action: 'לרשימה', onAction: () => ctx.nav('orders') });
          haptic(20);
        } }, miss.length > 1 ? '🧺 הכול להזמנה' : '🧺 להזמנה') : null,
        h('button', { class: 'btn ghost sm', onClick: () => ctx.nav('board/missing') }, 'לרשימה'))) });
  }
  return out;
}

export default {
  id: 'board',
  title: 'לוח צוות',
  render,
  widgets,
  quick(ctx) { return [{ emoji: '🔄', label: 'מסירת משמרת', run: c => (c || ctx).nav('board/handoff') }]; },
  badge(ctx) {
    const m = ctx.me(); if (!m || onBoard()) return null;
    const seen = getSeen(m.id), lim = Date.now() - 3 * DAY;
    let n = 0;
    for (const p of posts(ctx)) { const t = ts(p); if (p.byId !== m.id && t > seen && t > lim) n++; }
    return n ? (n > 9 ? '9+' : n) : null;
  },
  // for other modules: ctx.module('board')?.post(ctx, {kind:'urgent', text:'...'})
  post(ctx, fields) { return newPost(ctx, fields || {}); },
  openComposer(ctx, kind = 'note') { ctx.nav(kind === 'handoff' ? 'board/handoff' : kind === 'missing' ? 'board/compose-missing' : 'board/new'); },
  unhandledMissing(ctx) { return posts(ctx).filter(p => p.kind === 'missing' && !p.handled); },
};

// ---------- styles (all scoped to .m-board) ----------
const CSS = `
.m-board .bd-strip{display:flex;flex-direction:column;gap:6px;padding:10px 12px;margin-bottom:10px;border-radius:14px;background:var(--card);border:1px solid var(--line);box-shadow:var(--shadow)}
.m-board .bd-strip-lab{font:800 12px/1 var(--sans);color:var(--ok);letter-spacing:.3px}
.m-board .bd-sh{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:14px}
.m-board .bd-sh-dot{width:10px;height:10px;border-radius:50%;flex:none}
.m-board .bd-sh-hrs{color:var(--muted);font-size:13px}
.m-board .bd-sh-emps{display:inline-flex}
.m-board .bd-sh-emps .avatar{margin-inline-start:-6px;box-shadow:0 0 0 2px var(--card)}
.m-board .bd-sh-emps .avatar:first-child{margin-inline-start:0}
.m-board .bd-sh-names{color:var(--brown-2);font-weight:600;font-size:13px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}
.m-board .bd-strip-next{font-size:13px;color:var(--brown-2);font-weight:600}

.m-board .bd-composer{padding:12px 12px 10px;border-width:1.5px;transition:border-color .2s,box-shadow .2s}
.m-board .bd-composer.ck-urgent{border-color:rgba(168,58,44,.55);box-shadow:0 0 0 3px rgba(168,58,44,.08),var(--shadow)}
.m-board .bd-composer.ck-handoff{border-color:rgba(63,106,117,.5)}
.m-board .bd-composer.ck-missing{border-color:rgba(180,102,26,.5)}
.m-board .bd-composer.ck-praise{border-color:rgba(184,145,58,.7);background:linear-gradient(160deg,rgba(210,171,85,.16),var(--card) 60%)}
.m-board .bd-chead{display:flex;align-items:center;gap:10px;margin-bottom:10px}
.m-board .bd-kinds{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;flex:1;min-width:0;padding:2px;margin:-2px;mask-image:linear-gradient(to left,#000 88%,transparent);-webkit-mask-image:linear-gradient(to left,#000 88%,transparent)}
.m-board .bd-kinds::-webkit-scrollbar{display:none}
.m-board .bd-kind{flex:none;display:inline-flex;align-items:center;gap:5px;min-height:40px;padding:0 12px;border-radius:999px;border:1.5px solid var(--line-2);background:var(--card);font:700 14px/1 var(--sans);color:var(--brown-2);transition:transform .12s,background .15s,color .15s,border-color .15s}
.m-board .bd-kind:active{transform:scale(.95)}
.m-board .bd-kind-emo{font-size:16px}
.m-board .bd-kind.on{background:var(--brown);border-color:var(--brown);color:#fdf7ea}
.m-board .bd-kind.kk-urgent.on{background:var(--bad);border-color:var(--bad);color:#fff}
.m-board .bd-kind.kk-handoff.on{background:var(--info);border-color:var(--info);color:#fff}
.m-board .bd-kind.kk-missing.on{background:var(--warn);border-color:var(--warn);color:#fff}
.m-board .bd-kind.kk-praise.on{background:linear-gradient(180deg,#d4ad55,#a07a2c);border-color:#a07a2c;color:#fff}
.m-board .bd-cbody{display:flex;flex-direction:column;gap:8px;animation:bdIn .2s ease}
.m-board .bd-ta{min-height:52px;resize:none;overflow:hidden;line-height:1.45;transition:height .08s}
.m-board .bd-hintline{font-size:13px;color:var(--muted)}
.m-board .bd-hact{margin-top:8px;display:flex;flex-wrap:wrap;gap:6px}
.m-board .bd-hintline b{color:var(--info)}
.m-board .bd-hintline.bad{color:var(--bad);font-weight:600}
.m-board .bd-hfield{display:flex;flex-direction:column;gap:4px}
.m-board .bd-hflab{display:flex;align-items:center;gap:6px;font:700 13px/1.2 var(--sans);color:var(--brown-2)}
.m-board .bd-hemo{font-size:15px}
.m-board .bd-hfield .bd-ta{min-height:46px}
.m-board .bd-sugg{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.m-board .bd-sugg:empty{display:none}
.m-board .bd-sugg-lab{font:700 12px/1 var(--sans);color:var(--muted)}
.m-board .bd-schip{min-height:40px;font-size:14px}
.m-board .btn.sm{min-height:40px}
.m-board .bd-miss-in{position:relative;display:flex;align-items:center}
.m-board .bd-miss-in .bd-miss-emo{position:absolute;inset-inline-start:12px;font-size:20px;pointer-events:none}
.m-board .bd-item{padding-inline-start:44px;font-size:17px;font-weight:600;min-height:50px}
.m-board .bd-toggle{display:flex;align-items:center;gap:10px;min-height:44px;font-weight:700;color:var(--brown-2);text-align:start}
.m-board .bd-tbox{width:26px;height:26px;border-radius:8px;border:2px solid var(--line-2);display:inline-flex;align-items:center;justify-content:center;color:transparent;font-size:15px;transition:.15s;flex:none}
.m-board .bd-toggle.on .bd-tbox{background:var(--ok);border-color:var(--ok);color:#fff}
.m-board .bd-to{display:flex;flex-direction:column;gap:6px}
.m-board .bd-to-list{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;padding:2px}
.m-board .bd-to-list::-webkit-scrollbar{display:none}
.m-board .bd-to-btn{flex:none;display:flex;flex-direction:column;align-items:center;gap:4px;min-width:58px;padding:6px 4px;border-radius:14px;border:1.5px solid transparent;font:600 12px/1.1 var(--sans);color:var(--brown-2);transition:.15s}
.m-board .bd-to-btn.on{border-color:var(--gold);background:rgba(210,171,85,.18);transform:translateY(-1px)}
.m-board .bd-to-btn.on .avatar{box-shadow:0 0 0 3px var(--gold)}
.m-board .bd-cfoot{display:flex;align-items:center;gap:10px;margin-top:10px}
.m-board .bd-clear{min-height:40px;padding:0 6px;color:var(--muted);font-weight:600;font-size:14px}
.m-board .bd-post-btn{min-width:150px}
.m-board .ck-urgent .bd-post-btn{background:var(--bad);border-color:var(--bad);color:#fff}
.m-board .ck-praise .bd-post-btn{background:linear-gradient(180deg,#c9a34c,#a07a2c);border-color:#9a7426;color:#fff}

.m-board .bd-filters{position:sticky;top:calc(var(--top-h) + env(safe-area-inset-top));z-index:6;display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;margin:6px -14px 4px;padding:8px 14px 10px;background:linear-gradient(var(--paper) 78%,transparent)}
.m-board .bd-filters::-webkit-scrollbar{display:none}
.m-board .bd-fchip{flex:none;min-height:40px}
.m-board .bd-fcount{min-width:20px;height:20px;padding:0 6px;border-radius:10px;background:var(--warn);color:#fff;font:800 11.5px/20px var(--sans);text-align:center}
.m-board .bd-fcount.bad{background:var(--bad)}
.m-board .bd-day{display:flex;align-items:center;gap:10px;margin:12px 4px 8px;font:700 13px/1 var(--sans);color:var(--muted)}
.m-board .bd-day::after{content:"";flex:1;height:1px;background:var(--line)}

.m-board .bd-post{padding:12px 14px 10px;border-inline-start:4px solid var(--line-2)}
.m-board .bd-post.bd-new{animation:bdNew .55s cubic-bezier(.2,.9,.3,1.2)}
.m-board .bd-post.k-note{border-inline-start-color:var(--line-2)}
.m-board .bd-post.k-handoff{border-inline-start-color:var(--info)}
.m-board .bd-post.k-missing{border-inline-start-color:var(--warn)}
.m-board .bd-post.k-missing.handled{opacity:.72}
.m-board .bd-post.k-urgent{border:2px solid var(--bad);border-inline-start-width:5px;background:linear-gradient(180deg,var(--bad-bg),var(--card) 70%)}
.m-board .bd-post.needs-ack{animation:bdGlow 2.2s ease-in-out infinite}
.m-board .bd-post.k-praise{border-color:rgba(184,145,58,.6);border-inline-start-color:var(--gold);background:radial-gradient(120% 90% at 100% 0%,rgba(210,171,85,.32),transparent 60%),var(--card);overflow:hidden}
.m-board .bd-tw{display:inline-block;font-size:18px;animation:bdTw 2.6s ease-in-out infinite}
.m-board .bd-post.pinned{outline:1.5px solid rgba(184,145,58,.45);outline-offset:-6px}
.m-board .bd-head{display:flex;align-items:center;gap:10px}
.m-board .bd-who{flex:1;min-width:0}
.m-board .bd-name{font-weight:800;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.m-board .bd-me{font-weight:500;color:var(--muted);font-size:13px}
.m-board .bd-meta{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:2px}
.m-board .bd-time,.m-board .bd-edited,.m-board .bd-shiftname{font-size:12.5px;color:var(--muted)}
.m-board .bd-shiftname{font-weight:700;color:var(--info)}
.m-board .bd-dot{width:10px;height:10px;border-radius:50%;background:var(--gold);box-shadow:0 0 0 4px rgba(210,171,85,.22);flex:none;animation:bdPulse 1.8s ease-in-out infinite}
.m-board .bd-pin{font-size:15px}
.m-board .bd-more{margin-inline-end:-8px;font-size:22px;color:var(--muted);flex:none}
.m-board .avatar.bd-sys{background:linear-gradient(180deg,#d4ad55,#a07a2c);font-size:18px}
.m-board .bd-body{margin:8px 0 4px;padding-inline-start:46px}
.m-board .bd-text{white-space:pre-wrap;overflow-wrap:anywhere;font-size:16px;line-height:1.5;color:var(--ink)}
.m-board .bd-text.clamp{display:-webkit-box;-webkit-line-clamp:6;-webkit-box-orient:vertical;overflow:hidden}
.m-board .bd-text.clamp3{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;font-size:15px}
.m-board .bd-more-txt{min-height:40px;padding:0 4px;color:var(--gold-d);font-weight:700;font-size:14px}
.m-board .k-urgent .bd-text{font-weight:600}
.m-board .bd-praise-to{display:flex;align-items:center;gap:10px;margin-bottom:6px;font:700 18px/1.2 var(--serif);color:var(--gold-d)}
.m-board .bd-praise-to b{font-weight:900}
.m-board .bd-hand{display:flex;flex-direction:column;gap:8px}
.m-board .bd-hsec{border-radius:12px;padding:8px 10px;background:var(--paper);border:1px solid var(--line)}
.m-board .bd-hsec.s-missing{background:var(--warn-bg);border-color:transparent}
.m-board .bd-hsec.s-issues{background:var(--bad-bg);border-color:transparent}
.m-board .bd-hsec.s-done{background:var(--ok-bg);border-color:transparent}
.m-board .bd-hsec.s-todo{background:var(--info-bg);border-color:transparent}
.m-board .bd-hlab{display:flex;align-items:center;gap:6px;font:800 12.5px/1.2 var(--sans);color:var(--brown-2);margin-bottom:3px}
.m-board .bd-htxt{white-space:pre-wrap;overflow-wrap:anywhere;font-size:15.5px;line-height:1.45;color:var(--ink)}
.m-board .bd-miss{display:flex;align-items:center;gap:10px}
.m-board .bd-miss .bd-miss-emo{font-size:28px;width:42px;height:42px;border-radius:12px;background:var(--warn-bg);display:flex;align-items:center;justify-content:center;flex:none}
.m-board .bd-miss-main{min-width:0}
.m-board .bd-miss-item{font:800 18px/1.25 var(--sans);color:var(--ink);overflow-wrap:anywhere}
.m-board .bd-miss-pre{font-weight:600;color:var(--warn);font-size:15px}
.m-board .handled .bd-miss-item{text-decoration:line-through;text-decoration-color:var(--ok);text-decoration-thickness:2px}
.m-board .bd-miss-note{font-size:14px;color:var(--brown-2);white-space:pre-wrap}
.m-board .bd-miss-acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
.m-board .bd-miss-acts .btn{min-height:40px}
.m-board .bd-handled{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:8px}
.m-board .bd-undo{min-height:40px;padding:0 6px;color:var(--muted);font-size:13px;font-weight:600}
.m-board .bd-foot{display:flex;align-items:center;gap:10px;margin-top:6px;padding-inline-start:46px;min-height:40px}
.m-board .bd-w .bd-foot{padding-inline-start:0}
.m-board .bd-ack{display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:0 14px;border-radius:999px;border:1.5px solid var(--line-2);background:var(--card);font:700 14px/1 var(--sans);color:var(--brown);transition:background .15s,color .15s,border-color .15s;flex:none}
.m-board .bd-ack:active{transform:scale(.95)}
.m-board .bd-ack.on{background:var(--ok-bg);border-color:transparent;color:var(--ok)}
.m-board .k-urgent .bd-ack:not(.on),.m-board.bd-w-urgent .bd-ack{background:var(--bad);border-color:var(--bad);color:#fff}
.m-board .bd-pop{animation:bdPop .35s cubic-bezier(.2,.9,.3,1.6)}
.m-board .bd-stack{display:inline-flex;align-items:center;min-height:40px;min-width:0;gap:0}
.m-board .bd-stack .avatar{margin-inline-start:-7px;box-shadow:0 0 0 2px var(--card)}
.m-board .bd-stack .avatar:first-child{margin-inline-start:0}
.m-board .bd-stack-txt{margin-inline-start:8px;font-size:13px;color:var(--muted);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.m-board .bd-stack-empty{font-size:13px;color:var(--muted);font-weight:600;padding:0 4px}
.m-board .bd-seen-mine{font-size:13px;color:var(--muted);font-weight:600}
.m-board .bd-moreposts{margin:6px 0 12px}
.m-board .bd-end{text-align:center;color:var(--muted);font-size:13px;padding:14px 0 6px}
.m-board .bd-fab{animation:bdIn .2s ease}

.m-board.bd-menu,.m-board .bd-menu{display:flex;flex-direction:column}
.m-board .bd-menu-item{display:flex;align-items:center;gap:14px;min-height:54px;padding:0 6px;border-bottom:1px dashed var(--line);font-weight:700;font-size:17px;color:var(--ink);text-align:start}
.m-board .bd-menu-item:last-child{border-bottom:none}
.m-board .bd-menu-item:active{background:var(--line)}
.m-board .bd-menu-item.danger{color:var(--bad)}
.m-board .bd-menu-emo{font-size:22px;width:30px;text-align:center}
.m-board .bd-seen-sub{margin:14px 2px 2px;font:700 13px/1 var(--sans);color:var(--muted)}
.m-board .bd-seen-none{padding:8px 2px}
.m-board .bd-remind-all{margin-top:12px}

.m-board.bd-w .card-head{margin-bottom:10px}
.m-board .bd-w-emo{font-size:24px}
.m-board .bd-siren{animation:bdSiren 1.2s ease-in-out infinite}
.m-board .bd-w-sub{display:inline-block;vertical-align:middle;margin-inline-start:8px;padding:3px 9px;border-radius:999px;background:var(--info-bg);font:700 13px/1.2 var(--sans);color:var(--info)}
.m-board .bd-w-by{display:flex;align-items:center;gap:6px;font-size:12.5px;color:var(--muted);font-weight:600;margin-top:4px;min-width:0}
.m-board .bd-w-byname{color:var(--ink);font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.m-board .bd-w-row{display:flex;align-items:flex-start;gap:10px;padding:8px 0;border-top:1px dashed var(--line)}
.m-board .bd-w-row .bd-ack{align-self:center}
.m-board .bd-w-main{flex:1;min-width:0}
.m-board .bd-w-meta{font-size:12.5px;color:var(--muted);margin-bottom:2px}
.m-board .bd-w-meta b{color:var(--ink)}
.m-board.bd-w-hand .bd-body{padding-inline-start:0;margin-top:0}
.m-board.bd-w-hand.acked{opacity:.8}
.m-board .bd-w-sub2{font:600 14px/1 var(--sans);color:var(--muted)}
.m-board .bd-w-big{font:900 30px/1 var(--serif);color:var(--warn)}
.m-board .bd-w-items{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}
.m-board .bd-w-item{max-width:100%;overflow-wrap:anywhere;padding:5px 11px;border-radius:999px;background:var(--warn-bg);color:var(--ink);font-weight:700;font-size:14px}
.m-board .bd-w-item.more{background:var(--line);color:var(--muted)}
.m-board .bd-w-acts{gap:8px}

.m-board.bd-burst{position:fixed;z-index:300;width:0;height:0;pointer-events:none}
.m-board.bd-burst span{position:absolute;left:0;top:0;font-size:20px;animation:bdBurst 1.1s cubic-bezier(.15,.7,.3,1) forwards}

@keyframes bdIn{from{opacity:0;transform:translateY(4px)}}
@keyframes bdNew{0%{opacity:0;transform:translateY(-10px) scale(.98);box-shadow:0 0 0 4px rgba(210,171,85,.5)}100%{opacity:1}}
@keyframes bdGlow{50%{box-shadow:0 0 0 5px rgba(168,58,44,.16),var(--shadow)}}
@keyframes bdPulse{50%{box-shadow:0 0 0 7px rgba(210,171,85,0)}}
@keyframes bdPop{40%{transform:scale(1.14)}}
@keyframes bdTw{50%{transform:scale(1.25) rotate(12deg);opacity:1}}
@keyframes bdSiren{50%{transform:rotate(-12deg) scale(1.1)}}
@keyframes bdBurst{0%{transform:translate(-50%,-50%) scale(.4);opacity:1}70%{opacity:1}100%{transform:translate(calc(-50% + var(--dx)),calc(-50% + var(--dy) + 40px)) rotate(var(--r)) scale(1);opacity:0}}
@media (prefers-reduced-motion:reduce){.m-board .bd-post,.m-board .bd-dot,.m-board .bd-siren,.m-board .bd-tw{animation:none!important}}
@media (prefers-color-scheme:dark){
  .m-board .bd-kind.on{background:#e8cf9f;border-color:#e8cf9f;color:#2a1a0c}
  .m-board .bd-kind.kk-urgent.on{background:#c4503f;border-color:#c4503f;color:#fff}
  .m-board .bd-kind.kk-handoff.on{background:#3f7d8b;border-color:#3f7d8b;color:#fff}
  .m-board .bd-kind.kk-missing.on{background:#b4661a;border-color:#b4661a;color:#fff}
  .m-board .k-urgent .bd-ack:not(.on),.m-board.bd-w-urgent .bd-ack{background:#c4503f;border-color:#c4503f}
  .m-board .ck-urgent .bd-post-btn{background:#c4503f;border-color:#c4503f}
  .m-board .bd-post.k-praise{background:radial-gradient(120% 90% at 100% 0%,rgba(210,171,85,.22),transparent 60%),var(--card)}
}
`;
