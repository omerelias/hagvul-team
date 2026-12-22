// Looking at one document, full screen: its pages, sharing, downloading, printing, and changing its details.
import store from '../../core/store.js';
import * as ui from '../../ui/index.js';
import { CATS, COL, adder, catOf, docDay, expiryInfo, files, fmtSize, fullDate, isImg, mayEdit, plural } from './folders.js';
import { dotted, nav, urlFor } from './parts.js';
import { startScan } from './capture.js';
import { throwPages } from './drafts.js';
import { downloadBlob, printDoc, readySheet, shareFiles } from './share.js';
import { zoomable } from './zoom.js';
const { h, mount, empty, modal, formDialog, confirmDialog, toast } = ui;

async function editDetails(ctx, f) {
  const v = await formDialog('פרטי המסמך', [
    { key: 'title', label: 'שם המסמך', value: f.title, required: true },
    { key: 'category', label: 'תיקייה', type: 'select', value: catOf(f.category).id, options: CATS.map(c => ({ value: c.id, label: c.name })) },
    { key: 'docDate', label: 'תאריך המסמך', type: 'date', value: f.docDate || '', half: true },
    { key: 'expires', label: 'בתוקף עד', type: 'date', value: f.expires || '', half: true },
    { key: 'note', label: 'הערה', type: 'textarea', value: f.note || '', rows: 2 },
  ]);
  if (!v) return;
  // only what was changed here, so a change someone else made meanwhile stays
  const was = { title: f.title || '', category: catOf(f.category).id, docDate: f.docDate || '', expires: f.expires || '', note: f.note || '' };
  const patch = Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== was[k]));
  if (store.update(COL, f.id, patch)) toast('נשמר', { kind: 'ok' }); else toast('המסמך נמחק בינתיים', { kind: 'warn' });
}
function moveSheet(f) {
  const m = modal({
    title: 'העברה לתיקייה',
    body: h('div', { class: 'm-docs' }, h('div', { class: 'dz-cats big' }, CATS.map(c => h('button', {
      type: 'button', class: 'dz-cat' + (catOf(f.category).id === c.id ? ' on' : ''), 'aria-pressed': catOf(f.category).id === c.id ? 'true' : 'false',
      onClick: () => { m.close(); if (store.update(COL, f.id, { category: c.id })) toast(`הועבר לתיקייה ${c.short}`, { kind: 'ok' }); },
    }, ui.glyph(c.emoji), h('span', { class: 'grow' }, c.short), catOf(f.category).id === c.id ? ui.icon('check') : null)))),
  });
}
async function deleteDoc(f) {
  if (!(await confirmDialog(`למחוק את "${f.title}" לצמיתות? ${plural((f.pages || []).length, 'העמוד יימחק', 'העמודים יימחקו')} גם מהשרת.`, { ok: 'מחיקה', danger: true, title: 'מחיקת מסמך' }))) return false;
  store.remove(COL, f.id);
  for (const x of files()) if (x.replacedBy === f.id) store.update(COL, x.id, { replacedBy: '' }); // the one it replaced is in use again
  throwPages(f); // the pages leave the server after the document does
  toast('המסמך נמחק');
  return true;
}

