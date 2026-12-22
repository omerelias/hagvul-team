// The documents folder itself: the main screen (scan, search, what to renew, folders, latest) and one folder.
import store from '../../core/store.js';
import * as ui from '../../ui/index.js';
import { CATS, CAT_BY_ID, COL, READY, adder, byDocDate, catOf, docDay, expiring, expiryInfo, files, fullDate, monthName, pestThisMonth, plural, readiness } from './folders.js';
import { backLink, docRow, nav, openDoc } from './parts.js';
import { discardDraft, draftAsDoc, flushDrafts, refreshDrafts, waiting } from './drafts.js';
import { handleUploads, startScan, startUpload } from './capture.js';
const { h, mount, empty, confirmDialog, todayISO, fmtDate, daysBetween } = ui;

function scanHero(ctx, meta = {}) {
  return h('div', { class: 'dz-hero' },
    h('button', { type: 'button', class: 'dz-scanbtn', onClick: () => startScan(ctx, meta) },
      h('span', { class: 'dz-paper', 'aria-hidden': 'true' }, h('i'), h('i'), h('i', { style: { width: '50%' } }), h('i'), h('i', { style: { width: '70%' } }), h('em')),
      h('span', { class: 'dz-scan-txt' },
        h('span', { class: 'dz-scan-t' }, '📷 סריקת מסמך'),
        h('span', { class: 'dz-scan-s' }, 'מצלמים - והאפליקציה מיישרת, מחדדת ושומרת בתיקייה'))),
    h('div', { class: 'dz-hero-row' },
      h('button', { type: 'button', class: 'btn', onClick: () => startUpload(ctx, meta) }, '📎 העלאת קובץ'),
      h('button', { type: 'button', class: 'btn gold', onClick: () => nav('docs/pack') }, '🕵️ תיק לפקח')));
}

function renewStrip(ctx, list) {
  const exp = expiring(list);
  if (!exp.length) return null;
  return ui.section('דרוש חידוש',
    h('div', { class: 'dz-renew' }, exp.map(f => {
      const ex = expiryInfo(f), c = catOf(f.category);
      return h('div', { class: 'dz-rcard ' + ex.kind },
        h('button', { type: 'button', class: 'dz-rcard-main', onClick: () => openDoc(f.id) },
          h('div', { class: 'dz-rcard-top' }, h('span', { class: 'dz-rcard-e' }, c.emoji), h('span', { class: 'pill ' + ex.kind }, ex.text)),
          h('div', { class: 'dz-rcard-t' }, f.title),
          h('div', { class: 'muted' }, 'תוקף: ', h('span', { class: 'num' }, fullDate(f.expires)))),
        h('button', { type: 'button', class: 'btn sm block', onClick: () => startScan(ctx, { category: c.id, title: f.title, replaces: f.id }) }, '📷 סריקת החדש'));
    })));
}

function readyCard(ctx, list) {
  const r = readiness(list);
  const ok = r.filter(x => x.ok).length;
  return h('div', { class: 'card dz-ready-card' + (ok === r.length ? ' good' : '') },
    h('div', { class: 'row' },
      ui.ring(ok / r.length, `${ok}/${r.length}`, 62),
      h('div', { class: 'grow' },
        h('h3', ok === r.length ? 'מוכנים לביקורת! 🎉' : 'מוכנות לביקורת'),
        h('div', { class: 'muted' }, ok === r.length ? 'כל המסמכים שפקח מבקש ראשונים - כאן ובתוקף.' : 'מה שפקח מבקש לראות ראשון. לוחצים על מה שחסר וסורקים.'))),
    h('div', { class: 'dz-readychips' }, r.map(x => h('button', {
      type: 'button', class: 'dz-rchip' + (x.ok ? ' ok' : ''),
      onClick: () => x.ok ? nav('docs/c/' + x.cat) : startScan(ctx, { category: x.cat }),
    }, h('span', x.ok ? '✓' : '+'), CAT_BY_ID[x.cat].emoji + ' ' + x.label))));
}

