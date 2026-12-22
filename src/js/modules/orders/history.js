// Past orders: numbers of the month and a card for every order.
import * as ui from '../../ui/index.js';
import { firstName, guessEmoji, norm } from './text.js';
import { supOf } from './data.js';
import { emojiDot, personAvatar, qtyEl } from './parts.js';
import { addMany } from './cart.js';
import { addMissing, missingOf, openReceive } from './receive.js';
import { cancelTwin, mayCancel, twinOf } from './sent.js';
const { h, mount, fmtQty } = ui;

const view = { histSup: 'all', histAll: false }; // stays while moving between screens

export function renderHistory(body, ctx) {
  const stats = h('div'), chips = h('div', { class: 'chips mo-hscroll' }), list = h('div');
  mount(body, stats, chips, list);
  const paint = () => {
    const y = window.scrollY;
    const orders = ctx.store.list('orders').sort((a, b) => String(b.sentAt).localeCompare(String(a.sentAt)));
    if (!orders.length) {
      mount(stats); mount(chips);
      mount(list, ui.empty('🧾', 'עוד לא נשלחו הזמנות. כל הזמנה שיוצאת בווצאפ נשמרת כאן, עם מי שלח ומה הגיע בפועל.',
        h('button', { class: 'btn primary', type: 'button', onClick: () => ctx.nav('orders') }, '🧺 לרשימה')));
      window.scrollTo(0, y);
      return;
    }
    const ws = new Date(ui.parseISO(ui.weekStart())).getTime();
    const week = orders.filter(o => new Date(o.sentAt).getTime() >= ws).length;
    const waiting = orders.filter(o => o.status === 'sent').length;
    const since = Date.now() - 30 * 86400000;
    const tally = new Map();
    for (const o of orders) {
      if (new Date(o.sentAt).getTime() < since) continue;
      for (const l of o.lines || []) {
        const k = l.productId || norm(l.name);
        const t = tally.get(k) || { name: l.name, n: 0, qty: 0, unit: l.unit, emoji: l.productId && (ctx.store.get('products', l.productId) || {}).emoji };
        t.n++; t.qty += Number(l.qty) || 0; tally.set(k, t);
      }
    }
    const top = [...tally.values()].sort((a, b) => b.n - a.n || b.qty - a.qty).slice(0, 5);
    const max = top.length ? top[0].n : 1;
    mount(stats, h('div', { class: 'card mo-stats' },
      h('div', { class: 'kpis' },
        h('div', { class: 'kpi' }, h('b', String(week)), h('span', 'הזמנות השבוע')),
        h('div', { class: 'kpi' + (waiting ? ' warn' : '') }, h('b', String(waiting)), h('span', 'מחכות לקבלה')),
        h('div', { class: 'kpi' }, h('b', String(orders.filter(o => new Date(o.sentAt).getTime() >= since).length)), h('span', '30 יום'))),
      top.length ? h('div', { class: 'mo-top' }, h('div', { class: 'mo-top-t' }, '🏆 הכי מוזמנים בחודש האחרון'),
        top.map(t => h('div', { class: 'mo-bar' }, h('span', { class: 'mo-bar-n' }, `${t.emoji || guessEmoji(t.name) || '📦'} ${t.name}`),
          h('span', { class: 'mo-bar-track' }, h('i', { style: { width: Math.max(8, (t.n / max) * 100) + '%' } })), h('b', { class: 'num' }, `×${t.n}`)))) : null));
    const supIds = [...new Set(orders.map(o => o.supplierId))];
    if (view.histSup !== 'all' && !supIds.includes(view.histSup)) view.histSup = 'all';
    mount(chips, h('button', { class: 'chip' + (view.histSup === 'all' ? ' on' : ''), type: 'button', onClick: () => { view.histSup = 'all'; paint(); } }, 'כל הספקים'),
      supIds.map(id => { const o = orders.find(x => x.supplierId === id); const s = supOf(ctx, id); return h('button', { class: 'chip' + (view.histSup === id ? ' on' : ''), type: 'button', onClick: () => { view.histSup = id; paint(); } }, (s && s.emoji) || o.supplierEmoji || '🚚', ' ', (s && s.name) || o.supplierName); }));
    const shown = orders.filter(o => view.histSup === 'all' || o.supplierId === view.histSup);
    const lim = view.histAll ? shown : shown.slice(0, 30);
    mount(list, lim.map(o => orderCard(ctx, o, orders)),
      shown.length > lim.length && h('button', { class: 'btn ghost block', type: 'button', onClick: () => { view.histAll = true; paint(); } }, `להציג עוד ${shown.length - lim.length}`));
    window.scrollTo(0, y);
  };
  const off = ctx.store.on(['orders', 'suppliers'], paint);
  paint();
  return () => off();
}
const STATUS = { sent: ['📨 נשלחה', 'info'], received: ['✓ התקבלה', 'ok'], partial: ['⚠️ הגיעה חלקית', 'warn'] };
function orderCard(ctx, o, orders) {
  const s = supOf(ctx, o.supplierId);
  const [st, sk] = STATUS[o.status] || STATUS.sent;
  const miss = missingOf(o), twin = twinOf(o, orders);
  const old = o.status === 'sent' && Date.now() - new Date(o.sentAt).getTime() > 86400000;
  return h('div', { class: 'card mo-order' + (old ? ' old' : '') },
    h('div', { class: 'row' }, emojiDot((s && s.emoji) || o.supplierEmoji, ''),
      h('div', { class: 'grow' }, h('b', (s && s.name) || o.supplierName || 'ספק'),
        h('div', { class: 'muted mo-o-meta' }, personAvatar(ctx, o.sentBy, o.sentById, 'xs'),
          h('span', `${firstName(o.sentBy) || '—'} · ${Date.now() - new Date(o.sentAt).getTime() < 12 * 3600000 ? ui.relTime(o.sentAt) : ui.fmtDateTime(o.sentAt)}`))),
      ui.pill(st, sk)),
    twin && h('div', { class: 'mo-twin' }, `⚠️ גם ${firstName(twin.other.sentBy) || 'מישהו'} שלח/ה את אותם פריטים (${ui.fmtDateTime(twin.other.sentAt)})`,
      twin.extra && o.status === 'sent' && (mayCancel(ctx, o)
        ? h('button', { class: 'btn ghost sm', type: 'button', onClick: () => cancelTwin(ctx, o.id) }, 'לבטל את הכפולה')
        : h('small', `${firstName(o.sentBy) || 'מי ששלח/ה'} או מנהל/ת יכולים לבטל את הכפולה`))),
    o.deliveryDate ? h('div', { class: 'mo-o-del' }, `🚚 לאספקה: ${ui.fmtDayDate(o.deliveryDate)}`) : null,
    h('ul', { class: 'mo-o-lines' }, (o.lines || []).map(l => h('li', { class: l.recv ? 'r-' + l.recv : '' },
      h('span', { class: 'grow' }, l.name, l.note ? h('small', { class: 'muted' }, ` (${l.note})`) : null),
      h('b', qtyEl(l.qty, l.unit)),
      l.recv === 'ok' && h('span', { class: 'mo-r ok' }, '✓'),
      l.recv === 'missing' && h('span', { class: 'mo-r bad' }, 'חסר'),
      l.recv === 'partial' && h('span', { class: 'mo-r warn' }, `הגיע ${fmtQty(l.recvQty || 0)}`)))),
    o.issues ? h('p', { class: 'mo-o-issues' }, '📝 ' + o.issues) : null,
    o.receivedAt ? h('p', { class: 'muted mo-o-recv' }, `נקלט ע״י ${o.receivedBy || '—'} · ${ui.fmtDateTime(o.receivedAt)}`) : null,
    h('div', { class: 'row wrap mo-o-acts' },
      o.status === 'sent' && h('button', { class: 'btn primary sm', type: 'button', onClick: () => openReceive(ctx, o) }, '📦 התקבלה'),
      o.status !== 'sent' && h('button', { class: 'btn ghost sm', type: 'button', onClick: () => openReceive(ctx, o) }, '✎ עדכון קבלה'),
      miss.length > 0 && !o.missingAddedAt && h('button', { class: 'btn gold sm', type: 'button', onClick: () => addMissing(ctx, o) }, `➕ להוסיף חסרים לרשימה (${miss.length})`),
      miss.length > 0 && o.missingAddedAt ? ui.pill('החסרים נוספו לרשימה ✓', 'ok') : null,
      h('button', { class: 'btn ghost sm', type: 'button', onClick: () => reorder(ctx, o) }, '🔁 להזמין שוב')));
}
function reorder(ctx, o) {
  addMany(ctx, (o.lines || []).map(l => ({ productId: l.productId && ctx.store.get('products', l.productId) ? l.productId : null, name: l.name, qty: l.qty, unit: l.unit, supplierId: o.supplierId, note: l.note })),
    (o.lines || []).length === 1 ? 'פריט אחד מההזמנה הועתק לרשימה ✓' : `${(o.lines || []).length} פריטים מההזמנה הועתקו לרשימה ✓`);
  ctx.nav('orders');
}
