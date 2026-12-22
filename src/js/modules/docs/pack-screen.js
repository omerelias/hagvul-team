// Choosing what goes into the inspector pack.
import store from '../../core/store.js';
import * as ui from '../../ui/index.js';
import { CATS, COL, byDocDate, catOf, docDay, files, isImg, plural } from './folders.js';
import { backLink, docRow, nav } from './parts.js';
import { startScan } from './capture.js';
import { runPack } from './pack.js';
const { h, mount, empty, toast, haptic, todayISO, addDays } = ui;

const packSel = new Set(); // what is ticked, kept while moving between screens
function presetHealth(list) {
  const yearAgo = addDays(todayISO(), -365);
  const cats = new Set(['health', 'pest', 'license', 'haccp', 'lab', 'staff', 'suppliers']);
  return list.filter(f => cats.has(catOf(f.category).id) && !f.replacedBy && (!f.expires || f.expires >= todayISO()) &&
    (docDay(f) >= yearAgo || ['license', 'haccp'].includes(catOf(f.category).id) || (f.expires && f.expires >= todayISO())));
}
const presetPest = list => { const from = addDays(todayISO(), -366); return list.filter(f => catOf(f.category).id === 'pest' && docDay(f) >= from); };
// the order an inspector reads a file in: licence first, then the last inspection, then pest control...
const PACK_ORDER = ['license', 'health', 'pest', 'haccp', 'lab', 'staff', 'suppliers', 'kosher', 'invoices', 'other'];
function packOrder(list) {
  const order = Object.fromEntries(CATS.map(c => [c.id, PACK_ORDER.includes(c.id) ? PACK_ORDER.indexOf(c.id) : 99]));
  return [...list].sort((a, b) => (order[catOf(a.category).id] - order[catOf(b.category).id]) || byDocDate(a, b));
}
export function renderPack(wrap, ctx) {
  ctx.setTitle('תיק לפקח');
  const body = h('div');
  const barInfo = h('div', { class: 'grow dz-pbar-info' });
  const bar = h('div', { class: 'm-docs dz-pbar no-print' }, h('div', { class: 'dz-pbar-in' }, barInfo,
    h('button', { class: 'btn ghost sm', onClick: () => { packSel.clear(); delete bar.dataset.heading; paint(); } }, 'ניקוי'),
    h('button', { class: 'btn primary', onClick: () => make() }, '📄 הכנת התיק')));
  const setSel = (ids, heading) => { packSel.clear(); ids.forEach(f => packSel.add(f.id)); paint(); if (heading) bar.dataset.heading = heading; haptic(10); if (!ids.length) toast('אין עדיין מסמכים שמתאימים', { kind: 'warn' }); };
  const make = () => {
    const list = packOrder(files().filter(f => packSel.has(f.id)));
    runPack(list, { heading: bar.dataset.heading || 'תיק מסמכים לביקורת', by: (ctx.me() || {}).name });
  };
  mount(wrap,
    h('div', { class: 'dz-topline' }, backLink('→ לתיקיית המסמכים', () => nav('docs'))),
    h('div', { class: 'dz-packhero' },
      h('div', { class: 'dz-packhero-e' }, '🕵️'),
      h('div', null,
        h('h1', { class: 'dz-h1' }, 'תיק לפקח'),
        h('p', { class: 'dz-sub' }, 'בוחרים מסמכים, ומקבלים PDF אחד מסודר: שער של המאפייה, תוכן עניינים וכל העמודים. שולחים בווצאפ או במייל, או מדפיסים.'))),
    h('div', { class: 'dz-presets' },
      h('button', { class: 'dz-preset main', onClick: () => setSel(presetHealth(files()), 'תיק מסמכים לביקורת משרד הבריאות') },
        h('b', '⚡ כל מסמכי הבריאות וההדברה'), h('span', 'מהשנה האחרונה + רישיונות ונהלים בתוקף')),
      h('button', { class: 'dz-preset', onClick: () => setSel(presetPest(files()), 'תיק הדברה - 12 חודשים') },
        h('b', '🐜 תיק הדברה'), h('span', '12 החודשים האחרונים')),
      h('button', { class: 'dz-preset', onClick: () => setSel(files().filter(f => !f.replacedBy), 'תיק מסמכים') },
        h('b', '📚 הכול'), h('span', 'כל המסמכים בתוקף'))),
    body, h('div', { class: 'dz-pbar-space' }));
  document.body.appendChild(bar);
  const paint = () => {
    const list = files();
    for (const id of [...packSel]) if (!list.some(f => f.id === id)) packSel.delete(id);
    const sel = list.filter(f => packSel.has(f.id));
    const pagesN = sel.reduce((s, f) => s + (f.pages || []).filter(isImg).length, 0);
    const attach = sel.filter(f => (f.pages || []).some(p => !isImg(p))).length;
    mount(barInfo, sel.length ? h('b', `${plural(sel.length, 'מסמך אחד', 'מסמכים')} · ${pagesN} עמ׳`) : h('b', 'בחרו מסמכים'),
      h('div', { class: 'muted' }, sel.length ? (attach ? `שער + תוכן עניינים, ${plural(attach, 'וקובץ ה-PDF נכנס', 'וקובצי ה-PDF נכנסים')} לתיק` : 'שער + תוכן עניינים יתווספו לבד') : 'או לחצו על אחת האפשרויות למעלה'));
    bar.querySelector('.btn.primary').disabled = !sel.length;
    if (!list.length) { mount(body, empty('📂', 'עוד אין מסמכים בתיקייה. סורקים קודם, ואז התיק מוכן בלחיצה.', h('button', { class: 'btn primary', onClick: () => startScan(ctx, {}) }, '📷 סריקת מסמך'))); return; }
    mount(body, CATS.map(c => {
      const fs = list.filter(f => catOf(f.category).id === c.id).sort(byDocDate);
      if (!fs.length) return null;
      const all = fs.every(f => packSel.has(f.id));
      return h('div', { class: 'card dz-pgroup' },
        h('div', { class: 'card-head' }, h('h3', `${c.emoji} ${c.short}`),
          h('button', { class: 'btn ghost sm', onClick: () => { fs.forEach(f => all ? packSel.delete(f.id) : packSel.add(f.id)); paint(); } }, all ? 'ביטול הכול' : 'בחירת הכול')),
        h('div', { class: 'dz-rows' }, fs.map(f => {
          const on = packSel.has(f.id);
          const row = docRow(f, { showCat: false, onClick: () => { on ? packSel.delete(f.id) : packSel.add(f.id); haptic(6); paint(); } });
          row.classList.add('sel');
          row.setAttribute('role', 'checkbox'); row.setAttribute('aria-checked', on ? 'true' : 'false');
          row.prepend(h('span', { class: 'check' + (on ? ' on' : '') }, on ? '✓' : ''));
          return row;
        })));
    }));
  };
  const off = ui.live(store, [COL], body, paint);
  return () => { off(); bar.remove(); };
}
