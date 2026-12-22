// The list screen: a card per supplier, lines that swipe away, the line editor and "who sells this?".
import * as ui from '../../ui/index.js';
import { UNITS, clean, firstName, guessEmoji, qtyTxt, r2, unitFor } from './text.js';
import { allSups, cartList, edited, prodEmoji, supOf } from './data.js';
import { openToday } from './days.js';
import { emojiDot, personAvatar, supPills, toastOnce, waIcon } from './parts.js';
import { groupsOf, isFlash, removeLine, whoAdded } from './cart.js';
import { freqChips, quickAdd } from './quickadd.js';
import { editSupplier } from './suppliers.js';
import { openCount } from './count.js';
import { openSend } from './send.js';
import { sendingNow } from './sent.js';
const { h, mount, modal, formDialog } = ui;

const LS_SWIPE = 'hg:orders:swipeHintSeen';
let dragging = false; // a line is being swiped: repaint later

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
  const today = sup && openToday(sup), sending = sup && sendingNow(ctx, sup.id);
  const head = h('div', { class: 'og-head' },
    emojiDot(sup ? sup.emoji || '🚚' : '❔', 'lg'),
    h('div', { class: 'grow' },
      h('h3', sup ? sup.name : 'בלי ספק'),
      h('div', { class: 'og-pills' }, ui.pill(ui.plural(items.length, 'פריט אחד', 'פריטים'), ''), sending && ui.pill(`📨 בשליחה עכשיו: ${firstName(sending.by)}`, 'warn'), supPills(sup))),
    sup && ctx.isManager() && h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'עריכת ספק', onClick: () => editSupplier(ctx, sup) }, '✎'));
  const foot = sup
    ? h('div', { class: 'og-foot' },
      sup.minOrder ? h('div', { class: 'og-min' }, `💡 מינימום הזמנה: ${sup.minOrder}`) : null,
      h('button', { class: 'btn wa big og-send', type: 'button', onClick: () => openSend(ctx, sup.id) }, waIcon(), 'שליחה בווצאפ'))
    : h('div', { class: 'og-foot' }, h('p', { class: 'og-hint' }, 'שייכו כל פריט לספק, ואז אפשר לשלוח. 👆'),
      h('button', { class: 'btn ghost sm og-share', type: 'button', onClick: () => ui.shareText([`🧺 צריך להזמין · ${ctx.CONFIG.BAKERY}`, '', ...items.map(i => `• ${i.name} – ${qtyTxt(i.qty, i.unit)}${i.note ? ` (${i.note})` : ''}`)].join('\n'), 'צריך להזמין') }, '📤 או לשתף את הפריטים האלה כטקסט'));
  return h('div', { class: 'card og' + (today ? ' today' : '') + (!sup ? ' nosup' : '') }, head, h('div', { class: 'og-lines' }, items.map(i => lineEl(ctx, i, sup))), foot);
}

export function renderList(body, ctx) {
  dragging = false;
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
        h('p', { class: 'muted' }, sentToday ? `${sentToday === 1 ? 'הזמנה אחת נשלחה היום' : `נשלחו היום ${sentToday} הזמנות`}. מה שייגמר, מוסיפים כאן.` : 'משהו נגמר? כותבים למעלה או לוחצים 🎤. כל הצוות רואה את אותה רשימה בזמן אמת.'),
        h('div', { class: 'row wrap mo-empty-acts' },
          h('button', { class: 'btn gold', type: 'button', onClick: () => openCount(ctx) }, '📋 ספירת מלאי'),
          h('button', { class: 'btn ghost', type: 'button', onClick: () => ctx.nav('orders/catalog') }, '📒 לקטלוג')),
        freqChips(ctx, 6)));
    } else {
      const people = whoAdded(items);
      const latest = items.reduce((a, b) => (String(a._at) > String(b._at) ? a : b));
      const nSup = groups.filter(g => g.sup).length;
      mount(top, h('div', { class: 'mo-sum' },
        h('div', { class: 'mo-stack' }, people.slice(0, 4).map(p => personAvatar(ctx, p.name, p.id, 'sm'))),
        h('div', { class: 'grow' },
          h('b', `${items.length === 1 ? 'פריט אחד' : items.length + ' פריטים'}${nSup ? ` · ${nSup === 1 ? 'ספק אחד' : nSup + ' ספקים'}` : ''}`),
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
  const txt = [`🧺 רשימת הזמנות · ${ctx.CONFIG.BAKERY}`, ...groups.map(g => [``, `*${g.sup ? g.sup.name : 'בלי ספק'}*`, ...g.items.map(i => `• ${i.name} – ${qtyTxt(i.qty, i.unit)}${i.note ? ` (${i.note})` : ''}`)].join('\n'))].join('\n');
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
  const now = { ...v, qty: r2(qty), supplierId: v.supplierId || null };
  ctx.store.update('cart', cur.id, edited(item, now));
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
      // the catalog learns it too. Moving a product from a supplier that was deleted is for managers
      if (p && (!p.supplierId || (ctx.isManager() && !supOf(ctx, p.supplierId)))) ctx.store.update('products', p.id, { supplierId: sid });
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
  m = modal({ title: `למי שייך "${item.name}"?`, body });
}
