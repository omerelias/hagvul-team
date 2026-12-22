// Small pieces the documents screens share: links to pages in file storage, thumbnails, a document's row.
import store from '../../core/store.js';
import * as ui from '../../ui/index.js';
import { catOf, isImg, docDay, adder, expiryInfo } from './folders.js';
const { h, fmtDate } = ui;
const shortDate = iso => fmtDate(iso, { day: 'numeric', month: 'numeric', year: '2-digit' });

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

// facts on one line: [a, b] -> a · b
export const dotted = (...parts) => parts.filter(Boolean).flatMap((p, i) => (i ? [' · ', p] : [p]));

export function docRow(f, { showCat = true, onClick } = {}) {
  const c = catOf(f.category);
  const n = (f.pages || []).length;
  const state = f._draft ? { kind: 'warn', text: 'ממתין להעלאה' } : f.replacedBy ? { kind: '', text: 'הוחלף' } : expiryInfo(f);
  return h('button', { type: 'button', class: 'dz-row' + (f._draft ? ' draft' : ''), onClick: onClick || (() => openDoc(f.id)) },
    thumbEl(f),
    h('div', { class: 'dz-row-main' },
      h('div', { class: 'dz-row-t' }, f.title || 'מסמך'),
      h('div', { class: 'dz-row-s' },
        dotted(showCat && c.short,
          docDay(f) && h('span', { class: 'num' }, shortDate(docDay(f))),
          n > 1 && `${n} עמ׳`,
          !f._draft && adder(f))),
      state ? h('div', { class: 'dz-st ' + state.kind }, state.text) : null));
}
// a paper that has to be renewed: opens it, and a button that scans the new one
export function renewRow(f, label, onScan) {
  const ex = expiryInfo(f);
  return h('div', { class: 'dz-wrow' },
    h('button', { type: 'button', class: 'dz-wrow-main', onClick: () => openDoc(f.id) },
      h('b', f.title),
      h('span', { class: 'dz-row-s' }, dotted(h('span', { class: 'dz-st ' + ex.kind }, ex.text), h('span', { class: 'num' }, shortDate(f.expires))))),
    h('button', { type: 'button', class: 'btn', onClick: onScan }, label));
}

export function backLink(label, onClick) { return h('button', { type: 'button', class: 'dz-back', onClick }, ui.icon('right'), label); }
