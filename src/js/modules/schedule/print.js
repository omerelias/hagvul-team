// Printing the week for the kitchen wall: one A4 page, landscape, nothing but the picture.
import * as ui from '../../ui/index.js';
import { canShare, livePicture, saveFile, sharesFiles } from './group.js';

const { h, toast, modal } = ui;

// An older iPhone can't be told "landscape": there the picture is turned on its side, and fills the page all the same.
function pageRule() {
  const el = h('style', '@page{size:A4 landscape;margin:7mm}');
  document.head.appendChild(el);
  let turns = false;
  try { turns = !/size/.test(el.sheet.cssRules[0].cssText); } catch { /* then as it is */ }
  return { el, turns };
}

export function openPrint(ctx, ws) {
  const rule = pageRule(), page = h('div', { class: 'm-schedule' }, h('div', { class: 'pub-print' + (rule.turns ? ' turn' : '') }));
  const paper = h('img', { alt: '' });
  page.firstChild.append(paper);
  const sync = () => { if (pic.now()) paper.src = pic.img.src; btn.disabled = !pic.now(); };
  const pic = livePicture(ctx, ws, { print: true, onChange: () => sync() });
  const share = async () => {
    const f = pic.now() || await pic.ready();
    if (!f) return;
    if (!canShare([f])) { saveFile(f); toast('התמונה נשמרה ⬇️', { kind: 'ok' }); return; }
    try { await navigator.share({ files: [f] }); } catch (e) { if (e && e.name === 'NotAllowedError') toast('התמונה מוכנה. עוד לחיצה אחת'); }
  };
  document.body.append(page); document.body.classList.add('pub-printing');
  const phone = sharesFiles();
  const m = modal({
    title: '🖨️ הדפסה לתלייה במטבח',
    body: h('div', { class: 'm-schedule' }, pic.el,
      h('p', { class: 'muted pub-hint' }, phone ? 'דף אחד לרוחב. אם ההדפסה לא נפתחת, לוחצים על "שיתוף" ובוחרים שם "הדפסה", או שולחים למי שיש מדפסת.' : 'דף אחד לרוחב, גדול מספיק כדי לקרוא מרחוק.')),
    onClose: () => { pic.close(); page.remove(); rule.el.remove(); document.body.classList.remove('pub-printing'); },
    actions: [
      { label: phone ? 'שיתוף' : 'שמירת התמונה', kind: 'ghost', onClick: async () => { await share(); return false; } },
      { label: 'הדפסה', kind: 'primary', disabled: true, onClick: () => { window.print(); return false; } },
    ],
  });
  const btn = m.el.querySelector('.modal-actions .primary');
}
