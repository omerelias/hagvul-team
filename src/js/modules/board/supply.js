// "נגמר X": from a line of text to a product and an amount, and on to the order list (the orders module).
import * as ui from '../../ui/index.js';
import { COL, lines, norm, firstName, openMissing } from './posts.js';
import { toast, clearToasts } from './feedback.js';

const { haptic } = ui;

export const orders = ctx => { try { const m = ctx.module('orders'); return m && typeof m.addToCart === 'function' ? m : null; } catch { return null; } };
// "2 ארגזים" / "1.5" / "3,5 ק״ג" -> a number for the order list; 0, empty or text -> null
const parseQty = note => { const mm = String(note || '').match(/^\s*(\d+(?:[.,]\d+)?)/); if (!mm) return null; const n = parseFloat(mm[1].replace(',', '.')); return n > 0 ? Math.round(n * 100) / 100 : null; };
// exact name first, then the order module's matcher ("חלב" -> "חלב 3%", only when there is one clear winner)
export const findProduct = (ctx, name) => {
  const n = norm(name); if (!n) return null;
  const exact = ctx.store.list('products').find(p => norm(p.name) === n);
  if (exact) return exact;
  const o = orders(ctx);
  try { return (o && o.matchProduct && o.matchProduct(ctx, name)) || null; } catch { return null; }
};
// "2 ארגזים, הקטנים" -> { qty: 2, unit: 'ארגז', rest: 'הקטנים' } (unit only when the order module knows it)
export function splitQty(ctx, text) {
  const o = orders(ctx);
  const t = lines(text);
  if (!t) return { qty: null, unit: '', rest: '' };
  try { if (o && o.parseQty) { const r = o.parseQty(t); return { qty: r.qty > 0 ? Math.round(r.qty * 100) / 100 : null, unit: r.unit || '', rest: lines(r.name) }; } } catch { /* fall through */ }
  return { qty: parseQty(t), unit: '', rest: lines(t.replace(/^\s*\d+(?:[.,]\d+)?\s*/, '')) };
}

const NOT_HANDLED = { handled: false, handledBy: null, handledById: null, handledAt: null };
// an item that ran out is taken care of: put on the order list, or just marked
export function markHandled(ctx, p, addToOrder, { silent = false } = {}) {
  const m = ctx.me();
  p = ctx.store.get(COL, p.id);
  if (!p) { toast('ההודעה כבר נמחקה', { kind: 'warn' }); return; }
  if (p.handled) { toast(`כבר טופל (${firstName(p.handledBy)}) 👍`); return; } // someone was faster: not twice on the list
  if (addToOrder) {
    const o = orders(ctx);
    const prod = (p.productId && ctx.store.get('products', p.productId)) || findProduct(ctx, p.item);
    // "2 ארגזים, הקטנים": the number is the amount, the rest is a note for the supplier.
    // No number: the order list adds the product's usual step. Who/where stays on the line (via), not in the supplier's message.
    const q = splitQty(ctx, p.note);
    if (!silent) clearToasts(); // the order list shows its own, with its own "ביטול"
    try {
      const saved = o.addToCart(ctx, {
        name: p.item || (prod && prod.name) || p.text, qty: q.qty || undefined, unit: q.unit || (prod && prod.unit) || '',
        productId: prod ? prod.id : undefined, supplierId: (prod && prod.supplierId) || p.supplierId || undefined,
        note: q.rest, via: 'board',
      }, { silent, onUndo: () => ctx.store.update(COL, p.id, NOT_HANDLED) });
      if (!saved) throw new Error('not added');
    } catch (e) { console.error(e); toast('לא הצלחתי להוסיף להזמנה', { kind: 'warn' }); return; }
  }
  ctx.store.update(COL, p.id, { handled: true, handledBy: m.name, handledById: m.id, handledAt: new Date().toISOString() });
  haptic(14);
  if (!addToOrder) toast(`סומן: ${p.item || 'טופל'} ✓`, { kind: 'ok' });
}
export function unHandle(ctx, p) {
  if (ctx.store.update(COL, p.id, NOT_HANDLED)) toast('חזר לרשימת החסרים');
}

// the "what's missing" line of a handoff goes to the order list in one tap (by whoever reads it first)
export function orderHandoffMissing(ctx, p, items) {
  const o = orders(ctx); if (!o) return;
  const cur = ctx.store.get(COL, p.id);
  if (!cur || cur.missingOrderedAt) return; // deleted, or someone was faster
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
