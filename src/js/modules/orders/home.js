// The cards on the home screen.
import * as ui from '../../ui/index.js';
import { firstName } from './text.js';
import { allSups, cartList } from './data.js';
import { dowNow, isOrderDay, minsToCutoff } from './days.js';
import { chevron, timeLeft } from './parts.js';
const { h } = ui;

const head = (icon, title, cls = '') => h('div', { class: 'card-head' }, ui.icon(icon, 'mo-w-ic ' + cls), h('h3', title));
const row = (name, ...sub) => h('div', { class: 'mo-w-row' }, h('b', name), h('div', { class: 'mo-when' }, sub));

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
      out.push({ order: urgent ? 12 : 30, el: h('div', { class: 'card m-orders mo-w' },
        head('calendar', 'מזמינים היום'),
        todays.map(x => row(x.s.name, x.n ? `${x.n} ברשימה` : 'עוד לא הוזמן',
          x.m != null && [` · עד ${x.s.cutoff}`, timeLeft(x.m)])),
        h('button', { class: 'btn block' + (urgent ? ' primary' : ''), type: 'button', onClick: () => ctx.nav('orders') }, 'לרשימה ולשליחה')) });
    }
    // (a2) evening / night shift: tomorrow's order day, for suppliers that already have lines waiting
    const hr = new Date().getHours();
    if (hr >= 14) {
      const shown = new Set(todays.map(x => x.s.id));
      const tmr = sups.filter(s => !shown.has(s.id) && isOrderDay(s, (dowNow() + 1) % 7))
        .map(s => ({ s, n: cart.filter(c => c.supplierId === s.id).length })).filter(x => x.n);
      if (tmr.length) {
        out.push({ order: 40, el: h('div', { class: 'card m-orders mo-w' },
          head('calendar-clock', 'מזמינים מחר'),
          tmr.map(x => row(x.s.name, `${x.n} ברשימה${x.s.cutoff ? ` · עד ${x.s.cutoff}` : ''}`)),
          h('p', { class: 'mo-when mo-w-p' }, 'אפשר לשלוח כבר עכשיו, שיהיה מוכן לבוקר.'),
          h('button', { class: 'btn block', type: 'button', onClick: () => ctx.nav('orders') }, 'לרשימה')) });
      }
    }
    // (b) cart summary
    if (cart.length) {
      const nSup = new Set(cart.map(c => c.supplierId).filter(id => id && ctx.store.get('suppliers', id))).size;
      out.push({ order: 45, el: h('div', { class: 'card m-orders mo-w mo-w-cart', role: 'button', tabindex: '0', onClick: () => ctx.nav('orders') },
        h('div', { class: 'row' }, ui.icon('basket', 'mo-w-ic'),
          h('div', { class: 'grow' }, h('b', `ברשימה: ${cart.length === 1 ? 'פריט אחד' : cart.length + ' פריטים'}${nSup ? ` אצל ${nSup === 1 ? 'ספק אחד' : nSup + ' ספקים'}` : ''}`),
            h('div', { class: 'mo-when mo-w-names' }, cart.slice().sort((a, b) => String(b.addedAt || b._at).localeCompare(String(a.addedAt || a._at))).slice(0, 4).map(c => c.name).join(' · '))),
          chevron())) });
    }
    // (c) not received
    const late = orders.filter(o => o.status === 'sent' && Date.now() - new Date(o.sentAt).getTime() > 86400000);
    if (late.length) {
      const names = [...new Set(late.map(o => o.supplierName))];
      out.push({ order: 22, el: h('div', { class: 'card m-orders mo-w' },
        head('package', late.length === 1 ? `הזמנה מ${names[0]} עוד לא סומנה כהתקבלה` : `${late.length} הזמנות עוד לא סומנו כהתקבלו`, 'mo-warn'),
        h('p', { class: 'mo-when mo-w-p' }, late.length === 1 ? `נשלחה ${ui.relTime(late[0].sentAt)} ע״י ${firstName(late[0].sentBy) || '—'}. הגיעה? חסר משהו?` : names.join(', ')),
        h('button', { class: 'btn block', type: 'button', onClick: () => ctx.nav('orders/history') }, 'לסימון קבלה')) });
    }
    return out;
  } catch (e) { console.error('orders widgets', e); return []; }
}
