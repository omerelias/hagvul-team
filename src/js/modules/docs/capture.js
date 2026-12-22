// Opening the camera or the file picker. This part is always loaded, because iPhones open the camera only when
// it is asked for inside the tap itself. The scanner is a big file, so it arrives while the picture is being taken.
import * as ui from '../../ui/index.js';
import { catOf, fmtSize } from './folders.js';
import { nav } from './parts.js';
const { h, toast, modal, confirmDialog } = ui;

const MAX_UPLOAD = 15 * 1024 * 1024; // the storage bucket's limit
const loadScanner = () => import('./scanner.js');
const loadFinish = () => import('./finish.js');
// someone is in the folder: bring the big files quietly, before they are needed
export function prefetch() {
  const go = () => { loadScanner().catch(() => {}); import('./viewer.js').catch(() => {}); };
  if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 3000 }); else setTimeout(go, 800);
}
// a file of the app that is needed right now. The photo in hand is never lost because of it: offers to try again
async function need(load) {
  for (;;) {
    let wait = null;
    const slow = setTimeout(() => { wait = modal({ title: 'רגע…', body: h('p', { class: 'muted' }, 'פותח את הסורק') }); }, 400);
    try { return await load(); } catch (e) { console.warn('could not load', e); } finally { clearTimeout(slow); wait && wait.close(); }
    const off = !navigator.onLine;
    if (!(await confirmDialog(off ? 'הסורק עוד לא ירד לטלפון. מה שצילמת מחכה כאן עד שיהיה חיבור.' : 'הסורק לא נפתח. מה שצילמת מחכה כאן. אם גם הניסיון הבא לא עוזר, כדאי לסגור את האפליקציה, לפתוח אותה ולצלם שוב.', { ok: '🔄 לנסות שוב', title: off ? 'אין חיבור' : 'משהו השתבש' }))) return null;
  }
}

let scan = null;          // the scanner on the screen: {pages, meta, addFiles, destroy}
let want = {};            // who asked for the camera and what for: {ctx, meta}
let camInput = null, upInput = null;
function hiddenInput(id, attrs, onFiles) {
  const el = h('input', { type: 'file', id, tabindex: '-1', 'aria-hidden': 'true', ...attrs });
  Object.assign(el.style, { position: 'fixed', left: '-9999px', top: '0', width: '1px', height: '1px', opacity: '0' });
  el.addEventListener('change', () => { const fs = [...(el.files || [])]; el.value = ''; if (fs.length) onFiles(fs); });
  document.body.appendChild(el);
  return el;
}
function openCamera() {
  if (!camInput || !camInput.isConnected) {
    camInput = hiddenInput('dz-cam', { accept: 'image/*', capture: 'environment' }, fs => toScanner(want.ctx, want.meta, fs, true));
    camInput.addEventListener('cancel', () => { if (scan && !scan.pages.length) scan.destroy(); });
  }
  try { camInput.click(); } catch (e) { console.warn(e); }
}
async function toScanner(ctx, meta, fs, camera) {
  const m = scan ? null : await need(loadScanner);
  if (!scan) {
    if (!m) return;
    scan = m.createScanner(ctx, meta, { openCamera, onEnd: () => { scan = null; } });
  }
  scan.addFiles(fs, camera);
}

// meta: {category, title, docDate, replaces, linkCol, linkId, stay}
export function startScan(ctx, meta = {}) {
  if (!scan) want = { ctx, meta: { ...meta } };
  else if (!scan.pages.length) scan.meta = { ...meta };
  openCamera(); // first of all, while the tap still counts
  loadScanner().catch(() => {});
}
export function startUpload(ctx, meta = {}) {
  if (!upInput || !upInput.isConnected) upInput = hiddenInput('dz-upload', { accept: 'application/pdf,image/*', multiple: true }, fs => handleUploads(upInput._ctx, fs, upInput._meta || {}));
  upInput._ctx = ctx; upInput._meta = meta;
  upInput.click();
  loadFinish().catch(() => {});
}
// Opens the camera straight away (must run inside a tap). A scan linked to another module's record (safety's
// pest visit) keeps the person on that screen, so they see it attached right after saving; a plain scan shows
// the folder underneath.
export function openScan(ctx, { category, title, linkCol, linkId, replaces, docDate } = {}) {
  const stay = !!(linkCol && linkId);
  startScan(ctx, { category: category ? catOf(category).id : undefined, title, linkCol, linkId, replaces, docDate, stay });
  if (!stay && !/^#\/docs(\/|$)/.test(location.hash)) ctx.nav('docs');
}

// pictures go through the scanner, PDFs are saved as they are
export async function handleUploads(ctx, fs, meta = {}) {
  const imgs = fs.filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i.test(f.name));
  const others = fs.filter(f => !imgs.includes(f));
  for (const f of others) {
    const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
    if (!isPdf) { toast(`"${f.name}" - אפשר להעלות רק PDF או תמונה`, { kind: 'warn' }); continue; }
    if (f.size > MAX_UPLOAD) { toast(`"${f.name}" גדול מדי (${fmtSize(f.size)}). עד 15MB`, { kind: 'warn' }); continue; }
    const m = await need(loadFinish);
    if (!m) return;
    const blob = f.type === 'application/pdf' ? f : new Blob([f], { type: 'application/pdf' }); // some phones don't say what it is
    const base = f.name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').trim();
    const doc = await m.finishSheet(ctx, {
      pages: [{ blob, w: 0, h: 0, mime: 'application/pdf', ext: 'pdf' }], thumbUrls: [''],
      meta: { ...meta, title: meta.title || (/^(scan|img|doc|document|file)?[\d\s_-]*$/i.test(base) ? '' : base) || undefined },
      heading: others.length > 1 ? `שמירת ${f.name}` : 'שמירת הקובץ',
    });
    if (doc && doc.id) { toast(`נשמר בתיקייה ${catOf(doc.category).emoji} ${catOf(doc.category).short} ✓`, { kind: 'ok' }); if (!imgs.length && others.length === 1) nav('docs/f/' + doc.id); }
    else if (doc === 'deferred') toast('נשמר בטלפון. יעלה לבד כשיהיה אינטרנט', { kind: 'ok' });
  }
  if (imgs.length) { if (!scan) want = { ctx, meta }; toScanner(ctx, meta, imgs, false); }
}
