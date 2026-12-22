// Everything a person can do to a post: write, "ראיתי", pin, edit, delete, share.
// Who may do what is decided by the server (hagvul_rule, 'posts'); canEdit/canPin mirror it, so that
// nothing is offered that would be refused.
import * as ui from '../../ui/index.js';
import { COL, KINDS, HANDOFF_FIELDS, lines, workDay, handoffText, missingText } from './posts.js';
import { findProduct } from './supply.js';
import { toast, pop, burst } from './feedback.js';

const { formDialog, confirmDialog, haptic } = ui;

export const canEdit = (ctx, p) => ctx.isManager() || (!!p.byId && p.byId === ctx.me().id); // also: delete
export const canPin = ctx => ctx.isManager();
const goneToast = () => toast('ההודעה כבר נמחקה', { kind: 'warn' });

export function newPost(ctx, fields) {
  const m = ctx.me();
  return ctx.store.put(COL, {
    kind: 'note', text: '', pinned: false, acks: [],
    by: m ? m.name : '', byId: m ? m.id : '', at: new Date().toISOString(), shiftDate: workDay(),
    ...fields,
  });
}
export function toggleAck(ctx, p, ev) {
  const m = ctx.me();
  const cur = ctx.store.get(COL, p.id); if (!cur) return;
  const set = new Set(cur.acks || []);
  const on = !set.has(m.id);
  on ? set.add(m.id) : set.delete(m.id);
  ctx.store.update(COL, p.id, { acks: [...set] });
  haptic(on ? 14 : 6);
  if (on && ev && ev.currentTarget) pop(ev.currentTarget);
  if (on && p.kind === 'praise' && ev) burst(ev.clientX, ev.clientY, 10);
}
export async function deletePost(ctx, p) {
  if (!await confirmDialog('למחוק את ההודעה מהלוח?', { danger: true, ok: 'מחיקה', title: 'מחיקה' })) return;
  const saved = ctx.store.get(COL, p.id);
  if (!saved) { goneToast(); return; }
  ctx.store.remove(COL, p.id);
  toast('נמחק', { action: 'ביטול', ms: 5000, onAction: () => {
    // the version the server deleted, with a "ראיתי" that arrived at the last moment: only an exact copy keeps its writer
    ctx.store.put(COL, ctx.store.list(COL, { includeDeleted: true }).find(x => x.id === p.id) || saved);
    toast('חזר ללוח 👌', { kind: 'ok' });
  } });
}
export function togglePin(ctx, p) {
  if (!ctx.store.update(COL, p.id, { pinned: !p.pinned })) { goneToast(); return; }
  toast(p.pinned ? 'הנעיצה בוטלה' : 'ננעץ בראש הלוח 📌', { kind: 'ok' });
}
export async function editPost(ctx, p) {
  let fields;
  if (p.kind === 'handoff') fields = HANDOFF_FIELDS.map(f => ({ key: f.key, label: `${f.emoji} ${f.label}`, type: 'textarea', rows: 2, value: p[f.key] || '' }));
  else if (p.kind === 'missing') fields = [{ key: 'item', label: 'מה חסר', value: p.item || '', required: true }, { key: 'note', label: 'כמה / הערה', value: p.note || '' }];
  else fields = [{ key: 'text', label: 'הטקסט', type: 'textarea', rows: 5, value: p.text || '', required: true }];
  const v = await formDialog('עריכה', fields, { ok: 'שמירה' });
  if (!v) return;
  // only what was changed here: the post may have moved on while the form was open
  const cur = ctx.store.get(COL, p.id), m = ctx.me(), patch = {};
  if (!cur) { goneToast(); return; }
  for (const f of fields) if (lines(v[f.key]) !== lines(f.value)) patch[f.key] = v[f.key];
  if (!Object.keys(patch).length) return;
  const next = { ...cur, ...patch };
  if (p.kind === 'handoff') {
    if (!HANDOFF_FIELDS.some(f => lines(next[f.key]))) { toast('מסירה ריקה לא נשמרת. אפשר למחוק אותה מהתפריט', { kind: 'warn' }); return; }
    patch.text = handoffText(next, cur.shiftName);
  }
  if (p.kind === 'missing') {
    patch.text = missingText(next.item, next.note);
    if ('item' in patch) { const prod = findProduct(ctx, next.item); patch.productId = prod ? prod.id : null; patch.supplierId = prod ? prod.supplierId || null : null; }
  }
  ctx.store.update(COL, p.id, { ...patch, editedAt: new Date().toISOString(), editedBy: m.name, editedById: m.id });
  toast('עודכן', { kind: 'ok' });
}
export function sharePost(ctx, p) {
  const k = KINDS[p.kind] || KINDS.note;
  const head = `${k.emoji} ${p.kind === 'note' ? '' : k.label + ' · '}${p.by || ''}`;
  ui.shareText(`${head}\n${p.text || ''}\n\n— מלוח הצוות, ${ctx.CONFIG.BAKERY}`, k.label);
}
