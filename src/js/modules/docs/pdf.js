// A tiny PDF writer: puts the scanned JPEG pages into a PDF as they are. No library, works offline.
import store from '../../core/store.js';
import { BAKERY, isImg, safeName } from './folders.js';
import { decodeImage, toBlob } from './images.js';

const A4 = [595.28, 841.89];
function jpegInfo(u8) {
  if (u8[0] !== 0xFF || u8[1] !== 0xD8) return null;
  let i = 2;
  while (i + 9 < u8.length) {
    if (u8[i] !== 0xFF) { i++; continue; }
    const m = u8[i + 1];
    if (m === 0xFF) { i++; continue; }
    if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { i += 2; continue; }
    const len = (u8[i + 2] << 8) | u8[i + 3];
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
      return { h: (u8[i + 5] << 8) | u8[i + 6], w: (u8[i + 7] << 8) | u8[i + 8], comps: u8[i + 9] };
    }
    i += 2 + len;
  }
  return null;
}
function pdfStr(s) {
  let hex = 'FEFF';
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, '0');
  return `<${hex}>`;
}
// pages: [{w, h, items:[{jpeg:Uint8Array, iw, ih, comps, x, y, dw, dh}]}] (points, origin bottom-left)
export function buildPdf(pages, title = '') {
  const enc = new TextEncoder(), chunks = [], offsets = [];
  let len = 0;
  const push = x => { const b = typeof x === 'string' ? enc.encode(x) : x; chunks.push(b); len += b.length; };
  const f = n => (Math.round(n * 100) / 100).toString();
  let next = 4;
  const plan = pages.map(pg => ({ page: next++, content: next++, imgs: pg.items.map(() => next++) }));
  const total = next - 1;
  const obj = (num, parts) => { offsets[num] = len; push(`${num} 0 obj\n`); (Array.isArray(parts) ? parts : [parts]).forEach(push); push('\nendobj\n'); };
  push('%PDF-1.4\n'); push(new Uint8Array([37, 226, 227, 207, 211, 10]));
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${plan.map(p => p.page + ' 0 R').join(' ')}] /Count ${pages.length} >>`);
  const d = new Date(), p2 = n => String(n).padStart(2, '0');
  obj(3, `<< /Title ${pdfStr(title)} /Author ${pdfStr(BAKERY)} /Producer (Hagvul team app) /CreationDate (D:${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}) >>`);
  pages.forEach((pg, i) => {
    const o = plan[i];
    obj(o.page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(pg.w)} ${f(pg.h)}] /Resources << /XObject << ${pg.items.map((it, k) => `/Im${k} ${o.imgs[k]} 0 R`).join(' ')} >> /ProcSet [/PDF /ImageB /ImageC] >> /Contents ${o.content} 0 R >>`);
    const cs = pg.items.map((it, k) => `q ${f(it.dw)} 0 0 ${f(it.dh)} ${f(it.x)} ${f(it.y)} cm /Im${k} Do Q`).join('\n');
    obj(o.content, `<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`);
    pg.items.forEach((it, k) => obj(o.imgs[k], [
      `<< /Type /XObject /Subtype /Image /Width ${it.iw} /Height ${it.ih} /ColorSpace /${it.comps === 1 ? 'DeviceGray' : 'DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode /Length ${it.jpeg.length} >>\nstream\n`,
      it.jpeg, '\nendstream']));
  });
  const xref = len;
  push(`xref\n0 ${total + 1}\n0000000000 65535 f \n`);
  for (let i = 1; i <= total; i++) push(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
  push(`trailer\n<< /Size ${total + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}
export async function jpegFromBlob(blob) {
  let bytes = new Uint8Array(await blob.arrayBuffer());
  let info = /jpe?g/i.test(blob.type || 'image/jpeg') ? jpegInfo(bytes) : null;
  if (!info || (info.comps !== 1 && info.comps !== 3)) {
    const c = await decodeImage(blob, 2400);
    const b = await toBlob(c, 'image/jpeg', 0.85);
    bytes = new Uint8Array(await b.arrayBuffer());
    info = jpegInfo(bytes) || { w: c.width, h: c.height, comps: 3 };
  }
  return { jpeg: bytes, iw: info.w, ih: info.h, comps: info.comps };
}
export function fitPage(img, { margin = 22, footer = 0 } = {}) {
  const land = img.iw > img.ih * 1.12;
  const [pw, ph] = land ? [A4[1], A4[0]] : A4;
  const aw = pw - margin * 2, ah = ph - margin * 2 - footer;
  const s = Math.min(aw / img.iw, ah / img.ih);
  const dw = img.iw * s, dh = img.ih * s;
  return { w: pw, h: ph, items: [{ ...img, dw, dh, x: (pw - dw) / 2, y: margin + footer + (ah - dh) / 2 }] };
}
export const fullPage = img => ({ w: A4[0], h: A4[1], items: [{ ...img, x: 0, y: 0, dw: A4[0], dh: A4[1] }] });

// image pages of one doc -> PDF File
async function docPdf(doc) {
  const imgs = (doc.pages || []).filter(isImg);
  const pages = [];
  for (let i = 0; i < imgs.length; i++) {
    const blob = await store.fileBlob(imgs[i].path);
    if (!blob) throw new Error('missing page');
    pages.push(fitPage(await jpegFromBlob(blob)));
  }
  const blob = buildPdf(pages, doc.title);
  return new File([blob], safeName(doc.title) + '.pdf', { type: 'application/pdf' });
}
// everything one doc should be shared as: a PDF of its scanned pages + any original PDFs
export async function docFiles(doc) {
  const out = [];
  if ((doc.pages || []).some(isImg)) out.push(await docPdf(doc));
  let n = 0;
  for (const p of doc.pages || []) {
    if (isImg(p)) continue;
    const b = await store.fileBlob(p.path);
    if (b) out.push(new File([b], safeName(doc.title) + (++n > 1 ? ` (${n})` : '') + '.pdf', { type: b.type || p.mime || 'application/pdf' }));
  }
  return out;
}
