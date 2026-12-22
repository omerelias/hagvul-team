// "בדיקות": the list of checks itself. Managers only.
import * as ui from '../../ui/index.js';
import { AREAS, AREA, FREQ, WHEN, nowISO, areaOf, checksAll, isDaily, saveEdit } from './common.js';
import { pill, num, delButton } from './dom.js';
const { h, mount, toast } = ui;

export async function editCheck(ctx, c) {
  const store = ctx.store;
  const v = await ui.formDialog(c ? 'עריכת בדיקה' : 'בדיקה חדשה', [
    { key: 'title', label: 'מה בודקים', value: c && c.title, required: true, autofocus: !c, placeholder: 'רצפת חדר הקמח נקייה' },
    { key: 'area', label: 'אזור', type: 'select', value: c ? c.area : AREAS[0].id, options: AREAS.map(a => ({ value: a.id, label: `${a.emoji} ${a.id}` })) },
    { key: 'freq', label: 'תדירות', type: 'select', value: c ? c.freq || 'daily' : 'daily', half: true, options: Object.entries(FREQ).map(([value, label]) => ({ value, label })) },
    { key: 'when', label: 'מתי', type: 'select', value: c ? c.when || 'any' : 'any', half: true, options: Object.entries(WHEN).map(([value, label]) => ({ value, label })) },
    { key: 'ref', label: 'סעיף בדוח (לא חובה)', value: c && c.ref, dir: 'ltr', placeholder: '2.3', half: true },
  ], { extra: c ? delButton('מחיקת הבדיקה', `למחוק את "${c.title}"? הסימונים הישנים יישארו ביומן.`, () => store.remove('checks', c.id)) : null });
  if (!v) return;
  const order = c && c.area === v.area ? c.order : Math.max(0, ...store.list('checks').filter(x => x.area === v.area).map(x => x.order || 0)) + 1;
  if (c) { if (!saveEdit(store, 'checks', c, { ...v, order })) return; }
  else store.put('checks', { createdAt: nowISO(), ...v, order });
  toast('נשמר', { kind: 'ok' });
}

export function renderSetup(el, ctx) {
  const checks = checksAll(ctx.store);
  const mgr = ctx.isManager();
  const byArea = AREAS.map(a => a.id).concat([...new Set(checks.map(c => c.area))].filter(a => !AREA[a]));
  mount(el,
    mgr ? h('button', { class: 'btn primary block', style: { marginBottom: '6px' }, onClick: () => editCheck(ctx, null) }, '+ בדיקה חדשה')
      : h('div', { class: 'card' }, h('p', { class: 'muted' }, 'רק מנהלים יכולים לשנות את רשימת הבדיקות.')),
    h('p', { class: 'muted tip' }, `${checks.length} בדיקות · ${checks.filter(isDaily).length} יומיות · ${checks.filter(c => c.freq === 'weekly').length} שבועיות · ${checks.filter(c => c.freq === 'monthly').length} חודשיות`),
    !checks.length ? ui.empty('📋', 'אין עדיין בדיקות.') : null,
    byArea.map(a => {
      const list = checks.filter(c => (c.area || 'כללי') === a);
      if (!list.length) return null;
      return ui.section(`${areaOf(a).emoji} ${a}`, h('div', { class: 'card ck-card' }, list.map(c => h('button', { class: 'set-li', disabled: !mgr, onClick: () => editCheck(ctx, c) },
        h('span', { class: 'grow' }, h('span', { class: 'set-t' }, c.title),
          h('span', { class: 'set-p' }, pill(FREQ[c.freq || 'daily'], c.freq === 'monthly' ? 'gold' : c.freq === 'weekly' ? 'info' : ''), c.when && c.when !== 'any' ? pill(WHEN[c.when]) : null, c.ref ? pill(h('span', 'סעיף ', num(c.ref))) : null)),
        mgr ? h('span', { class: 'arr' }, '✎') : null))));
    }));
}
