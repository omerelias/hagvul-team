// "טמפ׳": the fridges, their readings, and (for managers) the list of fridges itself.
import * as ui from '../../ui/index.js';
import { TEMP_FIXES, wdOf, fmtT, deg, rangeEl, fridgesAll, inRange, fridgeEmoji, tempsByFridge, HOUR, READING_HOURS, canCancel, change, saveEdit } from './common.js';
import { tempStatus } from './status.js';
import { num, closeSheetOf, delButton, sparkline } from './dom.js';
import { openPad } from './pad.js';
const { h, mount, toast } = ui;

async function documentAction(ctx, f, t) {
  const r = await ui.formDialog('פעולה מתקנת', [{ key: 'a', label: `${f.name} · ${fmtT(t.value)}° · ${ui.fmtDateTime(t.at)}`, type: 'textarea', placeholder: TEMP_FIXES[0], required: true, autofocus: true }],
    { ok: 'שמירה', extra: h('div', { class: 'm-safety' }, h('div', { class: 'chips fix-chips' }, TEMP_FIXES.map(x => h('button', { type: 'button', class: 'chip', onClick: e => {
      const ta = e.currentTarget.closest('.modal').querySelector('textarea');
      ta.value = ta.value.trim() ? ta.value.trim() + ' · ' + x : x;
    } }, x)))) });
  if (!r) return false;
  if (!change(ctx.store, 'temps', t.id, { action: r.a })) return true;
  toast('הפעולה המתקנת נרשמה ✓', { kind: 'ok' });
  return true;
}

function fridgeHistory(ctx, f) {
  const store = ctx.store;
  const list = (tempsByFridge(store)[f.id] || []).slice().reverse().slice(0, 40);
  const body = h('div', { class: 'm-safety hist' },
    h('div', { class: 'row', style: { justifyContent: 'center', margin: '4px 0 12px' } }, sparkline(f, (tempsByFridge(store)[f.id] || []), 300, 80)),
    list.length ? h('div', { class: 'list' }, list.map(t => {
      const ok = inRange(f, t.value);
      const canDel = canCancel(ctx, t, READING_HOURS);
      return h('div', { class: 'li' },
        h('span', { class: 'hv num ' + (ok ? 'ok' : 'bad') }, fmtT(t.value) + '°'),
        h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, ui.fmtDayDate(wdOf(t.at)), ' · ', num(ui.fmtTime(t.at))),
          h('div', { class: 'li-sub' }, t.by || '—', !ok ? (t.action ? ' · פעולה: ' + t.action : ' · ⚠️ חסרה פעולה מתקנת') : '')),
        !ok && !t.action ? h('button', { class: 'btn sm danger ghost', onClick: async e => {
          const btn = e.currentTarget;
          if (await documentAction(ctx, f, t)) closeSheetOf(btn);
        } }, 'תיעוד') : null,
        canDel ? h('button', { class: 'icon-btn', 'aria-label': 'מחיקה', onClick: async e => {
          const btn = e.currentTarget;
          if (await ui.confirmDialog(`למחוק את הרישום ${fmtT(t.value)}°?`, { danger: true, ok: 'מחיקה' })) { store.remove('temps', t.id); btn.closest('.li').remove(); }
        } }, '🗑') : null);
    })) : ui.empty('🌡️', 'עוד אין רישומים.'),
    list.length && !ctx.isManager() ? h('p', { class: 'muted tip' }, `נרשם מספר שגוי? מי שרשם/ה יכול/ה למחוק עד ${READING_HOURS} שעות אחרי, ואחר כך רק מנהל/ת.`) : null);
  ui.modal({ title: `${fridgeEmoji(f)} ${f.name}`, body, actions: [{ label: 'רישום עכשיו', kind: 'primary', onClick: () => { setTimeout(() => openPad(ctx, f.id), 200); } }] });
}

async function editFridge(ctx, f) {
  const store = ctx.store;
  const v = await ui.formDialog(f ? 'עריכת מקרר' : 'מקרר / מקפיא חדש', [
    { key: 'name', label: 'שם', value: f && f.name, required: true, autofocus: !f, placeholder: 'מקרר הכנות' },
    { key: 'kind', label: 'סוג', type: 'select', value: f ? f.kind : 'fridge', options: [{ value: 'fridge', label: '🧊 מקרר' }, { value: 'freezer', label: '❄️ מקפיא' }] },
    { key: 'min', label: 'מינימום °C', type: 'number', value: f ? f.min : 0, half: true, dir: 'ltr' },
    { key: 'max', label: 'מקסימום °C', type: 'number', value: f ? f.max : 5, half: true, dir: 'ltr' },
  ], { extra: f ? delButton('מחיקת המקרר', `למחוק את "${f.name}"? הרישומים הישנים יישארו ביומן.`, () => store.remove('fridges', f.id)) : null });
  if (!v) return;
  let min = v.min ?? (v.kind === 'freezer' ? -25 : 0), max = v.max ?? (v.kind === 'freezer' ? -18 : 5);
  if (min > max) [min, max] = [max, min];
  const vals = { name: v.name, kind: v.kind, min, max };
  if (f) { if (!saveEdit(store, 'fridges', f, vals)) return; }
  else store.put('fridges', { ...vals, order: Math.max(0, ...fridgesAll(store).map(x => x.order || 0)) + 1 });
  toast('נשמר', { kind: 'ok' });
}

