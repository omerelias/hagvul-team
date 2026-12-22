// The "send to supplier" sheet: phone, delivery day, which lines, the message, and "was it sent?".
// It follows the shared list while it is open: someone else may add, change or send the very same lines.
import * as ui from '../../ui/index.js';
import { firstName, qtyTxt } from './text.js';
import { cartList, meOf, supOf } from './data.js';
import { deliveryOptions } from './days.js';
import { emojiDot, qtyEl, toastOnce, waIcon } from './parts.js';
import { forgetPending, markSent, notSent, sendingNow, startSending, tellSupplierTwice } from './sent.js';
const { h, mount, modal } = ui;

function buildMessage(ctx, sup, lines, phrase) {
  const me = meOf(ctx).name, { address } = ctx.business();
  const from = `מ${ctx.CONFIG.BAKERY}${address ? ` (${address})` : ''}`;
  // plain text on purpose: WhatsApp *bold* markers look like stray stars in the RTL editor above
  const body = lines.map(l => `• ${l.name} – ${qtyTxt(l.qty, l.unit)}${l.note ? ` (${l.note})` : ''}`);
  return [
    sup && sup.contact ? `שלום ${sup.contact} 👋` : 'שלום 👋',
    me ? `כאן ${me} ${from}.` : `כאן ${from}.`,
    `נבקש להזמין ${phrase}:`, '', ...body, '', 'תודה רבה! 🙏',
  ].join('\n');
}

