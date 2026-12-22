// The cards on the home screen.
import * as ui from '../../ui/index.js';
import { firstName } from './text.js';
import { allSups, cartList } from './data.js';
import { dowNow, fmtDur, isOrderDay, minsToCutoff } from './days.js';
import { emojiDot, personAvatar } from './parts.js';
import { whoAdded } from './cart.js';
const { h } = ui;

export function widgets(ctx) {
  try {
    const out = [];
    const cart = cartList(ctx);
    const sups = allSups(ctx);
    const orders = ctx.store.list('orders');
    // (a) today's order days
    const since = Date.now() - 45 * 86400000;
    const todays = sups.filter(s => isOrderDay(s)).map(s => {
      const n = cart.filter(c => c.supplierId === s.id).length;
      const regular = orders.filter(o => o.supplierId === s.id && new Date(o.sentAt).getTime() > since).length >= 2;
      const sentToday = orders.some(o => o.supplierId === s.id && ui.isoDate(o.sentAt) === ui.todayISO());
      return { s, n, regular, sentToday, m: minsToCutoff(s) };
    }).filter(x => (x.n || (x.regular && !x.sentToday)) && (x.m == null || x.m > 0));
    if (todays.length) {
      todays.sort((a, b) => (a.m ?? 9999) - (b.m ?? 9999));
      const urgent = todays.some(x => x.n && x.m != null && x.m <= 90);
      out.push({ order: urgent ? 12 : 30, el: h('div', { class: 'card m-orders mo-w' + (urgent ? ' warn' : ' framed') },
        h('div', { class: 'card-head' }, h('span', { class: 'mo-w-ic' }, '📅'), h('h3', `היום מזמינים מ: ${todays.map(x => x.s.name).join(', ')}`)),
        h('div', { class: 'mo-w-rows' }, todays.map(x => h('div', { class: 'mo-w-row' }, emojiDot(x.s.emoji), h('span', { class: 'grow' }, x.s.name),
          x.n ? ui.pill(`${x.n} ברשימה`, 'gold') : ui.pill('עוד לא הוזמן', ''),
          x.m != null && ui.pill(`⏰ עוד ${fmtDur(x.m)}`, x.m <= 90 ? 'bad' : 'info')))),
        h('button', { class: 'btn primary block', type: 'button', onClick: () => ctx.nav('orders') }, '🧺 לרשימה ולשליחה')) });
    }
    // (a2) evening / night shift: tomorrow's order day, for suppliers that already have lines waiting
    const hr = new Date().getHours();
    if (hr >= 14) {
      const shown = new Set(todays.map(x => x.s.id));
      const tmr = sups.filter(s => !shown.has(s.id) && isOrderDay(s, (dowNow() + 1) % 7))
        .map(s => ({ s, n: cart.filter(c => c.supplierId === s.id).length })).filter(x => x.n);
      if (tmr.length) {
        out.push({ order: 40, el: h('div', { class: 'card m-orders mo-w framed' },
          h('div', { class: 'card-head' }, h('span', { class: 'mo-w-ic' }, '🌙'), h('h3', `מחר מזמינים מ: ${tmr.map(x => x.s.name).join(', ')}`)),
          h('div', { class: 'mo-w-rows' }, tmr.map(x => h('div', { class: 'mo-w-row' }, emojiDot(x.s.emoji), h('span', { class: 'grow' }, x.s.name),
            ui.pill(`${x.n} ברשימה`, 'gold'), x.s.cutoff ? ui.pill(`עד ${x.s.cutoff}`, '') : null))),
          h('p', { class: 'muted mo-w-p' }, 'אפשר לשלוח כבר עכשיו, שיהיה מוכן לבוקר.'),
          h('button', { class: 'btn ghost block', type: 'button', onClick: () => ctx.nav('orders') }, '🧺 לרשימה')) });
      }
    }
    // (b) cart summary
    if (cart.length) {
      const people = whoAdded(cart);
      const nSup = new Set(cart.map(c => c.supplierId).filter(id => id && ctx.store.get('suppliers', id))).size;
      out.push({ order: 45, el: h('div', { class: 'card m-orders mo-w mo-w-cart', role: 'button', tabindex: '0', onClick: () => ctx.nav('orders') },
        h('div', { class: 'row' }, h('span', { class: 'mo-w-big' }, '🧺'),
          h('div', { class: 'grow' }, h('b', `ברשימה: ${cart.length === 1 ? 'פריט אחד' : cart.length + ' פריטים'}${nSup ? ` אצל ${nSup === 1 ? 'ספק אחד' : nSup + ' ספקים'}` : ''}`),
            h('div', { class: 'muted mo-w-names' }, cart.slice().sort((a, b) => String(b.addedAt || b._at).localeCompare(String(a.addedAt || a._at))).slice(0, 4).map(c => c.name).join(' · '))),
          h('div', { class: 'mo-stack' }, people.slice(0, 3).map(p => personAvatar(ctx, p.name, p.id, 'sm'))),
          h('span', { class: 'mo-chev', 'aria-hidden': 'true' }, '‹'))) });
    }
    // (c) not received
    const late = orders.filter(o => o.status === 'sent' && Date.now() - new Date(o.sentAt).getTime() > 86400000);
    if (late.length) {
      const names = [...new Set(late.map(o => o.supplierName))];
      out.push({ order: 22, el: h('div', { class: 'card warn m-orders mo-w' },
        h('div', { class: 'card-head' }, h('span', { class: 'mo-w-ic' }, '📦'), h('h3', late.length === 1 ? `הזמנה מ${names[0]} עוד לא סומנה כהתקבלה` : `${late.length} הזמנות עוד לא סומנו כהתקבלו`)),
        h('p', { class: 'muted' }, late.length === 1 ? `נשלחה ${ui.relTime(late[0].sentAt)} ע״י ${firstName(late[0].sentBy) || '—'}. הגיעה? חסר משהו?` : names.join(', ')),
        h('button', { class: 'btn ghost block', type: 'button', onClick: () => ctx.nav('orders/history') }, 'לסימון קבלה ←')) });
    }
    return out;
  } catch (e) { console.error('orders widgets', e); return []; }
}
