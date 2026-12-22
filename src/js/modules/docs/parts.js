// Small pieces the documents screens share: links to pages in file storage, thumbnails, a document's row.
import store from '../../core/store.js';
import * as ui from '../../ui/index.js';
import { catOf, isImg, docDay, adder, expiryInfo } from './folders.js';
const { h, fmtDate } = ui;

// (waits for a closing sheet's own history step, so it never undoes the move)
export const nav = path => ui.whenHistoryIdle(() => { location.hash = '#/' + path; });
let fromApp = false; // the viewer was opened from inside the app, so its back button steps back
export const openDoc = id => { fromApp = true; nav('docs/f/' + id); };
export const cameFromApp = () => { const v = fromApp; fromApp = false; return v; };

// ---------- file URLs (cached) ----------
const urlCache = new Map();
export function urlFor(path) {
  const c = urlCache.get(path);
  if (c && c.exp > Date.now()) return c.p;
  const p = store.fileUrl(path).then(u => { if (!u) urlCache.delete(path); return u; }, e => { urlCache.delete(path); throw e; });
  urlCache.set(path, { p, exp: Date.now() + (store.mode === 'local' ? 1e12 : 45 * 60e3) });
  return p;
}
export const primeUrl = (path, blob) => { try { urlCache.set(path, { p: Promise.resolve(URL.createObjectURL(blob)), exp: Date.now() + 1e12 }); } catch { /* no preview then */ } };

export function thumbEl(doc, cls = '') {
  const t = h('div', { class: 'dz-thumb ' + cls });
  const pages = doc.pages || [];
  const path = doc.thumb || (pages.find(isImg) || {}).path;
  if (doc._draft && doc._thumbUrl) {
    const img = h('img', { alt: '', src: doc._thumbUrl }); t.classList.add('ok'); t.appendChild(img);
  } else if (path) {
    const img = h('img', { alt: '', decoding: 'async' });
    img.onload = () => t.classList.add('ok');
    t.appendChild(img);
    urlFor(path).then(u => { if (u) img.src = u; }).catch(() => {});
  } else t.appendChild(h('span', { class: 'dz-thumb-pdf' }, 'PDF'));
  if (pages.length > 1) t.appendChild(h('span', { class: 'dz-thumb-n num' }, pages.length));
  return t;
}

export function docRow(f, { showCat = true, onClick } = {}) {
  const c = catOf(f.category);
  const ex = expiryInfo(f);
  const n = (f.pages || []).length;
  return h('button', { type: 'button', class: 'dz-row' + (f._draft ? ' draft' : ''), onClick: onClick || (() => openDoc(f.id)) },
    thumbEl(f),
    h('div', { class: 'dz-row-main' },
      h('div', { class: 'dz-row-t' }, f.title || 'מסמך'),
      h('div', { class: 'dz-row-s' },
        showCat ? h('span', { class: 'pill' }, c.emoji + ' ' + c.short) : null,
        docDay(f) ? h('span', { class: 'num' }, fmtDate(docDay(f), { day: 'numeric', month: 'numeric', year: '2-digit' })) : null,
        n > 1 ? h('span', `${n} עמ׳`) : null,
        f._draft ? h('span', { class: 'pill warn' }, '⏳ ממתין להעלאה') : adder(f) ? h('span', adder(f)) : null)),
    f.replacedBy ? h('span', { class: 'pill' }, 'הוחלף') : ex ? h('span', { class: 'pill ' + ex.kind }, ex.kind === 'ok' ? '✓ בתוקף' : ex.text) : null);
}

export function backLink(label, onClick) { return h('button', { type: 'button', class: 'dz-back', onClick }, label); }
