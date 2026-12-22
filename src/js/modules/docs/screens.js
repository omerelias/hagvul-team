// The documents folder itself: the main screen (scan, search, what to renew, folders, latest) and one folder.
import store from '../../core/store.js';
import * as ui from '../../ui/index.js';
import { CATS, COL, adder, byDocDate, catOf, docDay, expiring, files, fullDate, monthName, pestThisMonth, plural, readiness } from './folders.js';
import { backLink, docRow, dotted, nav, openDoc, renewRow } from './parts.js';
import { discardDraft, draftAsDoc, flushDrafts, refreshDrafts, waiting } from './drafts.js';
import { handleUploads, startScan, startUpload } from './capture.js';
const { h, mount, empty, confirmDialog, todayISO, fmtDate, daysBetween } = ui;

function scanCard(ctx) {
  return h('div', { class: 'card dz-scancard' },
    h('button', { type: 'button', class: 'btn primary big dz-scanbtn', onClick: () => startScan(ctx, {}) }, ui.icon('camera'), 'סריקת מסמך'),
    h('p', { class: 'dz-note' }, 'מצלמים, והאפליקציה מיישרת, מחדדת ושומרת בתיקייה'),
    h('div', { class: 'dz-two' },
      h('button', { type: 'button', class: 'btn', onClick: () => startUpload(ctx, {}) }, ui.icon('upload'), 'העלאת קובץ'),
      h('button', { type: 'button', class: 'btn', onClick: () => nav('docs/pack') }, ui.icon('clipboard'), 'תיק לפקח')));
}

function renewCard(ctx, list) {
  const exp = expiring(list);
  return exp.length ? ui.section('דרוש חידוש', h('div', { class: 'card dz-lines' }, exp.map(f =>
    renewRow(f, 'סריקת החדש', () => startScan(ctx, { category: catOf(f.category).id, title: f.title, replaces: f.id }))))) : null;
}

function readyCard(ctx, list) {
  const r = readiness(list);
  const ok = r.filter(x => x.ok).length;
  return h('div', { class: 'card' },
    h('div', { class: 'row' },
      ui.ring(ok / r.length, `${ok}/${r.length}`, 52),
      h('div', { class: 'grow' },
        h('h3', ok === r.length ? 'מוכנים לביקורת' : 'מוכנות לביקורת'),
        h('div', { class: 'dz-note' }, ok === r.length ? 'כל המסמכים שפקח מבקש ראשונים כאן ובתוקף.' : 'מה שפקח מבקש לראות ראשון. לוחצים על מה שחסר וסורקים.'))),
    h('div', { class: 'dz-ready-list' }, r.map(x => h('button', {
      type: 'button', class: 'dz-rchip' + (x.ok ? ' ok' : ''), 'aria-label': `${x.label}: ${x.ok ? 'יש' : 'חסר'}`,
      onClick: () => x.ok ? nav('docs/c/' + x.cat) : startScan(ctx, { category: x.cat }),
    }, ui.icon(x.ok ? 'check' : 'plus'), x.label))));
}

function folderList(list) {
  const today = todayISO();
  return h('div', { class: 'card dz-tiles' }, CATS.map(c => {
    const fs = list.filter(f => catOf(f.category).id === c.id).sort(byDocDate);
    let sub = fs.length ? `אחרון: ${fmtDate(docDay(fs[0]))}` : 'ריק', warn = '';
    if (c.id === 'pest') { if (pestThisMonth(list)) sub = 'החודש נסרק'; else { sub = ''; warn = 'חסר דוח החודש'; } }
    if (fs.some(f => f.expires && !f.replacedBy && daysBetween(today, f.expires) <= 30)) warn = warn || 'דרוש חידוש';
    return h('button', { type: 'button', class: 'dz-tile' + (fs.length ? '' : ' none'), onClick: () => nav('docs/c/' + c.id) },
      ui.glyph(c.emoji, 'dz-tile-e'),
      h('span', { class: 'grow' },
        h('span', { class: 'dz-tile-n' }, c.name),
        h('span', { class: 'dz-tile-s' }, dotted(sub, warn && h('span', { class: 'dz-st warn' }, warn)))),
      fs.length ? h('span', { class: 'dz-tile-c num' }, fs.length) : null,
      ui.icon('left', 'dz-go'));
  }));
}