export function openSend(ctx, supId) {
  const store = ctx.store;
  let state = 'compose'; // compose | confirm ("was it sent?") | gone (nothing left to send)
  let sup = supOf(ctx, supId);
  let items = cartList(ctx).filter(c => c.supplierId === supId);
  if (!sup || !items.length) { toastOnce('אין מה לשלוח לספק הזה'); return; }
  const included = new Set(items.map(i => i.id));
  const opts = deliveryOptions();
  let di = Math.max(0, opts.findIndex(o => o.def));
  let dirty = false;  // the message was edited by hand
  let stale = false;  // the list changed while "was it sent?" was showing
  let opened = false; // this phone's message may be out already
  const ta = h('textarea', { class: 'snd-text', rows: 10, dir: 'rtl', 'aria-label': 'ההודעה לספק', onInput: () => { dirty = true; grow(); } });
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 4, window.innerHeight * 0.5) + 'px'; };
  const linesNow = () => items.filter(i => included.has(i.id)).map(i => store.get('cart', i.id)).filter(c => c && Number(c.qty) > 0);
  const regen = () => { ta.value = buildMessage(ctx, sup, linesNow(), opts[di].phrase); dirty = stale = false; requestAnimationFrame(grow); };

  // someone else is in WhatsApp with this very order right now
  const warnBox = h('div', { class: 'snd-warn', hidden: true });
  const paintWarn = () => {
    const w = sendingNow(ctx, supId);
    warnBox.hidden = !w;
    if (w) mount(warnBox, `⚠️ ${firstName(w.by) || 'מישהו'} פתח/ה ווצאפ להזמנה הזאת ${ui.relTime(w.at)}. כדאי לבדוק ביניכם לפני ששולחים, שלא יֵצא פעמיים.`);
  };

  // a missing number can be filled in by anyone; changing one that is there is for managers
  const phoneBox = h('div');
  let newPhone = false;
  const paintPhone = () => {
    if (sup.phone && !newPhone) {
      mount(phoneBox, h('div', { class: 'snd-to' }, emojiDot(sup.emoji), h('div', { class: 'grow' }, h('b', sup.contact || sup.name), h('div', { class: 'muted num' }, sup.phone)),
        ctx.isManager() && h('button', { class: 'btn ghost sm', type: 'button', onClick: () => { newPhone = true; paintPhone(); } }, 'שינוי')));
      return;
    }
    const inp = h('input', { type: 'tel', inputmode: 'tel', dir: 'ltr', placeholder: '050-0000000', autocomplete: 'off', class: 'snd-phone' });
    const save = () => {
      const ph = inp.value.trim();
      if (ui.normPhone(ph).length < 11) { inp.classList.add('bad'); toastOnce('המספר נראה קצר מדי', { kind: 'warn' }); return; }
      const saved = store.update('suppliers', sup.id, { phone: ph });
      if (!saved) { toastOnce('הספק נמחק בינתיים', { kind: 'warn' }); return; }
      sup = saved; newPhone = false;
      toastOnce('המספר נשמר לספק ✓', { kind: 'ok' });
      paintPhone();
    };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
    mount(phoneBox, h('div', { class: 'snd-nophone' },
      h('b', newPhone ? `📱 מספר חדש ל${sup.name}` : `📱 אין עדיין מספר ווצאפ ל${sup.name}`),
      h('p', { class: 'muted' }, 'מוסיפים פעם אחת, ומעכשיו זה נשלח ישר אליו. אפשר גם לדלג ולבחור איש קשר בווצאפ.'),
      h('div', { class: 'row' }, inp, h('button', { class: 'btn primary', type: 'button', onClick: save }, 'שמירה'))));
  };

  const dayChips = h('div', { class: 'chips snd-days' });
  const paintDays = () => mount(dayChips, opts.map((o, i) => h('button', {
    class: 'chip' + (i === di ? ' on' : ''), type: 'button',
    onClick: () => {
      const old = opts[di].phrase; di = i; paintDays();
      if (dirty && ta.value.includes(old)) ta.value = ta.value.replace(old, opts[di].phrase); else regen();
    },
  }, o.label, h('span', { class: 'snd-date num' }, o.date))));

  const lineChips = h('div', { class: 'snd-lines' });
  const linesLbl = h('div', { class: 'snd-lbl' });
  const linesWrap = h('div', null, linesLbl, lineChips);
  const paintLines = () => { linesWrap.hidden = items.length <= 1; linesLbl.textContent = `📦 מה נכנס להזמנה (${included.size}/${items.length})`; mount(lineChips, items.map(i => h('button', {
    class: 'snd-line' + (included.has(i.id) ? ' on' : ''), type: 'button',
    onClick: () => {
      if (included.has(i.id)) { if (included.size === 1) { toastOnce('צריך לפחות פריט אחד'); return; } included.delete(i.id); } else included.add(i.id);
      paintLines();
      if (dirty) toastOnce('בנינו את ההודעה מחדש');
      regen();
    },
  }, h('span', { class: 'check' + (included.has(i.id) ? ' on' : '') }, included.has(i.id) ? '✓' : ''), h('span', { class: 'grow' }, i.name), h('b', qtyEl(i.qty, i.unit))))); };

  const body = h('div', { class: 'm-orders snd' });
  const foot = h('div', { class: 'modal-actions m-orders snd-foot' });
  const sync = () => {
    if (state === 'gone') return;
    paintWarn();
    const now = cartList(ctx).filter(c => c.supplierId === supId);
    const before = new Set(items.map(i => i.id));
    const added = now.filter(c => !before.has(c.id));
    const changed = added.length || items.some(i => { const c = now.find(x => x.id === i.id); return !c || c.qty !== i.qty || c.unit !== i.unit || c.note !== i.note || c.name !== i.name; });
    if (!changed) return;
    added.forEach(c => included.add(c.id));
    for (const id of [...included]) if (!now.some(c => c.id === id)) included.delete(id);
    items = now;
    if (!now.length) { gone(); return; }
    if (!included.size) now.forEach(c => included.add(c.id));
    if (added.length) toastOnce(`${firstName(added[0].addedBy) || 'מישהו'} הוסיף/ה ${added.map(c => c.name).join(', ')} להזמנה`, { kind: 'ok' });
    // patch in place (no re-mount), so a half-typed message keeps its focus
    if (state === 'compose') { paintLines(); if (!dirty) regen(); else toastOnce('הרשימה השתנתה בזמן שערכת', { ms: 6000, action: 'לעדכן הודעה', onAction: regen }); } else stale = true;
  };
  const syncSup = () => {
    const now = supOf(ctx, supId);
    if (!now || (now.phone === sup.phone && now.contact === sup.contact && now.name === sup.name)) return;
    sup = now;
    if (state === 'compose') paintPhone();
  };
  const gone = () => {
    state = 'gone';
    forgetPending();
    const o = ctx.store.list('orders').filter(x => x.supplierId === supId && Date.now() - new Date(x.sentAt).getTime() < 30 * 60000).sort((a, b) => String(b.sentAt).localeCompare(String(a.sentAt)))[0];
    mount(body, h('div', { class: 'snd-ask' },
      h('div', { class: 'snd-ask-art', 'aria-hidden': 'true' }, '🙌'),
      h('h3', o ? `${firstName(o.sentBy) || 'מישהו'} כבר שלח/ה את ההזמנה` : 'הפריטים ירדו מהרשימה'),
      h('p', { class: 'muted' }, o ? `ההזמנה ל${sup.name} יצאה ${ui.relTime(o.sentAt)}. ${opened ? 'אם גם ההודעה שלך יצאה, כדאי להגיד לספק להתייחס רק לאחת.' : 'אין צורך לשלוח שוב.'}` : 'מישהו הוריד אותם בינתיים. אין מה לשלוח.'),
      o && opened && h('button', { class: 'btn ghost sm', type: 'button', onClick: () => tellSupplierTwice(ctx, supId) }, '💬 לעדכן את הספק')));
    mount(foot,
      o && h('button', { class: 'btn ghost', type: 'button', onClick: () => { m.close(); ctx.nav('orders/history'); } }, '🧾 להיסטוריה'),
      h('button', { class: 'btn primary', type: 'button', onClick: () => m.close() }, 'סגירה'));
  };
  const offs = [store.on(['cart', 'orders'], sync), store.on('suppliers', syncSup)];
  const m = modal({ title: `${sup.emoji || '🚚'} הזמנה מ${sup.name}`, body, onClose: () => offs.forEach(off => off()) });
  m.el.appendChild(foot);

  const compose = () => {
    state = 'compose';
    mount(body,
      warnBox, phoneBox,
      h('div', { class: 'snd-lbl' }, '🚚 לאיזה יום?'), dayChips,
      linesWrap,
      h('div', { class: 'snd-lbl' }, '💬 ההודעה (אפשר לערוך)'), ta,
      sup.minOrder ? h('p', { class: 'og-min' }, `💡 מינימום הזמנה: ${sup.minOrder}`) : null);
    mount(foot,
      h('button', { class: 'btn ghost', type: 'button', onClick: copy }, '📋 העתקה'),
      h('button', { class: 'btn wa snd-go', type: 'button', onClick: openWa }, waIcon(), 'פתיחת ווצאפ'));
    paintWarn(); paintPhone(); paintDays(); paintLines();
    if (!ta.value || stale) regen(); else requestAnimationFrame(grow);
  };
  const start = how => { opened = true; return startSending(ctx, sup, linesNow(), { text: ta.value, delivery: opts[di].iso, how }); };
  async function copy() {
    if (!linesNow().length) { gone(); return; }
    try { await navigator.clipboard.writeText(ta.value); toastOnce('ההודעה הועתקה ✓ אפשר להדביק בכל מקום', { kind: 'ok' }); }
    catch { ta.select(); document.execCommand && document.execCommand('copy'); toastOnce('סמנו והעתיקו את הטקסט'); }
    askSent(start('copy'));
  }
  function openWa() {
    if (!linesNow().length) { sync(); if (state !== 'gone') gone(); return; }
    const p = start('wa');
    ui.openWhatsApp(sup.phone || '', ta.value);
    setTimeout(() => { if (state !== 'gone') askSent(p); }, 400);
  }
  function askSent(p) {
    state = 'confirm';
    const n = p.lines.length, wa = p.how === 'wa';
    mount(body, h('div', { class: 'snd-ask' },
      h('div', { class: 'snd-ask-art', 'aria-hidden': 'true' }, wa ? '📨' : '📋'),
      h('h3', `ההזמנה ל${sup.name} נשלחה?`),
      h('p', { class: 'muted' }, `אם כן, ${n} ${n === 1 ? 'הפריט עובר' : 'הפריטים עוברים'} להיסטוריה ויורדים מהרשימה, כדי שאף אחד לא יזמין שוב בטעות.`),
      wa && h('button', { class: 'btn ghost sm', type: 'button', onClick: () => ui.openWhatsApp(sup.phone || '', p.text) }, 'לפתוח שוב את ווצאפ')));
    mount(foot,
      h('button', { class: 'btn ghost', type: 'button', onClick: () => { notSent(ctx, supId); opened = false; compose(); } }, 'עוד לא'),
      h('button', { class: 'btn primary snd-yes', type: 'button', onClick: () => { markSent(ctx, p); m.close(); } }, 'כן, נשלח ✓'));
  }
  compose();
}
