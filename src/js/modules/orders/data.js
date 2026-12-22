// Reading the shared data (suppliers, products, the list, past orders) and finding a product by its name.
import { norm, variants, parseOne, guessEmoji } from './text.js';

// ---------- reading ----------
export const nowISO = () => new Date().toISOString();
export const meOf = ctx => (ctx.me && ctx.me()) || {};
// what the person really changed in a form, so a change someone else made meanwhile survives the save
export const edited = (was, now) => Object.fromEntries(Object.entries(now).filter(([k, v]) => JSON.stringify(v ?? '') !== JSON.stringify(was[k] ?? '')));
export const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'he');

export const allSups = ctx => ctx.store.list('suppliers').sort(byName);
export const allProds = ctx => ctx.store.list('products');
export const cartList = ctx => ctx.store.list('cart').filter(c => Number(c.qty) > 0);
export const supOf = (ctx, id) => (id ? ctx.store.get('suppliers', id) : null);
export const prodEmoji = (ctx, item) => {
  const p = item.productId ? ctx.store.get('products', item.productId) : null;
  return (p && p.emoji) || item.emoji || guessEmoji(item.name) || '📝';
};

// ---------- finding a product by what someone typed ----------
export function usageMap(ctx) {
  const since = Date.now() - 60 * 86400000, u = {};
  for (const o of ctx.store.list('orders')) {
    if (new Date(o.sentAt).getTime() < since) continue;
    for (const l of o.lines || []) if (l.productId) u[l.productId] = (u[l.productId] || 0) + 1;
  }
  return u;
}
export function scoreProduct(qn, p, usage) {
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
export function rankProducts(ctx, name, usage = usageMap(ctx)) {
  const qn = norm(name);
  if (!qn) return [];
  return allProds(ctx).map(p => ({ p, s: scoreProduct(qn, p, usage) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s);
}
export function findExact(ctx, name) {
  const r = rankProducts(ctx, name, {});
  return r.length && r[0].s >= 99 ? r[0].p : null;
}
// one clear winner (e.g. "חלב" -> "חלב 3%"), never a coin toss between "קמח לבן" and "קמח מלא"
export function findLikely(ctx, name) {
  const r = rankProducts(ctx, name);
  if (!r.length) return null;
  if (r[0].s >= 99) return r[0].p;
  return r[0].s >= 70 && (!r[1] || r[1].s < r[0].s - 12) ? r[0].p : null;
}
export function wordBank(ctx) {
  const set = new Set();
  for (const p of allProds(ctx)) for (const w of norm(p.name).split(' ')) variants(w).forEach(v => set.add(v));
  return [...set];
}
export function resolveItem(ctx, raw, usage) {
  const p = parseOne(raw);
  if (!p.name) return null;
  const best = rankProducts(ctx, p.name, usage)[0];
  if (best && best.s >= 55) {
    const pr = best.p;
    return { product: pr, name: pr.name, qty: p.qty ?? (Number(pr.step) || 1), unit: p.unit || pr.unit || '' };
  }
  return { product: null, name: p.name, qty: p.qty ?? 1, unit: p.unit || '' };
}

export function frequentProducts(ctx, n = 8) {
  const usage = usageMap(ctx);
  return allProds(ctx).sort((a, b) => (usage[b.id] || 0) - (usage[a.id] || 0) || (Number(b.par) || 0) - (Number(a.par) || 0) || byName(a, b)).slice(0, n);
}