export function renderHome(wrap, ctx) {
  ctx.setTitle('תיקיית מסמכים');
  let q = '';
  const count = h('div', { class: 'dz-sub' });
  const search = h('input', { type: 'search', placeholder: 'חיפוש: הדברה, רישיון, שם ספק…', 'aria-label': 'חיפוש מסמכים', enterkeyhint: 'search' });
  const body = h('div', { class: 'dz-body' });
  mount(wrap,
    h('div', { class: 'dz-topline' }, backLink('בטיחות מזון', () => ctx.nav('safety'))),
    h('div', { class: 'dz-head' }, h('h1', { class: 'dz-h1' }, 'תיקיית מסמכים'), count),
    scanCard(ctx),
    h('div', { class: 'search' }, ui.icon('search'), search),
    body);
  const paint = () => {
    const list = files();
    count.textContent = list.length ? plural(list.length, 'מסמך אחד', 'מסמכים') : 'כל מה שהפקח מבקש, במקום אחד';
    const pend = waiting().map(draftAsDoc);
    if (q) {
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      const hits = list.filter(f => {
        const c = catOf(f.category);
        const hay = [f.title, f.note, c.name, c.short, adder(f), docDay(f) && fullDate(docDay(f))].join(' ').toLowerCase();
        return words.every(w => hay.includes(w));
      }).sort(byDocDate);
      mount(body, hits.length
        ? [h('div', { class: 'dz-hits' }, plural(hits.length, 'נמצא מסמך אחד', 'מסמכים נמצאו')), h('div', { class: 'card dz-lines' }, hits.map(f => docRow(f)))]
        : empty('search', `לא מצאנו "${q}"`, h('button', { class: 'btn', onClick: () => { search.value = ''; q = ''; paint(); } }, 'ניקוי החיפוש')));
      return;
    }
    const recent = [...list].sort((a, b) => String(b.addedAt || b._at || '').localeCompare(String(a.addedAt || a._at || ''))).slice(0, 12);
    mount(body,
      pend.length ? h('div', { class: 'card warn' },
        h('div', { class: 'card-head' }, h('h3', `${plural(pend.length, 'מסמך ממתין', 'מסמכים ממתינים')} להעלאה`),
          h('button', { class: 'btn', onClick: () => flushDrafts({ loud: true }) }, 'לנסות עכשיו')),
        h('div', { class: 'dz-rows' }, waiting().map(d => docRow(draftAsDoc(d), {
          onClick: async () => { if (await confirmDialog(`למחוק את "${d.meta.title}" שעוד לא הועלה?`, { ok: 'מחיקה', danger: true })) discardDraft(d); },
        })))) : null,
      renewCard(ctx, list),
      !list.length ? h('div', { class: 'card dz-lines' },
        h('h3', 'כדאי להתחיל מאלה'),
        [['דוח ההדברה האחרון', { category: 'pest' }],
          ['רישיון יצרן', { category: 'license', title: 'רישיון יצרן' }],
          ['דוח הביקורת האחרון', { category: 'health', title: 'דוח ביקורת משרד הבריאות' }]].map(([t, meta]) =>
          h('button', { type: 'button', class: 'dz-moreb', onClick: () => startScan(ctx, meta) }, h('span', { class: 'grow' }, t), ui.icon('camera')))) : readyCard(ctx, list),
      ui.section('תיקיות', folderList(list)),
      recent.length ? ui.section('אחרונים', h('div', { class: 'card dz-lines' }, recent.map(f => docRow(f)))) : null);
  };
  search.addEventListener('input', () => { q = search.value.trim(); paint(); });
  const offDrop = dropZone(wrap, ctx, {});
  refreshDrafts();
  const off = ui.live(store, [COL], body, paint);
  return () => { off(); offDrop(); };
}

