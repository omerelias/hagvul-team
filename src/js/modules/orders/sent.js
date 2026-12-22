// What happens around WhatsApp: telling the others "I'm sending this now", "was it sent?" (also after the phone
// closed the app meanwhile), moving the lines to the history, and noticing when two people sent the same lines.
import * as ui from '../../ui/index.js';
import { clean, firstName, qtyTxt, r2 } from './text.js';
import { meOf, nowISO, supOf } from './data.js';
import { addQuietly, putBack } from './cart.js';
import { toastOnce } from './parts.js';
const { h, modal, confirmDialog } = ui;

// one particular line of the list: the same product written again later is another line
const lineKey = c => `${c.id}|${c.addedAt || ''}`;

// ---------- "someone is sending this right now" ----------
// One small document per supplier next to the list ({kind:'sending', qty:0}), good for 20 minutes.
const SENDING_MS = 20 * 60000;
const sendingId = supId => 'sending_' + supId;
function markSending(ctx, supId) {
  const me = meOf(ctx);
  ctx.store.put('cart', { id: sendingId(supId), kind: 'sending', qty: 0, supplierId: supId, by: me.name || '', byId: me.id || null, at: nowISO() });
}
function unmarkSending(ctx, supId) {
  const m = ctx.store.get('cart', sendingId(supId));
  if (m && m.byId === meOf(ctx).id) ctx.store.remove('cart', m.id);
}
// someone else who opened WhatsApp for this supplier and hasn't answered "was it sent?" yet: {by, at} or null
export function sendingNow(ctx, supId) {
  const m = ctx.store.get('cart', sendingId(supId));
  return m && m.byId !== meOf(ctx).id && Date.now() - new Date(m.at).getTime() < SENDING_MS ? m : null;
}

// ---------- waiting for "was it sent?" ----------
const LS_PENDING = 'hg:orders:pending', PENDING_MS = 3 * 3600000;
// lines: the list lines as they are in the message
// how: 'wa' (WhatsApp was opened) or 'copy'
export function startSending(ctx, sup, lines, { text, delivery, how }) {
  const p = {
    supplierId: sup.id, byId: meOf(ctx).id || null, text, delivery, how, at: Date.now(),
    lines: lines.map(l => ({ id: l.id, key: lineKey(l), qty: l.qty, unit: l.unit || '', note: l.note || '' })),
  };
  // the phone may close the app while WhatsApp is open, so this is kept where it survives that
  try { localStorage.setItem(LS_PENDING, JSON.stringify(p)); } catch { /* private mode */ }
  markSending(ctx, sup.id);
  return p;
}
export function notSent(ctx, supId) { forgetPending(); unmarkSending(ctx, supId); }
export function forgetPending() { try { localStorage.removeItem(LS_PENDING); } catch { /* private mode */ } }
// the lines of the message that are still on the list, as they are now
function stillThere(ctx, p) {
  return p.lines.map(l => ({ l, cur: ctx.store.get('cart', l.id) })).filter(x => x.cur && Number(x.cur.qty) > 0 && lineKey(x.cur) === x.l.key);
}
export function resumePending(ctx) {
  let p = null;
  try { p = JSON.parse(localStorage.getItem(LS_PENDING) || 'null'); } catch { /* ignore */ }
  if (!p || document.querySelector('.modal-back')) return;
  const sup = supOf(ctx, p.supplierId);
  if (!sup || !Array.isArray(p.lines) || p.byId !== meOf(ctx).id || Date.now() - p.at > PENDING_MS || !stillThere(ctx, p).length) { forgetPending(); return; }
  confirmDialog(`${p.how === 'copy' ? 'העתקנו את ההזמנה' : 'פתחנו ווצאפ להזמנה'} מ${sup.name}. היא נשלחה? אם כן, הפריטים עוברים להיסטוריה.`, { ok: 'כן, נשלח ✓', title: 'רגע, נשלח?' })
    .then(yes => { if (yes) markSent(ctx, p); else notSent(ctx, p.supplierId); });
}

