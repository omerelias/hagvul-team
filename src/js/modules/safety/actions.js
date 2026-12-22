// "ליקויים": what an inspection (or we) found, who takes care of it and until when.
import * as ui from '../../ui/index.js';
import { fullDate, looseDate, myName, actionsAll, canEdit, change, saveEdit } from './common.js';
import { countdown } from './status.js';
import { pill, num, closeSheetOf, delButton, confetti } from './dom.js';
const { h, mount, toast } = ui;

async function editAction(ctx, a) {
  const store = ctx.store;
  const emps = ctx.employees();
  const all = !a || canEdit(ctx, a); // someone else's: only who takes care of it, and notes
  const v = await ui.formDialog(!a ? 'ליקוי / משימה חדשה' : all ? 'עריכת ליקוי' : a.title, [
    all && { key: 'title', label: 'מה צריך לעשות', value: a && a.title, required: true, autofocus: !a, placeholder: 'להחליף ידית במקרר' },
    all && { key: 'ref', label: 'סעיף', value: a && a.ref, half: true, dir: 'ltr', placeholder: '2.3' },
    all && { key: 'due', label: 'עד תאריך', type: 'date', value: a ? a.due : ui.addDays(ui.todayISO(), 14), half: true },
    { key: 'owner', label: 'אחראי/ת', type: 'select', value: a ? a.owner || '' : '', options: [{ value: '', label: '— בלי —' }, ...emps.map(e => ({ value: e.id, label: e.name }))] },
    { key: 'note', label: 'הערות', type: 'textarea', rows: 2, value: a && a.note },
  ].filter(Boolean), { extra: a && ctx.isManager() ? delButton('מחיקה', `למחוק את "${a.title}"?`, () => store.remove('actions', a.id)) : null });
  if (!v) return;
  const vals = { ...v, owner: v.owner || null };
  if (a) { if (!saveEdit(store, 'actions', a, vals)) return; }
  else store.put('actions', { status: 'open', ...vals });
  toast('נשמר', { kind: 'ok' });
}
async function closeAction(ctx, a) {
  const v = await ui.formDialog('✓ סגירת ליקוי', [
    { key: 'doneAt', label: 'תאריך ביצוע', type: 'date', value: ui.todayISO() },
    { key: 'note', label: 'מה נעשה? (לא חובה)', type: 'textarea', rows: 2, value: a.note || '', placeholder: 'הוחלף וצולם' },
  ], { ok: '✓ בוצע' });
  if (!v) return;
  const done = change(ctx.store, 'actions', a.id, { status: 'done', doneAt: v.doneAt || ui.todayISO(), doneBy: myName(ctx), note: v.note });
  if (!done) return;
  ui.haptic(20);
  const left = actionsAll(ctx.store).filter(x => x.status !== 'done').length;
  if (!left) { confetti(); toast('🏆 כל הליקויים מהביקורת טופלו!', { kind: 'ok', ms: 4500 }); }
  else toast(`👏 נסגר. נשארו ${left}`, { kind: 'ok' });
}
async function pickOwner(ctx, a) {
  const emps = ctx.employees();
  const body = h('div', { class: 'm-safety owners' }, emps.length ? emps.map(e => h('button', { class: 'own-btn' + (a.owner === e.id ? ' on' : ''), onClick: ev => {
    const ok = change(ctx.store, 'actions', a.id, { owner: e.id }); closeSheetOf(ev.currentTarget); if (ok) toast(`${e.name} אחראי/ת ✓`, { kind: 'ok' });
  } }, ui.avatar(e.name, e.color), h('span', e.name))) : ui.empty('👥', 'אין עובדים ברשימה'));
  ui.modal({ title: 'מי אחראי/ת?', body });
}

