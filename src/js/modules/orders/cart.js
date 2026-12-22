// Changes on the shared list: adding, undoing, removing, and how it is grouped by supplier.
// Several people write here at once, so an undo takes back only its own part, never the whole line.
import * as ui from '../../ui/index.js';
import { r2, clean, norm, qtyTxt, firstName } from './text.js';
import { nowISO, meOf, byName, allSups, cartList, findExact, findLikely } from './data.js';
import { daysUntilOrder, minsToCutoff, cutMin } from './days.js';
import { toastOnce } from './parts.js';

let flash = { id: null, at: 0 }; // the line that was just added lights up for a moment
export const isFlash = id => flash.id === id && Date.now() - flash.at < 1500;
const mergeNote = (a, b) => (!b ? a || '' : !a ? b : a.includes(b) ? a : `${a} · ${b}`);
const onList = c => !!c && Number(c.qty) > 0;

// ---------- adding ----------
// 5 sacks and 3 kilos can't be summed: those stay two lines
const sameUnit = (line, unit) => !unit || !line.unit || line.unit === unit;
// The id of a line that isn't in the catalog is made from its words, so two people who write the same thing
// at the same moment meet on one line. Undefined (= a random id) when that id is taken by something else.
function freeId(ctx, name, unit) {
  const id = ['t', norm(name).replace(/ /g, '-').slice(0, 100), norm(unit)].filter(Boolean).join('-');
  return norm(name) && !onList(ctx.store.get('cart', id)) ? id : undefined;
}
// -> {saved, prev: the line as it was before (or null), added: how much was added} or null
function addOne(ctx, item) {
  const store = ctx.store;
  let p = item.productId ? store.get('products', item.productId) : null;
  if (!p && item.name && !item.free) p = item.guess ? findLikely(ctx, item.name) : findExact(ctx, item.name);
  const name = p ? p.name : String(item.name || '').trim();
  if (!name) return null;
  const added = Number(item.qty) > 0 ? r2(item.qty) : (p && Number(p.step)) || 1;
  let prev = p ? store.get('cart', p.id) : null;
  if (!onList(prev)) prev = null;
  const apart = prev && !sameUnit(prev, item.unit); // the product is there in another unit
  if (!p || apart) {
    const alike = cartList(ctx).filter(c => !c.productId && norm(c.name) === norm(name) && sameUnit(c, item.unit));
    prev = alike.find(c => c.unit === item.unit) || alike[0] || null;
  }
  let doc;
  if (prev) {
    doc = { ...prev, qty: r2(Number(prev.qty) + added), unit: prev.unit || item.unit || '', supplierId: prev.supplierId || item.supplierId || null };
    const note = mergeNote(prev.note, item.note);
    if (note) doc.note = note;
  } else {
    const me = meOf(ctx), unit = item.unit || (p && p.unit) || '';
    doc = {
      id: p && !apart ? p.id : freeId(ctx, name, unit), productId: p && !apart ? p.id : null,
      name, unit, supplierId: (p && p.supplierId) || item.supplierId || null, qty: added,
      addedBy: me.name || '', addedById: me.id || null, addedAt: nowISO(),
    };
    if (item.note) doc.note = item.note;
  }
  if (item.via && !doc.via) doc.via = item.via;
  const saved = store.put('cart', clean(doc));
  flash = { id: saved.id, at: Date.now() };
  return { saved, prev: prev ? clean(prev) : null, added };
}
// The line an add ended up on. Someone else may have added the same product a moment earlier: then the server put
// this one on a line of its own (another unit), or left it all on theirs.
function lineOf(ctx, saved, prev) {
  const cut = (s, n) => [...String(s)].slice(0, n).join('');
  const mine = c => !!c && (prev ? (c.unit || '') === (saved.unit || '') : c.addedById === saved.addedById && c.addedAt === saved.addedAt);
  return [saved.id, `${cut(saved.id, 120)}-${cut(saved.unit || '', 30)}`].map(id => ctx.store.get('cart', id)).find(mine) || null;
}
function undoAdds(ctx, res) {
  for (const { saved, prev, added } of res.slice().reverse()) {
    const cur = lineOf(ctx, saved, prev);
    if (!cur) {
      const other = ctx.store.get('cart', saved.id);
      if (other) toastOnce(`${firstName(other.addedBy) || 'מישהו'} כבר הוסיף/ה ${other.name}, אז זה נשאר ברשימה`);
      continue;
    }
    const left = r2(Number(cur.qty) - added);
    if (left > 0) ctx.store.update('cart', cur.id, { qty: left, note: prev && cur.note === saved.note ? prev.note : cur.note, via: prev ? prev.via : cur.via });
    else if (!prev) ctx.store.remove('cart', cur.id);
  }
}
// adds without a word. -> {n, undo()}
export function addQuietly(ctx, items) {
  const res = items.map(i => addOne(ctx, i)).filter(Boolean);
  return { n: res.length, undo: () => undoAdds(ctx, res) };
}
// Public: other modules call ctx.module('orders').addToCart(ctx, {...})
// item.via: where it came from ('board' = the team board), shown on the line, never sent to the supplier.
// onUndo: called when the person taps "ביטול" on the toast (so the caller can roll back its own state too).
export function addToCart(ctx, item = {}, { silent = false, guess = true, onUndo } = {}) {
  const r = addOne(ctx, { ...item, guess: guess && !item.productId });
  if (!r) return null;
  if (!silent) {
    ui.haptic(12);
    const msg = r.prev
      ? `נוסף לרשימה ✓ ${r.saved.name} +${qtyTxt(r.added, r.saved.unit)} (סה״כ ${qtyTxt(r.saved.qty, r.saved.unit)})`
      : `נוסף לרשימה ✓ ${r.saved.name} · ${qtyTxt(r.saved.qty, r.saved.unit)}`;
    toastOnce(msg, { kind: 'ok', action: 'ביטול', onAction: () => { undoAdds(ctx, [r]); onUndo && onUndo(); } });
  }
  return r.saved;
}
export function addMany(ctx, items, msg, onUndo) {
  const r = addQuietly(ctx, items);
  if (!r.n) return;
  ui.haptic(18);
  toastOnce(msg || (r.n === 1 ? 'פריט אחד נוסף לרשימה ✓' : `נוספו לרשימה ${r.n} פריטים ✓`), { kind: 'ok', action: 'ביטול', onAction: () => { r.undo(); onUndo && onUndo(); }, ms: 4200 });
}

// ---------- removing ----------
// a line returns to the list; if someone wrote it again meanwhile, the two are summed
export function putBack(ctx, line) {
  const cur = ctx.store.get('cart', line.id);
  if (!onList(cur)) ctx.store.put('cart', clean(line));
  else ctx.store.update('cart', line.id, { qty: r2(Number(cur.qty) + Number(line.qty)), note: mergeNote(cur.note, line.note) });
}
export function removeLine(ctx, item) {
  const prev = ctx.store.get('cart', item.id);
  if (!prev) return; // someone else already did
  ctx.store.remove('cart', item.id);
  ui.haptic(15);
  toastOnce(`${item.name} ירד מהרשימה`, { action: 'ביטול', onAction: () => putBack(ctx, prev) });
}

// ---------- the list, supplier by supplier: whoever closes first is on top ----------
export function groupsOf(ctx) {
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
// everyone who has something on the list: [{name, id}]
export function whoAdded(items) {
  const seen = new Map();
  for (const c of items) { const k = c.addedById || c.addedBy; if (c.addedBy && !seen.has(k)) seen.set(k, { name: c.addedBy, id: c.addedById }); }
  return [...seen.values()];
}
