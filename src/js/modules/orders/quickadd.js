// Adding fast: the text and voice bar, the one-tap chips, and the sheet behind the home shortcut.
import * as ui from '../../ui/index.js';
import { guessEmoji, parseOne, splitItems, qtyTxt } from './text.js';
import { cartList, frequentProducts, rankProducts, resolveItem, supOf, usageMap, wordBank } from './data.js';
import { plusQ, toastOnce } from './parts.js';
import { addMany, addToCart } from './cart.js';
const { h, mount, modal, fmtQty } = ui;

export function quickAdd(ctx, { autofocus = false } = {}) {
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
          h('div', { class: 'qa-all-t' }, `🗣️ זיהינו ${ui.plural(o.items.length, 'פריט אחד', 'פריטים')}:`),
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

export function freqChips(ctx, n = 8) {
  const list = frequentProducts(ctx, n);
  if (!list.length) return null;
  return h('div', { class: 'mo-freq' },
    h('div', { class: 'mo-freq-t' }, 'בלחיצה אחת:'),
    h('div', { class: 'chips' }, list.map(p => h('button', { class: 'chip', type: 'button', onClick: () => addToCart(ctx, { productId: p.id }) },
      h('span', p.emoji || guessEmoji(p.name) || '📦'), p.name, h('small', { class: 'muted num' }, '+' + fmtQty(Number(p.step) || 1))))));
}

export function openQuickSheet(ctx) {
  const count = h('div', { class: 'mo-sheet-sum' });
  const paintCount = () => {
    const n = cartList(ctx).length;
    mount(count, n ? h('button', { class: 'btn ghost block', type: 'button', onClick: () => { m.close(); ctx.nav('orders'); } }, `🧺 ברשימה ${ui.plural(n, 'פריט אחד', 'פריטים')} · לרשימה ←`) : h('p', { class: 'muted' }, 'הרשימה ריקה כרגע. מה שתוסיפו יופיע אצל כולם מיד.'));
  };
  const qa = quickAdd(ctx, { autofocus: true });
  const body = h('div', { class: 'm-orders' }, qa, freqChips(ctx), count);
  const off = ctx.store.on('cart', paintCount);
  paintCount();
  const m = modal({ title: 'מה צריך להזמין? 🧺', body, onClose: () => { off(); qa.stopVoice(); } });
}
