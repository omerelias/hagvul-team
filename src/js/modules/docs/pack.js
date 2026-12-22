// The inspector pack: one PDF with a cover, a table of contents and every page of the chosen documents.
// pdf-lib merges uploaded PDFs (a licence, a lab report) into it. It is a file of its own that is loaded only
// for that; when it can't load, or can't read one of them, those PDFs travel next to the pack as separate files.
import store from '../../core/store.js';
import * as ui from '../../ui/index.js';
import { BAKERY, catOf, docDay, fullDate, isImg, safeName } from './folders.js';
import { buildPdf, fitPage, fullPage, jpegFromBlob } from './pdf.js';
import { coverPages, footerImg } from './cover.js';
import { readySheet } from './share.js';
const { h, modal, toast, haptic, todayISO } = ui;
const sleep = ms => new Promise(r => setTimeout(r, ms));

let pdfLibP = null;
function loadPdfLib() {
  if (!pdfLibP) {
    pdfLibP = Promise.race([
      import('pdf-lib'),
      sleep(9000).then(() => { throw new Error('pdf-lib timeout'); }),
    ]).catch(e => { console.warn('pdf-lib unavailable', e); pdfLibP = null; return null; });
  }
  return pdfLibP;
}
async function buildPack(docs, { heading, by, onProgress = () => {}, merge = true } = {}) {
  const extras = [];
  // uploaded PDFs: merged when possible, otherwise attached
  const att = new Map();
  const hasPdf = docs.some(d => (d.pages || []).some(p => !isImg(p)));
  const PL = hasPdf && merge ? (onProgress(0, 'מצרף את קובצי ה-PDF…'), await loadPdfLib()) : null;
  for (const d of docs) {
    let n = 0;
    for (const p of d.pages || []) {
      if (isImg(p)) continue;
      const b = await store.fileBlob(p.path);
      if (!b) continue;
      const file = new File([b], safeName(d.title) + (++n > 1 ? ` (${n})` : '') + '.pdf', { type: b.type || 'application/pdf' });
      let src = null;
      if (PL) {
        try { src = await PL.PDFDocument.load(new Uint8Array(await b.arrayBuffer()), { ignoreEncryption: true }); if (src.isEncrypted || !src.getPageCount()) src = null; } // (the pages of a locked PDF would come out blank)
        catch (e) { console.warn('cannot merge', d.title, e); src = null; }
      }
      if (src) { if (!att.has(d.id)) att.set(d.id, []); att.get(d.id).push(src); }
      else extras.push(file);
    }
  }
  const attPages = d => (att.get(d.id) || []).reduce((s, x) => s + x.getPageCount(), 0);
  let imgPages = 0, allPages = 0;
  docs.forEach(d => { const n = (d.pages || []).filter(isImg).length; imgPages += n; allPages += n + attPages(d); });
  const tocCount = docs.length <= 19 ? 1 : 1 + Math.ceil((docs.length - 19) / 30);
  let pageNo = tocCount + 1;
  const entries = docs.map(d => {
    const n = (d.pages || []).filter(isImg).length + attPages(d);
    const e = { title: d.title, cat: catOf(d.category).short, date: docDay(d) ? fullDate(docDay(d)) : '', page: n ? pageNo : 0 };
    pageNo += n;
    return e;
  });
  onProgress(0, 'מכין שער ותוכן עניינים…');
  const covers = await coverPages(entries, { heading, by, pages: allPages + tocCount });
  const pages = covers.map(fullPage);
  const printUrls = covers.map(c => URL.createObjectURL(new Blob([c.jpeg], { type: 'image/jpeg' })));
  const ranges = new Map(); // doc id -> [first index in `pages`, count]
  const footers = new Map(); // doc id -> footer jpegs for its merged pages
  let done = 0, packPage = covers.length;
  for (const d of docs) {
    const imgs = (d.pages || []).filter(isImg);
    const total = imgs.length + attPages(d);
    const start = pages.length;
    let k = 0;
    const footerFor = () => { k++; packPage++; return footerImg(`${BAKERY} · ${d.title}${total > 1 ? ` · עמ׳ ${k}/${total}` : ''} · עמוד ${packPage} בתיק`); };
    for (let i = 0; i < imgs.length; i++) {
      const blob = await store.fileBlob(imgs[i].path);
      if (!blob) continue;
      const img = await jpegFromBlob(blob);
      const pg = fitPage(img, { margin: 20, footer: 16 });
      const ft = await footerFor();
      const fw = pg.w - 40, fh = fw * ft.ih / ft.iw;
      pg.items.push({ ...ft, x: 20, y: 8, dw: fw, dh: fh });
      pages.push(pg);
      printUrls.push(URL.createObjectURL(new Blob([img.jpeg], { type: 'image/jpeg' })));
      onProgress(++done / Math.max(1, allPages), `עמוד ${done} מתוך ${allPages}`);
    }
    ranges.set(d.id, [start, pages.length - start]);
    const fts = [];
    for (let i = 0; i < attPages(d); i++) fts.push(await footerFor());
    footers.set(d.id, fts);
  }
  const name = `${safeName(heading || 'תיק לביקורת')} - ${BAKERY} ${todayISO()}.pdf`;
  const title = heading || 'תיק מסמכים לביקורת';
  let blob = buildPdf(pages, title);
  let merged = 0;
  if (PL && att.size) {
    try {
      const ours = await PL.PDFDocument.load(new Uint8Array(await blob.arrayBuffer()));
      const out = await PL.PDFDocument.create();
      const add = async (src, idx) => { for (const pg of await out.copyPages(src, idx)) out.addPage(pg); };
      const span = (a, n) => Array.from({ length: n }, (_, i) => a + i);
      await add(ours, span(0, covers.length));
      for (const d of docs) {
        const [a, n] = ranges.get(d.id) || [0, 0];
        if (n) await add(ours, span(a, n));
        const fts = footers.get(d.id) || [];
        let fi = 0;
        for (const src of att.get(d.id) || []) {
          for (const pg of await out.copyPages(src, src.getPageIndices())) {
            out.addPage(pg);
            const ft = fts[fi++];
            if (ft) {
              const im = await out.embedJpg(ft.jpeg);
              const { width } = pg.getSize();
              const fw = Math.min(width - 40, 555), fh = fw * ft.ih / ft.iw;
              pg.drawImage(im, { x: (width - fw) / 2, y: 4, width: fw, height: fh });
            }
            merged++;
            onProgress(++done / Math.max(1, allPages), `עמוד ${done} מתוך ${allPages}`);
          }
        }
      }
      out.setTitle(title); out.setAuthor(BAKERY); out.setProducer('Hagvul team app'); out.setCreator('Hagvul team app');
      blob = new Blob([await out.save()], { type: 'application/pdf' });
    } catch (e) {
      // the merge failed: keep the image pack and send the PDFs next to it, as before
      // (the table of contents promised page numbers for the merged files, so it is rebuilt without them)
      console.warn('pack merge failed', e);
      printUrls.forEach(u => URL.revokeObjectURL(u));
      return buildPack(docs, { heading, by, onProgress, merge: false });
    }
  }
  const pdf = new File([blob], name, { type: 'application/pdf' });
  return { files: [pdf, ...extras], pages: pages.length + merged, printUrls, printable: !merged };
}
export async function runPack(docs, opts) {
  if (!docs.length) { toast('בחרו לפחות מסמך אחד', { kind: 'warn' }); return; }
  const bar = h('i'), label = h('div', { class: 'muted' }, 'מתחילים…');
  const m = modal({ title: 'מכין את התיק…', body: h('div', { class: 'm-docs' }, h('div', { class: 'dz-prog' }, bar), label) });
  try {
    const r = await buildPack(docs, { ...opts, onProgress: (p, t) => { bar.style.width = Math.round(p * 100) + '%'; if (t) label.textContent = t; } });
    m.close();
    haptic(20);
    readySheet(r.files, opts.heading || 'תיק לביקורת', { pages: r.pages, printUrls: r.printUrls, printable: r.printable });
  } catch (e) {
    console.error(e);
    m.close();
    toast('לא הצלחנו להכין את התיק. בדקו חיבור ונסו שוב', { kind: 'warn' });
  }
}