function dropZone(el, ctx, meta) {
  const over = e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); el.classList.add('dz-dragging'); } };
  const leave = e => { if (e.target === el || !el.contains(e.relatedTarget)) el.classList.remove('dz-dragging'); };
  const drop = e => { e.preventDefault(); el.classList.remove('dz-dragging'); const fs = [...(e.dataTransfer.files || [])]; if (fs.length) handleUploads(ctx, fs, meta); };
  el.addEventListener('dragover', over); el.addEventListener('dragleave', leave); el.addEventListener('drop', drop);
  return () => { el.removeEventListener('dragover', over); el.removeEventListener('dragleave', leave); el.removeEventListener('drop', drop); };
}

function pestYear(ctx, list) {
  const pest = list.filter(f => catOf(f.category).id === 'pest');
  const months = [];
  const [y, m] = todayISO().split('-').map(Number);
  for (let i = 11; i >= 0; i--) {
    const d = new Date(y, m - 1 - i, 1);
    const key = ui.isoDate(d).slice(0, 7);
    const has = pest.filter(f => (f.docDate || '').slice(0, 7) === key || (i === 0 && f.addedAt && ui.isoDate(f.addedAt).slice(0, 7) === key));
    months.push({ key, d, has, cur: i === 0 });
  }
  const got = months.filter(x => x.has.length).length;
  return h('div', { class: 'card' },
    h('div', { class: 'card-head' }, h('h3', 'דוחות הדברה - 12 חודשים'), h('span', { class: 'num dz-st ' + (got >= 11 ? 'ok' : 'warn') }, `${got}/12`)),
    h('p', { class: 'dz-note' }, 'דוח הדברה חודשי בתיק (ולהעלות לפורטל שירותי המזון).'),
    h('div', { class: 'dz-months' }, months.map(x => h('button', {
      type: 'button', class: 'dz-month' + (x.has.length ? ' ok' : x.cur ? ' cur' : ' miss'),
      title: x.has.length ? x.has[0].title : 'חסר - לחצו לסריקה',
      'aria-label': `${monthName(x.key + '-01')}: ${x.has.length ? 'יש דוח' : 'חסר'}`,
      onClick: () => x.has.length ? openDoc(x.has[0].id) : startScan(ctx, { category: 'pest', title: `דוח הדברה ${monthName(x.key + '-01')}`, docDate: x.cur ? todayISO() : x.key + '-01' }),
    }, x.d.toLocaleDateString('he-IL', { month: 'short' }), ui.icon(x.has.length ? 'check' : x.cur ? 'plus' : 'x')))));
}

export function renderFolder(wrap, ctx, catId) {
  const c = catOf(catId);
  ctx.setTitle(c.short);
  const body = h('div');
  mount(wrap,
    h('div', { class: 'dz-topline' }, backLink('כל התיקיות', () => nav('docs'))),
    h('div', { class: 'dz-head' }, h('h1', { class: 'dz-h1' }, c.name), h('div', { class: 'dz-sub dz-fcount' })),
    h('div', { class: 'dz-two' },
      h('button', { class: 'btn primary', onClick: () => startScan(ctx, { category: c.id }) }, ui.icon('camera'), 'סריקה לתיקייה'),
      h('button', { class: 'btn', onClick: () => startUpload(ctx, { category: c.id }) }, ui.icon('upload'), 'העלאה')),
    body);
  const paint = () => {
    const list = files();
    const fs = list.filter(f => catOf(f.category).id === c.id).sort(byDocDate);
    wrap.querySelector('.dz-fcount').textContent = fs.length ? plural(fs.length, 'מסמך אחד', 'מסמכים') : 'אין כאן מסמכים';
    const groups = new Map();
    fs.forEach(f => { const y = docDay(f).slice(0, 4) || '—'; if (!groups.has(y)) groups.set(y, []); groups.get(y).push(f); });
    mount(body,
      c.id === 'pest' ? pestYear(ctx, list) : null,
      fs.length ? [...groups].map(([y, g]) => ui.section(y, h('div', { class: 'card dz-lines' }, g.map(f => docRow(f, { showCat: false })))))
        : empty(c.emoji, 'המסמכים שייסרקו לתיקייה הזאת יופיעו כאן.'));
  };
  const offDrop = dropZone(wrap, ctx, { category: c.id });
  const off = ui.live(store, [COL], body, paint);
  return () => { off(); offDrop(); };
}