function folderTiles(list) {
  const today = todayISO();
  return h('div', { class: 'dz-tiles' }, CATS.map(c => {
    const fs = list.filter(f => catOf(f.category).id === c.id).sort(byDocDate);
    const warn = fs.some(f => f.expires && !f.replacedBy && daysBetween(today, f.expires) <= 30) || (c.id === 'pest' && !pestThisMonth(list));
    let sub = fs.length ? `אחרון: ${fmtDate(docDay(fs[0]))}` : 'ריק';
    if (c.id === 'pest') sub = pestThisMonth(list) ? '✓ החודש נסרק' : '⚠️ חסר דוח החודש';
    return h('button', { type: 'button', class: 'dz-tile' + (warn ? ' warn' : '') + (fs.length ? '' : ' none'), onClick: () => nav('docs/c/' + c.id) },
      h('span', { class: 'dz-tile-e' }, c.emoji),
      h('span', { class: 'dz-tile-c num' }, fs.length),
      h('span', { class: 'dz-tile-n' }, c.name),
      h('span', { class: 'dz-tile-s' }, sub));
  }));
}

export function renderHome(wrap, ctx) {
  ctx.setTitle('תיקיית מסמכים');
  let q = '';
  const count = h('div', { class: 'dz-sub' });
  const search = h('input', { type: 'search', placeholder: 'חיפוש: הדברה, רישיון, שם ספק…', 'aria-label': 'חיפוש מסמכים', enterkeyhint: 'search' });
  const body = h('div', { class: 'dz-body' });
  mount(wrap,
    h('div', { class: 'dz-topline' }, backLink('→ בטיחות מזון', () => ctx.nav('safety'))),
    h('div', { class: 'dz-head' }, h('div', null, h('h1', { class: 'dz-h1' }, 'תיקיית מסמכים'), count)),
    scanHero(ctx),
    h('div', { class: 'search' }, search),
    body);
  const paint = () => {
    const list = files();
    const ready = readiness(list).filter(x => x.ok).length;
    count.textContent = list.length ? `${plural(list.length, 'מסמך אחד', 'מסמכים')} · מוכנות לביקורת ${ready}/${READY.length}` : 'כל מה שהפקח מבקש - במקום אחד, בלחיצה';
    const pend = waiting().map(draftAsDoc);
    if (q) {
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      const hits = list.filter(f => {
        const c = catOf(f.category);
        const hay = [f.title, f.note, c.name, c.short, adder(f), docDay(f) && fullDate(docDay(f))].join(' ').toLowerCase();
        return words.every(w => hay.includes(w));
      }).sort(byDocDate);
      mount(body, hits.length
        ? h('div', { class: 'card' }, h('div', { class: 'muted dz-hits' }, `${plural(hits.length, 'נמצא מסמך אחד', 'מסמכים נמצאו')}`), h('div', { class: 'dz-rows' }, hits.map(f => docRow(f))))
        : empty('🔍', `לא מצאנו "${q}"`, h('button', { class: 'btn ghost', onClick: () => { search.value = ''; q = ''; paint(); } }, 'ניקוי החיפוש')));
      return;
    }
    const recent = [...list].sort((a, b) => String(b.addedAt || b._at || '').localeCompare(String(a.addedAt || a._at || ''))).slice(0, 12);
    mount(body,
      pend.length ? h('div', { class: 'card warn' },
        h('div', { class: 'card-head' }, h('h3', `⏳ ${plural(pend.length, 'מסמך ממתין', 'מסמכים ממתינים')} להעלאה`),
          h('button', { class: 'btn sm', onClick: () => flushDrafts({ loud: true }) }, '🔄 לנסות עכשיו')),
        h('div', { class: 'dz-rows' }, waiting().map(d => docRow(draftAsDoc(d), {
          onClick: async () => { if (await confirmDialog(`למחוק את "${d.meta.title}" שעוד לא הועלה?`, { ok: 'מחיקה', danger: true })) discardDraft(d); },
        })))) : null,
      renewStrip(ctx, list),
      !list.length ? h('div', { class: 'card framed dz-first' },
        h('h3', 'מתחילים מהחשובים 👇'),
        h('p', { class: 'muted' }, 'כדאי לסרוק קודם את שלושת אלה:'),
        h('div', { class: 'dz-firstbtns' },
          h('button', { class: 'btn primary', onClick: () => startScan(ctx, { category: 'pest' }) }, '🐜 דוח ההדברה האחרון'),
          h('button', { class: 'btn ghost', onClick: () => startScan(ctx, { category: 'license', title: 'רישיון יצרן' }) }, '📜 רישיון יצרן'),
          h('button', { class: 'btn ghost', onClick: () => startScan(ctx, { category: 'health', title: 'דוח ביקורת משרד הבריאות' }) }, '🏛️ דוח הביקורת האחרון'))) : readyCard(ctx, list),
      ui.section('תיקיות', folderTiles(list)),
      recent.length ? ui.section('אחרונים', h('div', { class: 'card' }, h('div', { class: 'dz-rows' }, recent.map(f => docRow(f))))) : null);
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
  return h('div', { class: 'card dz-pestyear' },
    h('div', { class: 'card-head' }, h('h3', '🗓️ דוחות הדברה - 12 חודשים'), h('span', { class: 'pill ' + (got >= 11 ? 'ok' : 'warn') }, `${got}/12`)),
    h('p', { class: 'muted' }, 'דוח הדברה חודשי בתיק (ולהעלות לפורטל שירותי המזון).'),
    h('div', { class: 'dz-months' }, months.map(x => h('button', {
      type: 'button', class: 'dz-month' + (x.has.length ? ' ok' : x.cur ? ' cur' : ' miss'),
      title: x.has.length ? x.has[0].title : 'חסר - לחצו לסריקה',
      onClick: () => x.has.length ? openDoc(x.has[0].id) : startScan(ctx, { category: 'pest', title: `דוח הדברה ${monthName(x.key + '-01')}`, docDate: x.cur ? todayISO() : x.key + '-01' }),
    }, h('span', { class: 'dz-month-n' }, x.d.toLocaleDateString('he-IL', { month: 'short' })), h('span', { class: 'dz-month-i' }, x.has.length ? '✓' : x.cur ? '•' : '✕')))));
}

export function renderFolder(wrap, ctx, catId) {
  const c = catOf(catId);
  ctx.setTitle(c.short);
  const body = h('div');
  mount(wrap,
    h('div', { class: 'dz-topline' }, backLink('→ כל התיקיות', () => nav('docs'))),
    h('div', { class: 'dz-fhead' },
      h('span', { class: 'dz-fhead-e' }, c.emoji),
      h('div', { class: 'grow' }, h('h1', { class: 'dz-h1' }, c.name), h('div', { class: 'dz-sub dz-fcount' }))),
    h('div', { class: 'dz-factions' },
      h('button', { class: 'btn primary', onClick: () => startScan(ctx, { category: c.id }) }, '📷 סריקה לתיקייה'),
      h('button', { class: 'btn ghost', onClick: () => startUpload(ctx, { category: c.id }) }, '📎 העלאה')),
    body);
  const paint = () => {
    const list = files();
    const fs = list.filter(f => catOf(f.category).id === c.id).sort(byDocDate);
    wrap.querySelector('.dz-fcount').textContent = fs.length ? plural(fs.length, 'מסמך אחד', 'מסמכים') : 'עוד אין כאן מסמכים';
    const groups = new Map();
    fs.forEach(f => { const y = docDay(f).slice(0, 4) || '—'; if (!groups.has(y)) groups.set(y, []); groups.get(y).push(f); });
    mount(body,
      c.id === 'pest' ? pestYear(ctx, list) : null,
      fs.length ? [...groups].map(([y, g]) => ui.section(y, h('div', { class: 'card' }, h('div', { class: 'dz-rows' }, g.map(f => docRow(f, { showCat: false }))))))
        : empty(c.emoji, `התיקייה "${c.short}" עוד ריקה. מצלמים את המסמך הראשון?`, h('button', { class: 'btn primary', onClick: () => startScan(ctx, { category: c.id }) }, '📷 סריקה')));
  };
  const offDrop = dropZone(wrap, ctx, { category: c.id });
  const off = ui.live(store, [COL], body, paint);
  return () => { off(); offDrop(); };
}
