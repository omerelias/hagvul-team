// Writing a new post: one box that changes with the kind of post. What was half written stays on the phone.
import * as ui from '../../ui/index.js';
import { KINDS, KIND_ORDER, HANDOFF_FIELDS, COL, DAY, ts, posts, lines, norm, firstName, splitList, openMissing, handoffText, missingText } from './posts.js';
import { shiftsNow, myShiftNow } from './people.js';
import { orders, findProduct, splitQty, markHandled } from './supply.js';
import { newPost } from './actions.js';
import { toast, burst, grow } from './feedback.js';

const { h, mount, avatar, haptic } = ui;

const draftKey = id => 'hg:board:draft:' + id;

export function createComposer(ctx, { onPosted } = {}) {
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
