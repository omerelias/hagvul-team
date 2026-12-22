// Stock count: walk along the shelf, type what is there, and the missing amounts go to the list.
import * as ui from '../../ui/index.js';
import { guessEmoji, qtyTxt, r2, unitsWord } from './text.js';
import { allProds, allSups, byName } from './data.js';
import { openToday } from './days.js';
import { emojiDot, toastOnce } from './parts.js';
import { addMany } from './cart.js';
const { h, mount, modal, fmtQty } = ui;

export function openCount(ctx) {
  const box = h('div', { class: 'm-orders cnt' });
  let stage = 'pick', list = [], idx = 0, vals = {}, skipped = 0, sup = null, cur = '';
  let onKey = null;
  const m = modal({ title: '📋 ספירת מלאי', body: box, onClose: () => onKey && document.removeEventListener('keydown', onKey) });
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
          emojiDot(s.emoji), h('span', { class: 'grow' }, s.name, h('small', `${ui.plural(n(s), 'מוצר אחד', 'מוצרים')} לספירה`)), openToday(s) && ui.pill('מזמינים היום', 'gold'), h('span', { class: 'mo-chev' }, '‹'))),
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
        h('p', { class: 'muted' }, counted.length ? `ספרנו ${ui.plural(counted.length, 'מוצר אחד', 'מוצרים')} ואין מה להזמין${covered.length ? ` (${covered.length} כבר ברשימה)` : ''}.` : 'אפשר לחזור ולספור.'),
        h('div', { class: 'row wrap', style: { justifyContent: 'center' } },
          h('button', { class: 'btn ghost', type: 'button', onClick: () => { stage = 'walk'; idx = 0; cur = ''; render(); } }, 'חזרה לספירה'),
          h('button', { class: 'btn primary', type: 'button', onClick: () => m.close() }, 'סגירה')))];
    }
    const total = () => rows.filter(p => add[p.id] > 0).length;
    const btn = h('button', { class: 'btn primary big', type: 'button', onClick: () => {
      const items = rows.filter(p => add[p.id] > 0).map(p => ({ productId: p.id, qty: add[p.id] }));
      if (!items.length) { m.close(); return; }
      addMany(ctx, items, items.length === 1 ? 'פריט אחד נוסף לרשימה מהספירה ✓' : `נוספו ${items.length} פריטים לרשימה מהספירה ✓`);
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