export function renderActions(el, ctx) {
  const store = ctx.store;
  const all = actionsAll(store);
  const open = all.filter(a => a.status !== 'done');
  const done = all.filter(a => a.status === 'done').sort((a, b) => String(b.doneAt || '').localeCompare(String(a.doneAt || '')));
  const pct = all.length ? done.length / all.length : 0;
  const latest = open.map(a => a.due).filter(Boolean).sort().pop();
  const b = ctx.business(), biz = [b.inspectionOffice, b.inspectionOffice && b.inspectionDate && ' · ', b.inspectionDate && num(looseDate(b.inspectionDate))].filter(Boolean);
  const header = !all.length ? null : h('div', { class: 'card framed act-head' },
    h('div', { class: 'row' },
      h('span', { class: 'ah-ico' }, '🏛️'),
      h('div', { class: 'grow' }, h('b', 'ביקורת משרד הבריאות'), biz.length ? h('div', { class: 'muted' }, biz) : null),
      h('div', { class: 'ah-n' }, num(`${done.length}/${all.length}`), h('small', 'טופלו'))),
    h('div', { class: 'pbar' }, h('i', { style: { width: (pct * 100).toFixed(0) + '%' } })),
    h('div', { class: 'muted', style: { marginTop: '6px' } }, open.length ? `נשארו ${open.length} לסגירה${latest ? ' · האחרון עד ' + fullDate(latest) : ''}` : '🏆 הכול טופל — מוכנים לביקורת הבאה'));

  const cards = open.map(a => {
    const cd = countdown(a.due);
    const owner = a.owner ? store.get('employees', a.owner) : null;
    return h('div', { class: 'card act ' + (cd.kind === 'bad' ? 'urgent' : cd.kind === 'warn' ? 'soon' : '') },
      h('div', { class: 'row', style: { gap: '6px' } }, a.ref ? pill(h('span', 'סעיף ', num(a.ref)), 'info') : null, h('span', { class: 'grow' }), pill(cd.text, cd.kind)),
      h('h3', { class: 'act-t' }, a.title),
      h('div', { class: 'act-meta' },
        a.due ? h('span', '📅 עד ', ui.fmtDayDate(a.due).split(' ')[0], ' ', num(fullDate(a.due))) : null,
        h('button', { class: 'own', onClick: () => pickOwner(ctx, a) }, owner ? [ui.avatar(owner.name, owner.color), owner.name] : '👤 + אחראי/ת')),
      a.note ? h('div', { class: 'act-note' }, a.note) : null,
      h('div', { class: 'row wrap', style: { gap: '8px', marginTop: '10px' } },
        h('button', { class: 'btn primary sm', onClick: () => closeAction(ctx, a) }, '✓ בוצע'),
        h('button', { class: 'btn ghost sm', onClick: () => editAction(ctx, a) }, 'עריכה'),
        owner && owner.phone ? h('button', { class: 'btn wa sm', onClick: () => ui.openWhatsApp(owner.phone, `היי ${owner.name.split(' ')[0]} 🙂 תזכורת מהמאפייה:\n${a.title}${a.ref ? ` (סעיף ${a.ref})` : ''}\nעד ${a.due ? fullDate(a.due) : '—'} · ${cd.text}`) }, '📲 תזכורת') : null));
  });
  const doneEl = done.length ? h('details', { class: 'done-box' },
    h('summary', `✓ בוצעו (${done.length})`),
    h('div', { class: 'card' }, done.map(a => h('div', { class: 'li' },
      h('span', { class: 'check on' }, '✓'),
      h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, a.ref ? h('span', { class: 'muted' }, num(a.ref), ' · ') : null, a.title),
        h('div', { class: 'li-sub' }, 'בוצע', a.doneAt ? [' ', num(fullDate(a.doneAt))] : '', a.doneBy ? ` · ${a.doneBy}` : '', a.note ? ` · ${a.note}` : '')),
      h('button', { class: 'btn ghost sm', onClick: () => { if (change(store, 'actions', a.id, { status: 'open', doneAt: null, doneBy: null, doneById: null })) toast('הוחזר לפתוחים'); } }, 'החזרה'))))) : null;
  mount(el, header,
    h('button', { class: 'btn ghost block', style: { marginBottom: '12px' }, onClick: () => editAction(ctx, null) }, '+ ליקוי / משימה'),
    open.length ? cards : all.length ? h('div', { class: 'card good' }, h('div', { class: 'empty', style: { padding: '18px' } }, h('div', { class: 'empty-emoji' }, '🏆'), h('p', 'אין ליקויים פתוחים. כל הכבוד!'))) : ui.empty('🛠️', 'אין ליקויים פתוחים. כשמגיע דוח ביקורת — מכניסים כאן כל סעיף עם תאריך יעד.'),
    doneEl);
}
