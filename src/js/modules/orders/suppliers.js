// The suppliers screen, and the supplier form (managers).
import * as ui from '../../ui/index.js';
import { clean, guessEmoji } from './text.js';
import { allProds, allSups, byName, cartList, edited } from './data.js';
import { dowNow, isOrderDay, openToday } from './days.js';
import { chevron, supSign, supWhen, toastOnce, waIcon } from './parts.js';
const { h, mount, formDialog, confirmDialog } = ui;

export function renderSuppliers(body, ctx) {
  const list = h('div');
  const fab = ctx.isManager() ? h('button', { class: 'fab', type: 'button', 'aria-label': 'ספק חדש', onClick: () => editSupplier(ctx, null) }, ui.icon('plus')) : null;
  mount(body, list, fab);
  const paint = () => {
    const y = window.scrollY;
    const sups = allSups(ctx).sort((a, b) => openToday(b) - openToday(a) || byName(a, b));
    const prods = allProds(ctx), cart = cartList(ctx);
    if (!sups.length) {
      mount(list, ui.empty('truck', 'עוד אין ספקים. מוסיפים פעם אחת (שם, טלפון, ימי הזמנה) ומעכשיו שולחים הזמנה בלחיצה.',
        ctx.isManager() ? h('button', { class: 'btn primary', type: 'button', onClick: () => editSupplier(ctx, null) }, 'ספק ראשון') : h('p', { class: 'muted' }, 'מנהל יכול להוסיף ספקים.')));
      window.scrollTo(0, y);
      return;
    }
    const today = dowNow();
    mount(list, sups.map(s => {
      const np = prods.filter(p => p.supplierId === s.id).length;
      const nc = cart.filter(c => c.supplierId === s.id).length;
      const info = [ui.plural(np, 'מוצר אחד', 'מוצרים'), s.minOrder && `מינימום ${s.minOrder}`].filter(Boolean).join(' · ');
      return h('div', { class: 'card mo-sup' },
        h('div', { class: 'mo-sup-head' }, supSign(s),
          h('div', { class: 'grow' }, h('h3', s.name), supWhen(s), h('div', { class: 'mo-when' }, info)),
          ctx.isManager() && h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'עריכה', onClick: () => editSupplier(ctx, s) }, ui.icon('pencil'))),
        h('div', { class: 'mo-days' }, ui.DAYS_SHORT.map((d, i) => h('span', { class: 'mo-day' + (isOrderDay(s, i) ? ' on' : '') + (i === today ? ' now' : '') }, d))),
        s.note ? h('p', { class: 'mo-sup-note' }, s.note) : null,
        h('div', { class: 'mo-sup-foot' },
          h('div', { class: 'grow' }, s.contact && h('div', s.contact), s.phone ? h('div', { class: 'num' }, s.phone)
            : ctx.isManager() ? h('button', { class: 'mo-link mo-pill-btn', type: 'button', onClick: () => editSupplier(ctx, s) }, 'חסר טלפון · להוסיף') : h('div', { class: 'mo-warn' }, 'חסר טלפון')),
          s.phone && h('a', { class: 'icon-btn', href: 'tel:' + String(s.phone).replace(/[^\d+]/g, ''), 'aria-label': 'חיוג' }, ui.icon('phone')),
          s.phone && h('button', { class: 'icon-btn mo-wa', type: 'button', 'aria-label': 'ווצאפ', onClick: () => ui.openWhatsApp(s.phone, '') }, waIcon()),
          nc ? h('button', { class: 'mo-link', type: 'button', onClick: () => ctx.nav('orders') }, `${nc} ברשימה`, chevron()) : null));
    }));
    window.scrollTo(0, y);
  };
  const off = ctx.store.on(['suppliers', 'products', 'cart'], paint);
  paint();
  return () => off();
}

export async function editSupplier(ctx, s) {
  const del = s ? h('button', { class: 'btn danger ghost block', type: 'button', onClick: async e => {
    const modalEl = e.currentTarget.closest('.modal');
    const np = allProds(ctx).filter(p => p.supplierId === s.id);
    if (!(await confirmDialog(`למחוק את ${s.name}?${np.length ? ` ${np.length} המוצרים שלו יישארו בקטלוג תחת "בלי ספק".` : ''}`, { danger: true, ok: 'מחיקה' }))) return;
    const nc = cartList(ctx).filter(c => c.supplierId === s.id);
    const keep = clean(ctx.store.get('suppliers', s.id) || s);
    np.forEach(p => ctx.store.update('products', p.id, { supplierId: null }));
    nc.forEach(c => ctx.store.update('cart', c.id, { supplierId: null }));
    ctx.store.remove('suppliers', s.id);
    toastOnce(`${s.name} נמחק${nc.length ? nc.length === 1 ? ' · פריט אחד ברשימה עבר ל"בלי ספק"' : ` · ${nc.length} פריטים ברשימה עברו ל"בלי ספק"` : ''}`, {
      ms: 6000, action: 'ביטול',
      onAction: () => {
        ctx.store.put('suppliers', keep);
        // what someone gave to another supplier meanwhile stays there
        for (const [col, list] of [['products', np], ['cart', nc]]) for (const x of list) { const cur = ctx.store.get(col, x.id); if (cur && !cur.supplierId) ctx.store.update(col, x.id, { supplierId: s.id }); }
        toastOnce(`${s.name} חזר`, { kind: 'ok' });
      },
    });
    modalEl && modalEl.querySelector('.modal-head .icon-btn').click();
  } }, ui.icon('trash'), 'מחיקת הספק') : null;
  const cur = s || { days: [], emoji: '' };
  const v = await formDialog(s ? 'עריכת ספק' : 'ספק חדש', [
    { key: 'name', label: 'שם הספק', value: cur.name || '', required: true, autofocus: !s, placeholder: 'למשל: טחנת קמח' },
    { key: 'emoji', label: 'אימוג׳י', value: cur.emoji || '', half: true, placeholder: 'אוטומטי' },
    { key: 'contact', label: 'איש קשר', value: cur.contact || '', half: true, placeholder: 'למשל: משה' },
    { key: 'phone', label: 'טלפון (ווצאפ)', type: 'tel', dir: 'ltr', value: cur.phone || '', placeholder: '050-0000000' },
    { key: 'days', label: 'ימי הזמנה', type: 'days', value: (cur.days || []).map(Number) },
    { key: 'cutoff', label: 'להזמין עד שעה', type: 'time', value: cur.cutoff || '', half: true },
    { key: 'minOrder', label: 'מינימום הזמנה', value: cur.minOrder || '', half: true, placeholder: 'למשל: 500 ₪' },
    { key: 'note', label: 'הערות', type: 'textarea', rows: 2, value: cur.note || '', placeholder: 'שעות פריקה, תשלום, מה לבדוק בקבלה…' },
  ], { ok: s ? 'שמירה' : 'הוספה', extra: del && h('div', { class: 'm-orders mo-extra' }, del) });
  if (!v) return;
  const data = { ...v, emoji: v.emoji || guessEmoji(v.name) || '🚚' };
  const saved = s ? ctx.store.update('suppliers', s.id, edited({ ...s, days: (s.days || []).map(Number) }, data)) : ctx.store.put('suppliers', data);
  if (!saved) { toastOnce(`${s.name} כבר נמחק`, { kind: 'warn' }); return; }
  toastOnce(s ? 'נשמר' : `${saved.name} נוסף`, { kind: 'ok' });
}
