// Sending a finished file out of the app: the phone's share sheet, download, print.
import * as ui from '../../ui/index.js';
import { BAKERY, fmtSize, isImg } from './folders.js';
import { urlFor } from './parts.js';
const { h, modal, toast } = ui;

export function downloadBlob(file) {
  const url = URL.createObjectURL(file);
  const a = h('a', { href: url, download: file.name || 'מסמך.pdf' });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
const canShareFiles = fs => { try { return !!(navigator.share && navigator.canShare && navigator.canShare({ files: fs })); } catch { return false; } };
export async function shareFiles(fs, title) {
  if (canShareFiles(fs)) {
    try { await navigator.share({ files: fs, title, text: `${title} · ${BAKERY}` }); return 'shared'; } catch (e) {
      if (e && e.name === 'AbortError') return 'cancel';
      if (e && e.name === 'NotAllowedError') { readySheet(fs, title); return 'sheet'; }
    }
  }
  fs.forEach(downloadBlob);
  toast(fs.length > 1 ? `${fs.length} קבצים ירדו למכשיר ⬇️` : 'הקובץ ירד למכשיר ⬇️', { kind: 'ok' });
  return 'download';
}
// a fresh tap for the share sheet (needed when building the file took too long for the browser)
export function readySheet(fs, title, { pages, printUrls, printable = true } = {}) {
  const size = fs.reduce((s, f) => s + f.size, 0);
  modal({
    title: 'הקובץ מוכן ✓',
    body: h('div', { class: 'm-docs' },
      h('div', { class: 'dz-ready' },
        h('div', { class: 'dz-ready-ic' }, '📄'),
        h('div', null, h('b', { dir: 'auto' }, fs[0].name.replace(/\.pdf$/i, '')), h('div', { class: 'muted' }, [pages ? `${pages} עמודים` : '', fmtSize(size), fs.length > 1 ? (fs.length === 2 ? '+ קובץ PDF מצורף' : `+ ${fs.length - 1} קבצי PDF מצורפים`) : ''].filter(Boolean).join(' · '))))),
    actions: [
      { label: '⬇️ הורדה', kind: 'ghost', onClick: () => { fs.forEach(downloadBlob); } },
      printUrls && { label: '🖨️ הדפסה', kind: 'ghost', onClick: () => {
        if (printable) { printImages(printUrls); return; }
        // merged PDF pages are not images: print the PDF itself from the browser's viewer
        const u = URL.createObjectURL(fs[0]);
        if (!window.open(u, '_blank')) downloadBlob(fs[0]);
        setTimeout(() => URL.revokeObjectURL(u), 120000);
      } },
      { label: canShareFiles(fs) ? '📤 שיתוף' : '⬇️ שמירה', kind: 'primary', onClick: () => { shareFiles(fs, title); } },
    ].filter(Boolean),
  });
}
export async function printImages(urls) {
  const wrap = h('div', { class: 'm-docs dz-print' }, urls.map(u => h('img', { src: u, alt: '' })));
  document.body.appendChild(wrap);
  await Promise.all([...wrap.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
  const app = document.getElementById('app');
  const layers = [...document.querySelectorAll('.dz-viewer,.dz-scan')];
  app && app.classList.add('no-print');
  layers.forEach(l => l.classList.add('no-print'));
  let done = false;
  const cleanup = () => { if (done) return; done = true; wrap.remove(); app && app.classList.remove('no-print'); };
  window.addEventListener('afterprint', cleanup, { once: true });
  setTimeout(() => { window.print(); setTimeout(cleanup, 1500); }, 60);
}
export async function printDoc(doc) {
  const imgs = (doc.pages || []).filter(isImg);
  if (!imgs.length) {
    const p = (doc.pages || [])[0];
    if (p) { try { window.open(await urlFor(p.path), '_blank', 'noopener'); } catch { toast('לא הצלחנו לפתוח את הקובץ', { kind: 'warn' }); } }
    return;
  }
  try { printImages(await Promise.all(imgs.map(p => urlFor(p.path)))); } catch { toast('לא הצלחנו להכין להדפסה', { kind: 'warn' }); }
}