// ---------- sent: from the list to the history ----------
export function markSent(ctx, p) {
  forgetPending();
  const store = ctx.store, sup = supOf(ctx, p.supplierId) || { id: p.supplierId, name: 'ספק' };
  const there = stillThere(ctx, p);
  store.remove('cart', sendingId(p.supplierId));
  if (!there.length) { toastOnce('הפריטים כבר לא ברשימה (אולי מישהו כבר שלח)'); return; }
  const me = meOf(ctx);
  const order = store.put('orders', {
    supplierId: sup.id, supplierName: sup.name, supplierEmoji: sup.emoji || '',
    // what was in the message, not what the line says by now. from = which line of the list it was
    lines: there.map(({ l, cur }) => ({ productId: cur.productId || null, name: cur.name, qty: l.qty, unit: l.unit, note: l.note, ...(cur.addedAt ? { from: l.key } : {}) })),
    sentBy: me.name || '', sentById: me.id || null, sentAt: nowISO(), status: 'sent', deliveryDate: p.delivery || null, text: p.text || '',
  });
  const left = [];
  for (const { l, cur } of there) {
    const more = (cur.unit || '') === l.unit ? r2(Number(cur.qty) - Number(l.qty)) : 0;
    // someone raised the amount after the message was written: the difference still has to be ordered
    if (more > 0) { store.update('cart', cur.id, { qty: more, addedAt: nowISO() }); left.push(`${cur.name} ${qtyTxt(more, cur.unit)}`); }
    else store.remove('cart', cur.id);
  }
  confetti();
  ui.haptic(30);
  const gone = p.lines.length - there.length;
  toastOnce(`ההזמנה מ${sup.name} יצאה 🎉${left.length ? ` · נשאר ברשימה: ${left.join(', ')}` : ''}${gone ? ` · ${gone === 1 ? 'פריט אחד כבר לא היה' : gone + ' פריטים כבר לא היו'} ברשימה ולא נרשמו` : ''}`, {
    kind: 'ok', ms: left.length || gone ? 8000 : 4500, action: 'ביטול',
    onAction: () => { store.remove('orders', order.id); there.forEach(({ l, cur }) => putBack(ctx, { ...cur, qty: l.qty })); },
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

// ---------- the same lines sent twice ----------
// Two people answered "yes, sent" before their phones heard of each other. The second order is the extra one.
const TWIN_MS = 24 * 3600000;
const sentBefore = (a, b) => (String(a.sentAt).localeCompare(String(b.sentAt)) || String(a.id).localeCompare(String(b.id))) < 0;
// -> {other, extra: is it this order that came second} or null
export function twinOf(o, orders) {
  const keys = new Set((o.lines || []).map(l => l.from).filter(Boolean)), t = new Date(o.sentAt).getTime();
  if (!keys.size) return null;
  const other = orders.find(x => x.id !== o.id && x.supplierId === o.supplierId && Math.abs(new Date(x.sentAt).getTime() - t) < TWIN_MS && (x.lines || []).some(l => keys.has(l.from)));
  return other ? { other, extra: sentBefore(other, o) } : null;
}
// the rule on the server: whoever sent it, or a manager
export const mayCancel = (ctx, o) => ctx.isManager() || (!!o.sentById && o.sentById === meOf(ctx).id);
export function cancelTwin(ctx, id) {
  const o = ctx.store.get('orders', id), t = o && twinOf(o, ctx.store.list('orders'));
  if (!t) { toastOnce('ההזמנה הכפולה כבר בוטלה ✓'); return; }
  const covered = new Set(t.other.lines.map(l => l.from)), only = o.lines.filter(l => !covered.has(l.from));
  ctx.store.remove('orders', id);
  // whatever was only in this one still has to be ordered
  const back = addQuietly(ctx, only.map(l => ({ productId: l.productId, name: l.name, qty: l.qty, unit: l.unit, note: l.note, supplierId: o.supplierId })));
  toastOnce(`ההזמנה הכפולה בוטלה ✓${back.n ? ` ${only.map(l => l.name).join(', ')} חזרו לרשימה` : ''}`, { kind: 'ok', ms: 6000, action: 'ביטול', onAction: () => { back.undo(); ctx.store.put('orders', clean(o)); } });
}
export function tellSupplierTwice(ctx, supId) {
  const sup = supOf(ctx, supId) || {};
  ui.openWhatsApp(sup.phone || '', `שלום${sup.contact ? ' ' + sup.contact : ''} 👋\nבטעות שלחנו לכם את אותה הזמנה פעמיים. נא להתייחס רק לאחת מהן.\nתודה! 🙏`);
}
const LS_TWINS = 'hg:orders:twinsSeen';
// While the orders screen is open: whoever sent the second one is asked what to do, once.
export function watchTwins(ctx) {
  let seen = [], timer = null;
  try { seen = JSON.parse(localStorage.getItem(LS_TWINS) || '[]'); } catch { /* ignore */ }
  const check = () => {
    clearTimeout(timer);
    const me = meOf(ctx).id, all = ctx.store.list('orders');
    for (const o of all) {
      if (o.sentById !== me || o.status !== 'sent' || seen.includes(o.id) || Date.now() - new Date(o.sentAt).getTime() > TWIN_MS) continue;
      const t = twinOf(o, all);
      if (!t || !t.extra) continue;
      if (document.querySelector('.modal-back')) { timer = setTimeout(check, 1500); return; }
      seen = [...seen, o.id].slice(-20);
      try { localStorage.setItem(LS_TWINS, JSON.stringify(seen)); } catch { /* private mode */ }
      ask(o, t.other);
      return;
    }
  };
  const ask = (o, other) => modal({
    title: 'ההזמנה נרשמה פעמיים',
    body: h('div', { class: 'm-orders' }, h('div', { class: 'snd-ask' }, h('div', { class: 'snd-ask-art', 'aria-hidden': 'true' }, '👯'),
      h('h3', `גם ${firstName(other.sentBy) || 'מישהו'} שלח/ה ל${o.supplierName} את אותם פריטים`),
      h('p', { class: 'muted' }, `ב-${ui.fmtTime(other.sentAt)}, כמעט יחד איתך. אם שתי ההודעות יצאו, כדאי להגיד לספק להתייחס רק לאחת.`),
      h('button', { class: 'btn ghost sm', type: 'button', onClick: () => tellSupplierTwice(ctx, o.supplierId) }, '💬 לעדכן את הספק'))),
    actions: [{ label: 'להשאיר את שתיהן', kind: 'ghost' }, { label: 'לבטל את הכפולה', kind: 'primary', onClick: () => cancelTwin(ctx, o.id) }],
  });
  const off = ctx.store.on('orders', check);
  check();
  return () => { off(); clearTimeout(timer); };
}