// cameIn: opened from inside the app, so the back button is really a step back
export function renderViewer(wrap, ctx, id, cameIn) {
  const f0 = store.get(COL, id);
  if (!f0) {
    mount(wrap, empty('search', 'המסמך לא נמצא. אולי נמחק.', h('button', { class: 'btn primary', onClick: () => nav('docs') }, 'לתיקיית המסמכים')));
    return null;
  }
  ctx.setTitle(f0.title);
  let doc = f0, idx = 0, prep = null, prepKey = '';
  const close = () => { if (cameIn) history.back(); else nav('docs/c/' + catOf(doc.category).id); };
  const titleEl = h('div', { class: 'dz-vtitle' });
  const counter = h('span', { class: 'dz-vcount num' });
  const pagesEl = h('div', { class: 'dz-vpages', dir: 'rtl' });
  const info = h('div', { class: 'dz-vinfo' });
  const acts = h('div', { class: 'dz-vacts' });
  const nextBtn = h('button', { class: 'dz-varrow next', 'aria-label': 'העמוד הבא', onClick: () => go(idx + 1) }, ui.icon('left'));
  const prevBtn = h('button', { class: 'dz-varrow prev', 'aria-label': 'העמוד הקודם', onClick: () => go(idx - 1) }, ui.icon('right'));
  const layer = h('div', { class: 'm-docs dz-viewer no-print', role: 'dialog', 'aria-label': f0.title },
    h('div', { class: 'dz-vtop' },
      h('button', { class: 'dz-ibtn', 'aria-label': 'חזרה', onClick: close }, ui.icon('right')),
      titleEl, counter),
    h('div', { class: 'dz-vstage' }, pagesEl, prevBtn, nextBtn),
    info, acts);
  document.body.appendChild(layer);
  const onKey = e => {
    if (document.querySelector('.modal-back')) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') go(idx + 1);
    else if (e.key === 'ArrowRight') go(idx - 1);
  };
  document.addEventListener('keydown', onKey);

  function go(i) {
    const kids = pagesEl.children;
    if (i < 0 || i >= kids.length) return;
    kids[i].scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }
  pagesEl.addEventListener('scroll', () => {
    const w = pagesEl.clientWidth || 1;
    const i = Math.round(Math.abs(pagesEl.scrollLeft) / w);
    if (i !== idx) { idx = i; paintCounter(); }
  }, { passive: true });
  function paintCounter() {
    const n = (doc.pages || []).length;
    counter.textContent = n > 1 ? `${idx + 1}/${n}` : '';
    prevBtn.hidden = idx <= 0; nextBtn.hidden = idx >= n - 1;
  }
  const act = (icon, label, onClick) => h('button', { class: 'dz-vact', onClick }, ui.icon(icon), label);
  function paintHead() {
    mount(acts,
      act('share', 'שיתוף', share), act('download', 'הורדה', downloadPdf), act('printer', 'הדפסה', () => printDoc(doc)),
      mayEdit(ctx, doc) && act('pencil', 'פרטים', () => editDetails(ctx, doc)), act('more', 'עוד', moreSheet));
    const c = catOf(doc.category), ex = expiryInfo(doc);
    mount(titleEl, h('b', doc.title), h('span', dotted(c.short, docDay(doc) && fullDate(docDay(doc)))));
    mount(info,
      ex ? h('span', { class: 'dz-st ' + ex.kind }, ex.text) : null,
      doc.replacedBy ? h('button', { class: 'dz-link', onClick: () => nav('docs/f/' + doc.replacedBy) }, 'הוחלף בגרסה חדשה', ui.icon('left')) : null,
      doc.linkCol === 'pest' && doc.linkId && ctx.module('safety') && store.get('pest', doc.linkId)
        ? h('button', { class: 'dz-link', onClick: () => ctx.nav('safety/pest') }, 'מקושר לביקור המדביר', ui.icon('left')) : null,
      doc.note ? h('span', { class: 'dz-vnote' }, doc.note) : null,
      h('span', { class: 'dz-vmeta' }, [adder(doc) && `נוסף ע״י ${adder(doc)}`, doc.size && fmtSize(doc.size)].filter(Boolean).join(' · ')));
  }
  function paintPages() {
    mount(pagesEl, (doc.pages || []).map((p, i) => {
      const box = h('div', { class: 'dz-vpage' });
      if (isImg(p)) {
        const img = h('img', { alt: `עמוד ${i + 1}`, draggable: 'false' });
        const sp = h('div', { class: 'dz-spin' });
        box.append(sp, img);
        img.onload = () => { sp.remove(); img.classList.add('ok'); };
        urlFor(p.path).then(u => { img.src = u; }).catch(() => { sp.remove(); box.appendChild(h('div', { class: 'dz-vpdf' }, ui.icon('wifi-off', 'dz-vpdf-i'), h('p', 'לא הצלחנו לטעון את העמוד'))); });
        zoomable(box, img, pagesEl);
      } else {
        const card = h('div', { class: 'dz-vpdf' }, ui.icon('file', 'dz-vpdf-i'), h('b', 'קובץ PDF'), h('span', { class: 'muted' }, fmtSize(doc.size)));
        let url = ''; // ready before the tap: phones block a window that opens after waiting for something
        urlFor(p.path).then(u => { url = u; }).catch(() => {});
        const open = h('button', { class: 'btn primary', onClick: async () => { try { window.open(url || await urlFor(p.path), '_blank', 'noopener'); } catch { toast('לא הצלחנו לפתוח', { kind: 'warn' }); } } }, 'פתיחת הקובץ');
        card.appendChild(open);
        box.appendChild(card);
        if (matchMedia('(pointer:fine)').matches) {
          urlFor(p.path).then(u => { mount(box, h('iframe', { class: 'dz-vframe', src: u, title: doc.title }), h('div', { class: 'dz-vframe-bar' }, open)); }).catch(() => {});
        }
      }
      return box;
    }));
    idx = 0; paintCounter();
  }
  const key = d => d.id + ':' + JSON.stringify(d.pages) + ':' + d.title;
  function prepare() {
    if (prep && prepKey === key(doc)) return prep;
    prepKey = key(doc);
    prep = import('./pdf.js').then(m => m.docFiles(doc));
    prep.catch(() => { prep = null; });
    return prep;
  }
  async function share() {
    let ready = null;
    const p = prepare();
    p.then(v => { ready = v; }, () => {});
    await Promise.resolve();
    if (ready) return shareFiles(ready, doc.title);
    toast('מכין קובץ PDF…', { ms: 1500 });
    try { const fs = await p; readySheet(fs, doc.title, { pages: (doc.pages || []).length }); }
    catch (e) { console.error(e); toast('לא הצלחנו להכין את הקובץ. בדקו חיבור', { kind: 'warn' }); }
  }
  async function downloadPdf() {
    try { const fs = await prepare(); fs.forEach(downloadBlob); toast('הקובץ ירד למכשיר', { kind: 'ok' }); }
    catch (e) { console.error(e); toast('לא הצלחנו להכין את הקובץ', { kind: 'warn' }); }
  }
  function pack() {
    import('./pack.js').then(m => m.runPack([doc], { heading: doc.title, by: (ctx.me() || {}).name }), e => { console.warn(e); toast('לא הצלחנו להכין את הקובץ. בדקו חיבור', { kind: 'warn' }); });
  }
  function moreSheet() {
    const mine = mayEdit(ctx, doc);
    const m = modal({
      title: doc.title,
      body: h('div', { class: 'm-docs dz-more' },
        mine && h('button', { class: 'dz-moreb', onClick: () => { m.close(); moveSheet(doc); } }, ui.icon('folder'), 'העברה לתיקייה אחרת'),
        h('button', { class: 'dz-moreb', onClick: () => { m.close(); startScan(ctx, { category: catOf(doc.category).id, title: doc.title, replaces: doc.id }); } }, ui.icon('refresh'), 'יש גרסה חדשה - סריקה והחלפה'),
        h('button', { class: 'dz-moreb', onClick: () => { m.close(); pack(); } }, ui.icon('file'), 'PDF עם שער של המאפייה'),
        mine ? h('button', { class: 'dz-moreb bad', onClick: () => { m.close(); deleteDoc(doc); } }, ui.icon('trash'), 'מחיקת המסמך')
          : h('p', { class: 'dz-note' }, `לשנות פרטים, להעביר או למחוק: מי שהוסיף את המסמך${adder(doc) ? ` (${adder(doc)})` : ''} או מנהל.`)),
    });
  }
  paintHead(); paintPages();
  const idle = setTimeout(() => { try { prepare(); } catch {} }, 700);
  const off = store.on(COL, () => {
    const d = store.get(COL, id);
    if (!d) { if (layer.isConnected) nav('docs/c/' + catOf(doc.category).id); return; }
    const pagesChanged = JSON.stringify(d.pages) !== JSON.stringify(doc.pages);
    doc = d;
    ctx.setTitle(d.title);
    paintHead();
    if (pagesChanged) paintPages();
  });
  return () => {
    off(); clearTimeout(idle);
    document.removeEventListener('keydown', onKey);
    layer.classList.add('out');
    setTimeout(() => layer.remove(), 160);
  };
}