export function renderTemps(el, ctx) {
  const tp = tempStatus(ctx);
  if (!tp.rows.length) {
    mount(el, ui.empty('🧊', 'עוד לא הוגדרו מקררים ומקפיאים. מוסיפים פעם אחת — ומכאן רושמים בוקר וערב.',
      ctx.isManager() ? h('button', { class: 'btn primary', onClick: () => editFridge(ctx, null) }, '+ מקרר ראשון') : h('p', { class: 'muted' }, 'מנהל/ת יכול/ה להוסיף מקררים.')));
    return;
  }
  const slotName = tp.slot === 'am' ? 'בוקר' : 'ערב';
  const top = [];
  if (tp.alerts.length) top.push(h('div', { class: 'card alert' },
    h('div', { class: 'card-head' }, h('h3', '🚨 חריגה בטמפרטורה')),
    tp.alerts.map(r => h('button', { class: 'bad-li', onClick: () => r.last.action ? openPad(ctx, r.f.id) : documentAction(ctx, r.f, r.last) },
      h('b', r.f.name), ' ', num(deg(r.last.value)), h('span', { class: 'muted' }, ` · ${ui.relTime(r.last.at)} · ${r.last.action ? 'פעולה: ' + r.last.action : 'חסרה פעולה מתקנת'}`),
      h('span', { class: 'fix' }, r.last.action ? 'מדידה חוזרת ›' : 'מה עשינו? ›')))));
  if (tp.missing.length) top.push(h('div', { class: 'card warn remind' },
    h('div', { class: 'row' },
      h('span', { class: 'rem-ico' }, tp.slot === 'am' ? '☀️' : '🌙'),
      h('div', { class: 'grow' }, h('b', tp.noToday.length === tp.rows.length ? 'אין רישום טמפ׳ היום' : `הגיע הזמן לרישום ${slotName}`),
        h('div', { class: 'muted' }, tp.missing.length === 1 ? `${tp.missing[0].f.name} מחכה` : `${tp.missing.length} מקררים מחכים · ${tp.missing.map(r => r.f.name).join(', ')}`))),
    h('button', { class: 'btn primary block', style: { marginTop: '10px' }, onClick: () => openPad(ctx, tp.missing[0].f.id) }, `🌡️ סבב רישום (${tp.missing.length})`)));
  else top.push(h('div', { class: 'card good remind' }, h('div', { class: 'row' }, h('span', { class: 'rem-ico' }, '✅'),
    h('div', { class: 'grow' }, h('b', `רישום ${slotName} בוצע בכל המקררים`), h('div', { class: 'muted' }, tp.slot === 'am' ? 'נתראה ברישום הערב (אחרי 15:00)' : 'מחר בבוקר — סבב הבא')))));

  const cards = tp.rows.map(r => {
    const f = r.f, last = r.last;
    const ok = last && inRange(f, last.value);
    const stale = !last || Date.now() - new Date(last.at).getTime() > 12 * HOUR;
    const cls = !last ? 'none' : !ok && r.alert ? 'bad' : stale ? 'stale' : ok ? 'ok' : 'bad';
    return h('div', { class: 'card fr ' + cls },
      h('button', { class: 'fr-head', onClick: () => fridgeHistory(ctx, f) },
        h('span', { class: 'fr-emoji' }, fridgeEmoji(f)),
        h('span', { class: 'grow' }, h('b', f.name), h('span', { class: 'muted' }, ' תקין ', rangeEl(f))),
        ctx.isManager() ? h('span', { class: 'icon-btn ed', role: 'button', 'aria-label': 'עריכה', onClick: e => { e.stopPropagation(); editFridge(ctx, f); } }, '✎') : null),
      h('div', { class: 'fr-mid', onClick: () => fridgeHistory(ctx, f) },
        h('div', {},
          h('div', { class: 'fr-temp num' }, last ? fmtT(last.value).replace('-', '−') + '°' : '—'),
          h('div', { class: 'fr-when' }, last ? `${ui.relTime(last.at)} · ${last.by || ''}` : 'עוד לא נרשם')),
        sparkline(f, r.list)),
      last && !ok && last.action ? h('div', { class: 'fr-act' }, '🛠️ ', last.action) : null,
      last && !ok && !last.action ? h('div', { class: 'fr-act bad' }, '⚠️ חסרה פעולה מתקנת') : null,
      h('div', { class: 'fr-foot' },
        h('span', { class: 'slot' + (r.am ? ' on' : '') }, '☀️ בוקר ', r.am ? '✓' : '·'),
        h('span', { class: 'slot' + (r.pm ? ' on' : '') }, '🌙 ערב ', r.pm ? '✓' : '·'),
        h('button', { class: 'btn ' + (r.missingNow ? 'primary' : 'ghost') + ' sm rec', onClick: () => openPad(ctx, f.id) }, '🌡️ רישום')));
  });
  mount(el, top, h('div', { class: 'fr-grid' }, cards),
    ctx.isManager() ? h('button', { class: 'btn ghost block', style: { marginTop: '4px' }, onClick: () => editFridge(ctx, null) }, '+ מקרר / מקפיא') : null,
    h('p', { class: 'muted tip' }, 'רושמים פעמיים ביום: בפתיחה ובערב. טפיחה על מקרר מראה את כל ההיסטוריה.'));
}
