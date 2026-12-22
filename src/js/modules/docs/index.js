// תיקיית מסמכים — the bakery's documents folder for inspections, with a built-in scanner.
//
// Loaded with the app: folders.js (what a document is), parts.js, drafts.js (scans waiting to go up), widgets.js
// (home cards), screens.js (the folder), capture.js (camera and file picker).
// Loaded when first needed: scanner.js (+ crop, detect, pixels, images, finish), viewer.js (+ zoom, share),
// pack-screen.js (+ pack, cover, pdf), and pdf-lib only to merge uploaded PDFs into a pack.
import store from '../../core/store.js';
import * as ui from '../../ui/index.js';
import { CATS, COL, byDocDate, catOf, files, readiness } from './folders.js';
import { cameFromApp, openDoc } from './parts.js';
import { startDrafts } from './drafts.js';
import { openScan, prefetch, startUpload } from './capture.js';
import { homeCards } from './widgets.js';
import { renderFolder, renderHome } from './screens.js';
const { h, mount, empty } = ui;

startDrafts();

// a screen that lives in a file of its own
function later(wrap, load, show) {
  let gone = false, cleanup = null;
  const go = () => {
    const slow = setTimeout(() => { if (!gone) mount(wrap, empty('hourglass', 'טוען…')); }, 300);
    load().finally(() => clearTimeout(slow)).then(m => {
      if (gone) return;
      mount(wrap);
      try { cleanup = show(m); } catch (e) { console.error(e); }
    }, e => {
      console.warn('screen not loaded', e);
      if (!gone) mount(wrap, empty('wifi-off', 'המסך הזה עוד לא ירד לטלפון. צריך לרגע אינטרנט.', h('button', { class: 'btn primary', onClick: go }, 'לנסות שוב')));
    });
  };
  go();
  return () => { gone = true; cleanup && cleanup(); };
}

export default {
  id: 'docs',
  title: 'תיקיית מסמכים',
  CATS,
  catOf,
  render(root, ctx) {
    const wrap = h('div', { class: 'm-docs' });
    root.appendChild(wrap);
    prefetch();
    const [sub, arg] = ctx.params || [], id = arg && decodeURIComponent(arg), cameIn = cameFromApp();
    if (sub === 'f' && id) return later(wrap, () => import('./viewer.js'), m => m.renderViewer(wrap, ctx, id, cameIn));
    if (sub === 'c' && id) return renderFolder(wrap, ctx, id);
    if (sub === 'pack') { ctx.setTitle('תיק לפקח'); return later(wrap, () => import('./pack-screen.js'), m => m.renderPack(wrap, ctx)); }
    return renderHome(wrap, ctx);
  },
  widgets(ctx) { return homeCards(ctx); },
  quick(ctx) { return [{ emoji: '📷', label: 'סריקת מסמך', run: c => openScan(c || ctx, {}) }]; },
  badge() { return null; },

  // ---------- for the other modules ----------
  openScan,
  openUpload: startUpload,
  listFor(ctx, { category, linkCol, linkId } = {}) {
    let list = store.list(COL);
    if (linkCol && linkId) list = list.filter(f => f.linkCol === linkCol && f.linkId === linkId);
    else if (category) { const c = catOf(category).id; list = list.filter(f => catOf(f.category).id === c); }
    return list.sort(byDocDate);
  },
  open(ctx, id) { openDoc(id); },
  // what an inspector asks for first: [{cat, label, ok}] (safety's "if the inspector comes tomorrow" uses it)
  readiness() { return readiness(files()); },
};
