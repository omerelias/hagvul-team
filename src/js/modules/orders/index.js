// הזמנות סחורה: the shared ordering list.
// One cart document per line (its id = the product's id, or made from the text for things not in the catalog), live for everyone.
import * as ui from '../../ui/index.js';
import { cartList, findLikely } from './data.js';
import { parseOne } from './text.js';
import { addToCart } from './cart.js';
import { openQuickSheet } from './quickadd.js';
import { openCount } from './count.js';
import { renderList } from './list.js';
import { renderCatalog } from './catalog.js';
import { renderSuppliers } from './suppliers.js';
import { renderHistory } from './history.js';
import { widgets } from './home.js';
import { resumePending, watchTwins } from './sent.js';
const { h, mount } = ui;

const TABS = [
  { id: 'list', label: 'הרשימה' },
  { id: 'catalog', label: 'קטלוג' },
  { id: 'suppliers', label: 'ספקים' },
  { id: 'history', label: 'היסטוריה' },
];
const SCREENS = { list: renderList, catalog: renderCatalog, suppliers: renderSuppliers, history: renderHistory };

export default {
  id: 'orders', title: 'הזמנות סחורה',
  render(root, ctx) {
    const tab = SCREENS[ctx.params[0]] ? ctx.params[0] : 'list';
    const wrap = h('div', { class: 'm-orders' });
    const body = h('div', { class: 'mo-body mo-' + tab });
    let tabsEl = null;
    const paintTabs = () => {
      const n = cartList(ctx).length;
      const w = ctx.store.list('orders').filter(o => o.status === 'sent').length;
      const t = ui.tabs(TABS.map(x => ({ ...x, badge: x.id === 'list' ? n || null : x.id === 'history' ? w || null : null })), tab,
        id => ctx.nav(id === 'list' ? 'orders' : 'orders/' + id));
      tabsEl ? tabsEl.replaceWith(t) : wrap.prepend(t);
      tabsEl = t;
    };
    mount(root, wrap);
    wrap.appendChild(body);
    paintTabs();
    const off = ctx.store.on(['cart', 'orders'], paintTabs);
    const stop = SCREENS[tab](body, ctx);
    const t = setTimeout(() => resumePending(ctx), 300), unwatch = watchTwins(ctx);
    return () => { off(); unwatch(); clearTimeout(t); stop && stop(); };
  },
  widgets,
  quick(ctx) { return [{ emoji: '🧺', label: 'להוסיף לרשימה', run: c => openQuickSheet(c || ctx) }]; },
  badge(ctx) { try { const n = cartList(ctx).length; return n || null; } catch { return null; } },
  addToCart,
  // for the board: "2 ארגזים, הקטנים" -> {qty:2, unit:'ארגז', name:'הקטנים'}; "חלב" -> the catalog's "חלב 3%" (only a clear winner)
  parseQty: str => parseOne(String(str || '').replace(/[,،;]/g, ' ')),
  matchProduct: (ctx, name) => { try { return findLikely(ctx, name); } catch { return null; } },
  openQuickAdd: openQuickSheet,
  openCount,
};
