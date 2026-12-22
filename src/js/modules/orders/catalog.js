// The catalog screen, and the product form (managers).
import * as ui from '../../ui/index.js';
import { UNITS, clean, guessEmoji, norm, parseOne, qtyTxt } from './text.js';
import { allProds, allSups, byName, edited, scoreProduct, supOf } from './data.js';
import { toastOnce } from './parts.js';
import { addToCart, isFlash } from './cart.js';
import { openCount } from './count.js';
const { h, mount, formDialog, confirmDialog, fmtQty } = ui;

const view = { catSup: 'all', catSearch: '' }; // stays while moving between screens

export function renderCatalog(body, ctx) {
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
    ctx.store.update('cart', p.id, { productId: null });
    toastOnce(`"${p.name}" נמחק מהקטלוג`, { ms: 5000, action: 'ביטול', onAction: () => {
      ctx.store.put('products', keep);
      ctx.store.update('cart', p.id, { productId: p.id });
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
  const patch = p ? edited(p, data) : data;
  const saved = p ? ctx.store.update('products', p.id, patch) : ctx.store.put('products', data);
  if (!saved) { toastOnce(`"${p.name}" כבר נמחק מהקטלוג`, { kind: 'warn' }); return; }
  // the line on the list follows
  if ('name' in patch) ctx.store.update('cart', saved.id, { name: saved.name });
  if ('supplierId' in patch) ctx.store.update('cart', saved.id, { supplierId: saved.supplierId });
  toastOnce(p ? 'נשמר ✓' : `"${saved.name}" נוסף לקטלוג ✓`, { kind: 'ok' });
}
