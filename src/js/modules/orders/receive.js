// Goods arriving: ticking what came, what is missing, and putting the missing back on the list.
import * as ui from '../../ui/index.js';
import { firstName, r2 } from './text.js';
import { meOf, nowISO } from './data.js';
import { qtyEl, toastOnce } from './parts.js';
import { addMany } from './cart.js';
const { h, modal, confirmDialog } = ui;

export function missingOf(o) {
  return (o.lines || []).map(l => {
    if (l.recv === 'missing') return { ...l, miss: l.qty };
    if (l.recv === 'partial') return { ...l, miss: r2(Math.max(0, Number(l.qty) - (Number(l.recvQty) || 0))) };
    return null;
  }).filter(l => l && l.miss > 0);
}
export function addMissing(ctx, o) {
  o = o && ctx.store.get('orders', o.id);
  if (!o) { toastOnce('ההזמנה כבר לא קיימת', { kind: 'warn' }); return; }
  if (o.missingAddedAt) { toastOnce('החסרים כבר נוספו לרשימה'); return; }
  const miss = missingOf(o);
  if (!miss.length) return;
  addMany(ctx, miss.map(l => ({ productId: l.productId, name: l.name, qty: l.miss, unit: l.unit, supplierId: o.supplierId, note: l.note })), miss.length === 1 ? 'פריט אחד חזר לרשימה' : `${miss.length} חסרים חזרו לרשימה`,
    () => ctx.store.update('orders', o.id, { missingAddedAt: null }));
  ctx.store.update('orders', o.id, { missingAddedAt: nowISO() });
}
export function openReceive(ctx, o) {
  const st = (o.lines || []).map(l => ({ s: l.recv || 'ok', q: l.recvQty ?? '' }));
  const note = h('textarea', { rows: 2, placeholder: 'הערות: תוקף קצר, טמפ׳, מחיר לא נכון…' });
  note.value = o.issues || '';
  const rows = h('div', { class: 'rcv-rows' });
  const seg = (i, k, label) => h('button', { class: 'rcv-seg' + (st[i].s === k ? ' on ' + k : ''), type: 'button', 'aria-pressed': st[i].s === k ? 'true' : 'false', onClick: () => { st[i].s = k; paintRow(i); } }, label);
  const rowEls = [];
  const paintRow = i => {
    const l = o.lines[i];
    const qIn = st[i].s === 'partial' ? h('input', { class: 'rcv-q', type: 'text', inputmode: 'decimal', placeholder: 'כמה הגיע?', value: st[i].q, onInput: e => { st[i].q = e.target.value; } }) : null;
    const el = h('div', { class: 'rcv-row' },
      h('div', { class: 'row' }, h('b', { class: 'grow' }, l.name), h('span', { class: 'muted' }, qtyEl(l.qty, l.unit))),
      h('div', { class: 'rcv-segs' }, seg(i, 'ok', 'הגיע'), seg(i, 'partial', 'חלקי'), seg(i, 'missing', 'חסר')),
      qIn);
    if (rowEls[i]) rowEls[i].replaceWith(el); else rows.appendChild(el);
    rowEls[i] = el;
    if (qIn && !st[i].q) setTimeout(() => qIn.focus(), 30);
  };
  o.lines.forEach((_, i) => paintRow(i));
  const allOk = h('button', { class: 'mo-link', type: 'button', onClick: () => { st.forEach((x, i) => { x.s = 'ok'; paintRow(i); }); } }, 'הכול הגיע');
  const body = h('div', { class: 'm-orders rcv' },
    h('p', { class: 'muted' }, `עוברים על מה שהגיע מ${o.supplierName || 'הספק'}. מה שחסר, אפשר להחזיר לרשימה בלחיצה.`),
    h('div', { class: 'rcv-top' }, allOk), rows, h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'הערות'), note));
  modal({
    title: 'קבלת סחורה', body,
    actions: [
      { label: 'ביטול', kind: 'ghost' },
      { label: 'שמירה', kind: 'primary', onClick: async () => {
        const me = meOf(ctx), cur = ctx.store.get('orders', o.id);
        if (!cur) { toastOnce('ההזמנה בוטלה בינתיים', { kind: 'warn' }); return; }
        if (cur.receivedAt !== o.receivedAt && !(await confirmDialog(`${firstName(cur.receivedBy) || 'מישהו'} כבר סימן/ה מה הגיע, בזמן שמילאת. לשמור את הסימון שלך במקומו?`, { ok: 'כן, לשמור את שלי' }))) return false;
        const lines = o.lines.map((l, i) => {
          const x = { ...l, recv: st[i].s };
          if (st[i].s === 'partial') { const q = parseFloat(String(st[i].q).replace(',', '.')); x.recvQty = isNaN(q) ? 0 : q; if (x.recvQty >= Number(l.qty)) { x.recv = 'ok'; delete x.recvQty; } } else delete x.recvQty;
          return x;
        });
        const allGood = lines.every(l => l.recv === 'ok');
        const upd = ctx.store.update('orders', o.id, { lines, status: allGood ? 'received' : 'partial', receivedBy: me.name || '', receivedAt: nowISO(), issues: note.value.trim() });
        if (!upd) return;
        const miss = missingOf(upd);
        if (!miss.length) { toastOnce('הסחורה נקלטה', { kind: 'ok' }); return; }
        setTimeout(() => {
          const mm = modal({
            title: miss.length === 1 ? 'חסר פריט אחד' : `חסרו ${miss.length} פריטים`,
            body: h('div', { class: 'm-orders' }, h('ul', { class: 'mo-o-lines' }, miss.map(l => h('li', h('span', { class: 'grow' }, l.name), h('b', qtyEl(l.miss, l.unit))))),
              h('p', { class: 'muted' }, 'להחזיר אותם לרשימה כדי שלא נשכח?')),
            actions: [{ label: 'לא צריך', kind: 'ghost' }, { label: 'להוסיף חסרים לרשימה', kind: 'primary', onClick: () => addMissing(ctx, o) }],
          });
          return mm;
        }, 220);
      } },
    ],
  });
}
