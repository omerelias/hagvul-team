// תיקיית מסמכים — the bakery's documents folder for the health ministry, with a built-in scanner.
//
// Scanning: the phone camera opens through a plain <input capture> (no permissions dance). Each
// photo gets its paper corners auto-detected (Otsu + largest bright blob + max-area quad on its
// hull), the corners can be dragged (with a loupe), then the page is flattened with a homography
// and cleaned up ("document" whitening, colour, black & white). The heavy pixel work runs in a
// Web Worker built from the functions below (falls back to the main thread).
//
// Files: pages go to file storage (store.uploadFile); the `files` doc holds the metadata.
// A scan waiting to upload is kept in IndexedDB (hg-docs-outbox) and retried when online.
// PDFs (single doc, or the "inspector pack" with a Hebrew cover page drawn on a canvas) are
// written by a tiny built-in PDF writer that embeds the JPEG pages as-is — no library, works offline.
import store from '../store.js';
import * as ui from '../ui.js';

const { h, mount, clear, toast, modal, formDialog, confirmDialog, empty, todayISO, addDays, fmtDate, daysBetween, haptic } = ui;

const COL = 'files';
const BAKERY = { name: 'מאפיית הגבול', address: 'יפת 262, תל אביב-יפו', licence: '103453' };
const MAX_UPLOAD = 15 * 1024 * 1024; // the storage bucket's limit

export const CATS = [
  { id: 'health', emoji: '🏛️', name: 'משרד הבריאות - ביקורות ותגובות', short: 'משרד הבריאות', keys: ['בריאות', 'ביקורת', 'health'] },
  { id: 'pest', emoji: '🐜', name: 'הדברה', short: 'הדברה', keys: ['הדבר', 'pest'] },
  { id: 'license', emoji: '📜', name: 'רישיון עסק ורישוי יצרן', short: 'רישוי', keys: ['רישיון', 'רישוי', 'יצרן', 'license', 'licence'] },
  { id: 'kosher', emoji: '✡️', name: 'כשרות', short: 'כשרות', keys: ['כשר', 'kosher'] },
  { id: 'haccp', emoji: '📋', name: 'HACCP ונהלים', short: 'HACCP ונהלים', keys: ['haccp', 'נוהל', 'נהלים'] },
  { id: 'lab', emoji: '🧪', name: 'בדיקות מעבדה ומים', short: 'מעבדה ומים', keys: ['מעבדה', 'מים', 'lab', 'water'] },
  { id: 'suppliers', emoji: '🚚', name: 'ספקים - תעודות ואישורים', short: 'ספקים', keys: ['ספק', 'supplier'] },
  { id: 'staff', emoji: '👩‍🍳', name: 'עובדים - הדרכות ותעודות', short: 'עובדים', keys: ['עובד', 'הדרכ', 'staff', 'training'] },
  { id: 'invoices', emoji: '🧾', name: 'חשבוניות', short: 'חשבוניות', keys: ['חשבונ', 'invoice'] },
  { id: 'other', emoji: '📁', name: 'אחר', short: 'אחר', keys: ['other'] },
];
const CAT_BY_ID = Object.fromEntries(CATS.map(c => [c.id, c]));
// accepts an id ('pest'), the full name, the short name or a word in it ('הדברה')
export function catOf(x) {
  if (!x) return CAT_BY_ID.other;
  if (typeof x === 'object') x = x.id || x.name || '';
  const s = String(x).trim();
  if (CAT_BY_ID[s]) return CAT_BY_ID[s];
  const low = s.toLowerCase();
  return CATS.find(c => c.name === s || c.short === s || c.emoji === s)
    || CATS.find(c => c.keys.some(k => low.includes(k)) || c.name.includes(s))
    || CAT_BY_ID.other;
}

const TITLE_SUGG = {
  health: ['דוח ביקורת משרד הבריאות', 'תגובה לדוח הביקורת', 'מכתב ממשרד הבריאות'],
  pest: ['דוח הדברה', 'חוזה הדברה', 'מפת מלכודות'],
  license: ['רישיון יצרן 103453', 'רישיון עסק', 'אישור כיבוי אש'],
  kosher: ['תעודת כשרות', 'אישור משגיח'],
  haccp: ['נוהל HACCP', 'נוהל ניקיון ותברואה', 'נוהל סימון חומרי גלם', 'טבלת טמפרטורות'],
  lab: ['בדיקת מים', 'בדיקה מיקרוביאלית', 'בדיקת משטחים'],
  suppliers: ['אישור יצרן - ספק', 'תעודת כשרות - ספק', 'תעודת משלוח'],
  staff: ['הדרכת היגיינה', 'תעודת עובד מזון', 'הצהרת בריאות עובד'],
  invoices: ['חשבונית', 'קבלה'],
  other: ['מסמך'],
};
const monthName = (iso = todayISO()) => { const [y, m] = iso.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('he-IL', { month: 'long', year: 'numeric' }); };
const fullDate = iso => fmtDate(iso, { day: 'numeric', month: 'numeric', year: 'numeric' });
function defaultTitle(catId, iso = todayISO()) {
  const year = iso.slice(0, 4);
  switch (catId) {
    case 'pest': return `דוח הדברה ${monthName(iso)}`;
    case 'health': return `דוח ביקורת משרד הבריאות ${monthName(iso)}`;
    case 'license': return 'רישיון יצרן 103453';
    case 'kosher': return `תעודת כשרות ${year}`;
    case 'haccp': return 'נוהל HACCP';
    case 'lab': return `בדיקת מים ${monthName(iso)}`;
    case 'suppliers': return 'אישור ספק';
    case 'staff': return 'תעודת הדרכה';
    case 'invoices': return `חשבונית ${fmtDate(iso)}`;
    default: return `מסמך ${fullDate(iso)}`;
  }
}

// ---------- small helpers ----------
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const isImg = p => !p.mime || p.mime.startsWith('image/');
const docDay = f => f.docDate || (f._at ? f._at.slice(0, 10) : '');
const byDocDate = (a, b) => (docDay(b).localeCompare(docDay(a))) || String(b._at || '').localeCompare(String(a._at || ''));
const files = () => store.list(COL);
const adder = f => f.addedBy || f._by || '';
const isValid = f => !f.replacedBy && (!f.expires || f.expires >= todayISO());
const daysSince = iso => iso ? daysBetween(iso, todayISO()) : 1e9;
const fmtSize = b => !b ? '' : b < 1048576 ? `${Math.max(1, Math.round(b / 1024))}KB` : `${(b / 1048576).toFixed(1)}MB`;
const plural = (n, one, many) => n === 1 ? one : `${n} ${many}`;
const nav = path => { location.hash = '#/' + path; };
const safeName = s => String(s || 'מסמך').replace(/[\\/:*?"<>|\n\r]+/g, ' ').trim().slice(0, 80) || 'מסמך';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const canvasEl = (w, hh) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(hh)); return c; };
const toBlob = (cv, type = 'image/jpeg', q = 0.82) => new Promise((res, rej) => cv.toBlob(b => b ? res(b) : rej(new Error('encode failed')), type, q));

function expiryInfo(f) {
  if (!f.expires) return null;
  const d = daysBetween(todayISO(), f.expires);
  if (d < -1) return { d, text: `פג לפני ${d === -2 ? 'יומיים' : -d + ' ימים'}`, kind: 'bad' };
  if (d === -1) return { d, text: 'פג אתמול', kind: 'bad' };
  if (d === 0) return { d, text: 'פג היום', kind: 'bad' };
  if (d === 1) return { d, text: 'פג מחר', kind: 'bad' };
  if (d <= 30) return { d, text: `עוד ${d === 2 ? 'יומיים' : d + ' ימים'}`, kind: d <= 7 ? 'bad' : 'warn' };
  return { d, text: `בתוקף עד ${fullDate(f.expires)}`, kind: 'ok' };
}
const expiring = list => list.filter(f => f.expires && !f.replacedBy && daysBetween(todayISO(), f.expires) <= 30)
  .sort((a, b) => a.expires.localeCompare(b.expires));
function pestThisMonth(list) {
  const m = todayISO().slice(0, 7);
  return list.some(f => catOf(f.category).id === 'pest' && ((f.docDate || '').slice(0, 7) === m || (f.addedAt ? ui.isoDate(f.addedAt) : '').slice(0, 7) === m));
}

// what an inspector asks for first
const READY = [
  { cat: 'license', label: 'רישיון יצרן', test: fs => fs.some(isValid) },
  { cat: 'pest', label: 'דוח הדברה עדכני', test: fs => fs.some(f => isValid(f) && daysSince(docDay(f)) <= 35) },
  { cat: 'haccp', label: 'נהלי HACCP', test: fs => fs.some(isValid) },
  { cat: 'lab', label: 'בדיקת מים (שנה)', test: fs => fs.some(f => isValid(f) && daysSince(docDay(f)) <= 365) },
  { cat: 'health', label: 'תגובה לביקורת', test: fs => fs.length > 0 },
  { cat: 'staff', label: 'הדרכות עובדים', test: fs => fs.some(isValid) },
  { cat: 'suppliers', label: 'אישורי ספקים', test: fs => fs.some(isValid) },
];
function readiness(list) {
  return READY.map(r => ({ ...r, ok: r.test(list.filter(f => catOf(f.category).id === r.cat)) }));
}

// ---------- file URLs (cached) ----------
const urlCache = new Map();
function urlFor(path) {
  const c = urlCache.get(path);
  if (c && c.exp > Date.now()) return c.p;
  const p = store.fileUrl(path).then(u => { if (!u) urlCache.delete(path); return u; }, e => { urlCache.delete(path); throw e; });
  urlCache.set(path, { p, exp: Date.now() + (store.mode === 'local' ? 1e12 : 45 * 60e3) });
  return p;
}
const primeUrl = (path, blob) => { try { urlCache.set(path, { p: Promise.resolve(URL.createObjectURL(blob)), exp: Date.now() + 1e12 }); } catch {} };

function thumbEl(doc, cls = '') {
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

// ---------- unsent scans (IndexedDB outbox) ----------
function ddb(op, val) {
  return new Promise((res, rej) => {
    let open;
    try { open = indexedDB.open('hg-docs-outbox', 1); } catch (e) { rej(e); return; }
    open.onupgradeneeded = () => open.result.createObjectStore('d', { keyPath: 'id' });
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('d', op === 'all' ? 'readonly' : 'readwrite');
      const st = tx.objectStore('d');
      const r = op === 'all' ? st.getAll() : op === 'put' ? st.put(val) : st.delete(val);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
      tx.oncomplete = () => db.close();
    };
  });
}
let drafts = [];
const draftSubs = new Set();
const emitDrafts = () => { draftSubs.forEach(cb => { try { cb(); } catch (e) { console.error(e); } }); try { store._queueEmit && store._queueEmit(COL); } catch {} };
async function refreshDrafts() {
  try { drafts = (await ddb('all')) || []; } catch { /* no IndexedDB: drafts live in memory only */ }
  emitDrafts();
}
async function uploadDraft(draft, onProgress = () => {}) {
  const total = draft.pages.length + (draft.thumbBlob ? 1 : 0);
  let done = 0;
  for (const p of draft.pages) {
    if (!p.path) {
      p.path = await store.uploadFile(p.blob, p.ext);
      primeUrl(p.path, p.blob);
      ddb('put', draft).catch(() => {});
    }
    onProgress(++done / total);
  }
  if (draft.thumbBlob && !draft.thumbPath) {
    draft.thumbPath = await store.uploadFile(draft.thumbBlob, 'jpg');
    primeUrl(draft.thumbPath, draft.thumbBlob);
    onProgress(++done / total);
  }
  const m = draft.meta;
  const doc = store.put(COL, {
    id: draft.docId, title: m.title, category: m.category,
    pages: draft.pages.map(p => ({ path: p.path, w: p.w || 0, h: p.h || 0, mime: p.mime })),
    docDate: m.docDate || todayISO(), expires: m.expires || '', note: m.note || '',
    size: draft.pages.reduce((s, p) => s + (p.blob ? p.blob.size : 0), 0),
    thumb: draft.thumbPath || '', addedAt: draft.createdAt, addedBy: draft.by || '',
    ...(m.linkCol && m.linkId ? { linkCol: m.linkCol, linkId: m.linkId } : {}),
  });
  if (m.replaces && store.get(COL, m.replaces)) store.update(COL, m.replaces, { replacedBy: doc.id });
  await ddb('delete', draft.id).catch(() => {});
  drafts = drafts.filter(d => d.id !== draft.id);
  emitDrafts();
  return doc;
}
let flushing = false;
async function flushDrafts({ loud = false } = {}) {
  if (flushing || !drafts.length) return;
  flushing = true;
  let ok = 0;
  try {
    for (const d of [...drafts]) { await uploadDraft(d); ok++; }
    if (ok) toast(`${plural(ok, 'מסמך אחד הועלה', 'מסמכים הועלו')} לתיקייה ✓`, { kind: 'ok' });
  } catch (e) {
    if (loud) toast('עדיין אין חיבור. ננסה שוב לבד כשיחזור האינטרנט', { kind: 'warn' });
  } finally { flushing = false; }
}
async function discardDraft(d) {
  await ddb('delete', d.id).catch(() => {});
  for (const p of d.pages) if (p.path) store.deleteFile(p.path).catch(() => {});
  drafts = drafts.filter(x => x.id !== d.id);
  emitDrafts();
}
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => flushDrafts());
  setTimeout(() => refreshDrafts().then(() => flushDrafts()), 2500);
  setInterval(() => { if (drafts.length && navigator.onLine) flushDrafts(); }, 60000);
}

// ================================================================================================
// Image processing. These top-level functions are also stringified into the Web Worker, so they
// must not use anything from outside except each other.
// ================================================================================================
function warpRGBA(src, sw, sh, M, ow, oh) {
  const out = new Uint8ClampedArray(ow * oh * 4);
  const a = M[0], b = M[1], c = M[2], d = M[3], e = M[4], f = M[5], g = M[6], hh = M[7];
  const maxX = sw - 1.001, maxY = sh - 1.001, row = sw * 4;
  let o = 0;
  for (let v = 0; v < oh; v++) {
    const vy = v + 0.5;
    const bx = b * vy + c, ey = e * vy + f, hy = hh * vy + 1;
    for (let u = 0; u < ow; u++) {
      const ux = u + 0.5;
      const den = g * ux + hy;
      let x = (a * ux + bx) / den - 0.5, y = (d * ux + ey) / den - 0.5;
      if (x < 0) x = 0; else if (x > maxX) x = maxX;
      if (y < 0) y = 0; else if (y > maxY) y = maxY;
      const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
      const i00 = y0 * row + x0 * 4, i01 = i00 + row;
      const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
      out[o] = src[i00] * w00 + src[i00 + 4] * w10 + src[i01] * w01 + src[i01 + 4] * w11;
      out[o + 1] = src[i00 + 1] * w00 + src[i00 + 5] * w10 + src[i01 + 1] * w01 + src[i01 + 5] * w11;
      out[o + 2] = src[i00 + 2] * w00 + src[i00 + 6] * w10 + src[i01 + 2] * w01 + src[i01 + 6] * w11;
      out[o + 3] = 255;
      o += 4;
    }
  }
  return out;
}
// background (paper brightness) map: max-pool to a coarse grid (drops the text), widen, blur, upsample
function bgMap(gray, w, hh) {
  const s = Math.max(2, Math.round(Math.max(w, hh) / 260));
  const bw = Math.ceil(w / s), bh = Math.ceil(hh / s);
  let A = new Float32Array(bw * bh);
  for (let y = 0; y < hh; y++) {
    const by = (y / s) | 0, ro = y * w;
    for (let x = 0; x < w; x++) {
      const k = by * bw + ((x / s) | 0), v = gray[ro + x];
      if (v > A[k]) A[k] = v;
    }
  }
  const maxf = (src, r) => {
    const t = new Float32Array(src.length), o = new Float32Array(src.length);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      let m = 0; for (let k = -r; k <= r; k++) { const xx = Math.min(bw - 1, Math.max(0, x + k)); const v = src[y * bw + xx]; if (v > m) m = v; }
      t[y * bw + x] = m;
    }
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      let m = 0; for (let k = -r; k <= r; k++) { const yy = Math.min(bh - 1, Math.max(0, y + k)); const v = t[yy * bw + x]; if (v > m) m = v; }
      o[y * bw + x] = m;
    }
    return o;
  };
  const blur = (src, r) => {
    const t = new Float32Array(src.length), o = new Float32Array(src.length);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      let sum = 0, n = 0; for (let k = -r; k <= r; k++) { const xx = x + k; if (xx < 0 || xx >= bw) continue; sum += src[y * bw + xx]; n++; }
      t[y * bw + x] = sum / n;
    }
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      let sum = 0, n = 0; for (let k = -r; k <= r; k++) { const yy = y + k; if (yy < 0 || yy >= bh) continue; sum += t[yy * bw + x]; n++; }
      o[y * bw + x] = sum / n;
    }
    return o;
  };
  A = maxf(A, 2);
  A = blur(blur(A, 3), 3);
  const out = new Float32Array(w * hh);
  for (let y = 0; y < hh; y++) {
    let gy = (y + 0.5) / s - 0.5; if (gy < 0) gy = 0; if (gy > bh - 1) gy = bh - 1;
    const y0 = gy | 0, y1 = Math.min(bh - 1, y0 + 1), fy = gy - y0;
    for (let x = 0; x < w; x++) {
      let gx = (x + 0.5) / s - 0.5; if (gx < 0) gx = 0; if (gx > bw - 1) gx = bw - 1;
      const x0 = gx | 0, x1 = Math.min(bw - 1, x0 + 1), fx = gx - x0;
      const top = A[y0 * bw + x0] * (1 - fx) + A[y0 * bw + x1] * fx;
      const bot = A[y1 * bw + x0] * (1 - fx) + A[y1 * bw + x1] * fx;
      out[y * w + x] = top * (1 - fy) + bot * fy;
    }
  }
  return out;
}
function filterRGBA(src, w, hh, mode) {
  const n = w * hh, out = new Uint8ClampedArray(n * 4);
  if (mode === 'orig') { out.set(src); return out; }
  const gray = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) gray[i] = 0.299 * src[j] + 0.587 * src[j + 1] + 0.114 * src[j + 2];
  const bg = bgMap(gray, w, hh);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const b = bg[i] < 24 ? 24 : bg[i];
    if (mode === 'color') {
      for (let k = 0; k < 3; k++) {
        let v = src[j + k] / b; v = (v - 0.12) / 0.83; if (v < 0) v = 0; if (v > 1) v = 1;
        out[j + k] = 255 * Math.pow(v, 1.15);
      }
      const m = (out[j] + out[j + 1] + out[j + 2]) / 3;
      for (let k = 0; k < 3; k++) out[j + k] = m + (out[j + k] - m) * 1.25;
    } else if (mode === 'bw') {
      let t = (gray[i] / b - 0.66) / 0.12; if (t < 0) t = 0; if (t > 1) t = 1;
      out[j] = out[j + 1] = out[j + 2] = 255 * t;
    } else { // 'doc'
      let t = (gray[i] / b - 0.32) / 0.58; if (t < 0) t = 0; if (t > 1) t = 1;
      t = t * t * (3 - 2 * t);
      out[j] = out[j + 1] = out[j + 2] = 255 * t;
    }
    out[j + 3] = 255;
  }
  return out;
}
function workerMain(st, m) {
  if (m.op === 'drop') { st.src = st.warp = null; st.srcKey = st.warpKey = null; return {}; }
  if (m.op === 'warp') {
    if (m.src) { st.srcKey = m.srcKey; st.src = new Uint8ClampedArray(m.src); st.sw = m.sw; st.sh = m.sh; }
    if (st.srcKey !== m.srcKey || !st.src) return { need: 'src' };
    st.warp = warpRGBA(st.src, st.sw, st.sh, m.H, m.ow, m.oh); st.warpKey = m.key; st.ow = m.ow; st.oh = m.oh;
  } else if (m.op === 'filter') {
    if (st.warpKey !== m.key || !st.warp) return { need: 'warp' };
  }
  const out = filterRGBA(st.warp, st.ow, st.oh, m.filter);
  return { out: out.buffer, w: st.ow, h: st.oh };
}
const WORKER_SRC = [warpRGBA, bgMap, filterRGBA, workerMain].map(f => f.toString()).join('\n') +
  '\nconst ST={};onmessage=e=>{const m=e.data;try{const r=workerMain(ST,m);postMessage(Object.assign({id:m.id,ok:true},r),r.out?[r.out]:[]);}catch(err){postMessage({id:m.id,ok:false,err:String(err&&err.message||err)});}};';
let W = null, wSeq = 0;
const wPending = new Map();
const ST_MAIN = {};
function getWorker() {
  if (W !== null) return W;
  try {
    const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' }));
    W = new Worker(url);
    W.onmessage = e => { const p = wPending.get(e.data.id); if (!p) return; wPending.delete(e.data.id); e.data.ok ? p.res(e.data) : p.rej(new Error(e.data.err)); };
    W.onerror = e => { e.preventDefault && e.preventDefault(); W = false; wPending.forEach(p => p.rej(new Error('worker failed'))); wPending.clear(); };
  } catch { W = false; }
  return W;
}
function job(m, transfer = []) {
  const w = getWorker();
  if (!w) return new Promise((res, rej) => setTimeout(() => { try { res(workerMain(ST_MAIN, m)); } catch (e) { rej(e); } }, 20));
  const msg = { ...m, id: ++wSeq };
  return new Promise((res, rej) => { wPending.set(msg.id, { res, rej }); w.postMessage(msg, transfer); });
}

// homography that maps dst points (u,v) onto src points (x,y): solve the 8x8 system
function homography(dst, src) {
  const A = [], B = [];
  for (let i = 0; i < 4; i++) {
    const [u, v] = dst[i], [x, y] = src[i];
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); B.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); B.push(y);
  }
  const n = 8;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [B[c], B[p]] = [B[p], B[c]];
    const d = A[c][c] || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = A[r][c] / d;
      if (!k) continue;
      for (let j = c; j < n; j++) A[r][j] -= k * A[c][j];
      B[r] -= k * B[c];
    }
  }
  return B.map((b, i) => b / (A[i][i] || 1e-12));
}

// True width/height of the photographed rectangle, undoing perspective (Zhang & He, "Whiteboard
// scanning"): estimates the camera focal length from the quad, principal point at the image centre.
// q = [TL, TR, BR, BL] in source pixels. Returns null when there's too little perspective to tell.
function aspectWH(q, sw, sh) {
  const P = ([x, y]) => [x - sw / 2, y - sh / 2, 1];
  const m1 = P(q[0]), m2 = P(q[1]), m4 = P(q[2]), m3 = P(q[3]);
  const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const c14 = cr(m1, m4);
  const k2 = dot(c14, m3) / dot(cr(m2, m4), m3), k3 = dot(c14, m2) / dot(cr(m3, m4), m2);
  const n2 = m2.map((v, i) => k2 * v - m1[i]), n3 = m3.map((v, i) => k3 * v - m1[i]);
  const den = n2[2] * n3[2];
  if (!isFinite(den) || Math.abs(den) < 1e-6) return null;
  const f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / den;
  const diag = Math.hypot(sw, sh);
  if (!(f2 > 0) || Math.sqrt(f2) < diag * 0.3 || Math.sqrt(f2) > diag * 8) return null;
  const r = Math.sqrt((n2[0] ** 2 + n2[1] ** 2 + f2 * n2[2] ** 2) / (n3[0] ** 2 + n3[1] ** 2 + f2 * n3[2] ** 2));
  return isFinite(r) && r > 0.2 && r < 5 ? r : null;
}

// ---------- paper detection ----------
const FULL = [[0, 0], [1, 0], [1, 1], [0, 1]];
const INSET = [[0.06, 0.06], [0.94, 0.06], [0.94, 0.94], [0.06, 0.94]];
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const triArea = (a, b, c) => Math.abs(cross(a, b, c)) / 2;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function hull(pts) {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  lo.pop(); up.pop();
  return lo.concat(up);
}
function maxQuad(H) {
  let pts = H;
  if (pts.length > 90) { const k = pts.length / 90; pts = Array.from({ length: 90 }, (_, i) => pts[Math.floor(i * k)]); }
  const n = pts.length;
  if (n < 4) return null;
  let best = -1, bq = null;
  for (let i = 0; i < n; i++) for (let k = i + 2; k < n; k++) {
    let a1 = -1, j1 = -1, a2 = -1, j2 = -1;
    for (let j = i + 1; j < k; j++) { const a = triArea(pts[i], pts[j], pts[k]); if (a > a1) { a1 = a; j1 = j; } }
    for (let j = k + 1; j < n + i; j++) { const jj = j % n; const a = triArea(pts[i], pts[k], pts[jj]); if (a > a2) { a2 = a; j2 = jj; } }
    if (j1 < 0 || j2 < 0) continue;
    if (a1 + a2 > best) { best = a1 + a2; bq = [pts[i], pts[j1], pts[k], pts[j2]]; }
  }
  return bq && { quad: bq, area: best };
}
function orderCorners(q) {
  const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
  const s = [...q].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let t = 0;
  for (let i = 1; i < 4; i++) if (s[i][0] + s[i][1] < s[t][0] + s[t][1]) t = i;
  return [0, 1, 2, 3].map(i => s[(t + i) % 4]); // TL, TR, BR, BL
}
// -> 4 normalized corners [TL,TR,BR,BL] or null
function detectQuad(srcCanvas) {
  const S = 400, sc = S / Math.max(srcCanvas.width, srcCanvas.height);
  const w = Math.max(8, Math.round(srcCanvas.width * sc)), hh = Math.max(8, Math.round(srcCanvas.height * sc));
  const c = canvasEl(w, hh), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(srcCanvas, 0, 0, w, hh);
  const d = x.getImageData(0, 0, w, hh).data, N = w * hh;
  let g = new Float32Array(N);
  for (let i = 0, j = 0; i < N; i++, j += 4) g[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
  for (let pass = 0; pass < 2; pass++) { // 3x3 box blur twice
    const o = new Float32Array(N);
    for (let y = 0; y < hh; y++) for (let xx = 0; xx < w; xx++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= hh) continue; for (let dx = -1; dx <= 1; dx++) { const x2 = xx + dx; if (x2 < 0 || x2 >= w) continue; s += g[yy * w + x2]; n++; } }
      o[y * w + xx] = s / n;
    }
    g = o;
  }
  const hist = new Float64Array(256);
  for (let i = 0; i < N; i++) hist[g[i] | 0]++;
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sB = 0, wB = 0, best = 0, thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = N - wB; if (!wF) break;
    sB += t * hist[t];
    const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
    if (v > best) { best = v; thr = t; }
  }
  const mask = new Uint8Array(N);
  for (let i = 0; i < N; i++) mask[i] = g[i] > thr ? 1 : 0;
  // largest bright connected component
  const lab = new Int32Array(N), stack = new Int32Array(N);
  let cur = 0, bestLab = 0, bestCount = 0;
  for (let i = 0; i < N; i++) {
    if (!mask[i] || lab[i]) continue;
    cur++; let sp = 0, count = 0; stack[sp++] = i; lab[i] = cur;
    while (sp) {
      const p = stack[--sp]; count++;
      const px = p % w, py = (p / w) | 0;
      if (px > 0 && mask[p - 1] && !lab[p - 1]) { lab[p - 1] = cur; stack[sp++] = p - 1; }
      if (px < w - 1 && mask[p + 1] && !lab[p + 1]) { lab[p + 1] = cur; stack[sp++] = p + 1; }
      if (py > 0 && mask[p - w] && !lab[p - w]) { lab[p - w] = cur; stack[sp++] = p - w; }
      if (py < hh - 1 && mask[p + w] && !lab[p + w]) { lab[p + w] = cur; stack[sp++] = p + w; }
    }
    if (count > bestCount) { bestCount = count; bestLab = cur; }
  }
  if (bestCount < 0.1 * N || bestCount > 0.97 * N) return null;
  const pts = [];
  for (let y = 0; y < hh; y++) {
    let a = -1, b = -1;
    for (let xx = 0; xx < w; xx++) if (lab[y * w + xx] === bestLab) { if (a < 0) a = xx; b = xx; }
    if (a >= 0) { pts.push([a, y]); if (b !== a) pts.push([b + 1, y]); }
  }
  const H = hull(pts);
  const mq = maxQuad(H);
  if (!mq || mq.area < 0.1 * N) return null;
  // the blob must really look like a sheet: the quad should fill most of its hull
  let hullArea = 0; for (let i = 0; i < H.length; i++) { const a = H[i], b = H[(i + 1) % H.length]; hullArea += a[0] * b[1] - b[0] * a[1]; }
  hullArea = Math.abs(hullArea) / 2;
  if (mq.area < 0.8 * hullArea) return null;
  const qd = orderCorners(mq.quad).map(([px, py]) => [px / w, (py + 0.5) / hh]);
  const cx = qd.reduce((a, c) => a + c[0], 0) / 4, cy = qd.reduce((a, c) => a + c[1], 0) / 4;
  return qd.map(([px, py]) => [Math.min(1, Math.max(0, px + (cx - px) * 0.009)), Math.min(1, Math.max(0, py + (cy - py) * 0.009))]);
}

async function decodeImage(blob, maxSide = 2400) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const sc = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const c = canvasEl(img.naturalWidth * sc, img.naturalHeight * sc);
    const x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}
function smallCanvas(src, maxW = 160) {
  const sc = Math.min(1, maxW / Math.max(src.width, src.height));
  const c = canvasEl(src.width * sc, src.height * sc);
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
function rotated(cv, rot) {
  if (!rot) return cv;
  const odd = rot % 2;
  const c = canvasEl(odd ? cv.height : cv.width, odd ? cv.width : cv.height);
  const x = c.getContext('2d');
  x.translate(c.width / 2, c.height / 2); x.rotate(rot * Math.PI / 2); x.drawImage(cv, -cv.width / 2, -cv.height / 2);
  return c;
}

// ================================================================================================
// PDF writer (JPEG pages as-is, DCTDecode)
// ================================================================================================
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
function buildPdf(pages, title = '') {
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
  obj(3, `<< /Title ${pdfStr(title)} /Author ${pdfStr(BAKERY.name)} /Producer (Hagvul team app) /CreationDate (D:${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}) >>`);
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
async function jpegFromBlob(blob) {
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
function fitPage(img, { margin = 22, footer = 0 } = {}) {
  const land = img.iw > img.ih * 1.12;
  const [pw, ph] = land ? [A4[1], A4[0]] : A4;
  const aw = pw - margin * 2, ah = ph - margin * 2 - footer;
  const s = Math.min(aw / img.iw, ah / img.ih);
  const dw = img.iw * s, dh = img.ih * s;
  return { w: pw, h: ph, items: [{ ...img, dw, dh, x: (pw - dw) / 2, y: margin + footer + (ah - dh) / 2 }] };
}
const fullPage = img => ({ w: A4[0], h: A4[1], items: [{ ...img, x: 0, y: 0, dw: A4[0], dh: A4[1] }] });

async function loadFonts() {
  if (!document.fonts || !document.fonts.load) return;
  const t = 'אבגדהוזחטיכלמנסעפצקרשת 0123';
  await Promise.race([
    Promise.all(['900 60px "Frank Ruhl Libre"', '700 40px "Frank Ruhl Libre"', '400 30px Heebo', '600 30px Heebo', '800 30px Heebo'].map(f => document.fonts.load(f, t).catch(() => {}))),
    sleep(1800),
  ]);
}
function fitText(x, s, maxW) {
  s = String(s || '');
  if (x.measureText(s).width <= maxW) return s;
  while (s.length > 1 && x.measureText(s + '…').width > maxW) s = s.slice(0, -1);
  return s + '…';
}
async function canvasJpeg(c, q = 0.86) {
  const b = await toBlob(c, 'image/jpeg', q);
  const jpeg = new Uint8Array(await b.arrayBuffer());
  return { jpeg, iw: c.width, ih: c.height, comps: 3 };
}
// cover + table of contents (Hebrew drawn on a canvas, since a PDF needs embedded fonts for text)
async function coverPages(entries, info) {
  await loadFonts();
  const Wd = 1240, Ht = 1754, M = 96;
  const SERIF = '"Frank Ruhl Libre", Georgia, serif', SANS = 'Heebo, Arial, sans-serif';
  const FIRST_ROWS = 19, MORE_ROWS = 30;
  const pagesNeeded = entries.length <= FIRST_ROWS ? 1 : 1 + Math.ceil((entries.length - FIRST_ROWS) / MORE_ROWS);
  const out = [];
  let idx = 0;
  for (let pg = 0; pg < pagesNeeded; pg++) {
    const c = canvasEl(Wd, Ht), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, Wd, Ht);
    x.direction = 'rtl'; x.textBaseline = 'alphabetic';
    x.strokeStyle = '#b8913a'; x.lineWidth = 4; x.strokeRect(40, 40, Wd - 80, Ht - 80);
    x.lineWidth = 1.5; x.strokeRect(54, 54, Wd - 108, Ht - 108);
    const center = (s, y, font, color) => { x.font = font; x.fillStyle = color; x.textAlign = 'center'; x.fillText(s, Wd / 2, y); };
    let y;
    if (pg === 0) {
      center(BAKERY.name, 200, `900 104px ${SERIF}`, '#5a3417');
      center(BAKERY.address, 262, `600 34px ${SANS}`, '#8a6a4c');
      center(`רישיון יצרן מס׳ ${BAKERY.licence}`, 314, `700 34px ${SANS}`, '#5a3417');
      x.strokeStyle = '#b8913a'; x.lineWidth = 2;
      x.beginPath(); x.moveTo(300, 362); x.lineTo(590, 362); x.moveTo(650, 362); x.lineTo(940, 362); x.stroke();
      x.fillStyle = '#b8913a'; x.beginPath(); x.moveTo(620, 350); x.lineTo(632, 362); x.lineTo(620, 374); x.lineTo(608, 362); x.closePath(); x.fill();
      center(info.heading || 'תיק מסמכים לביקורת', 462, `800 66px ${SANS}`, '#3b2210');
      center(`הופק ב־${fullDate(todayISO())}${info.by ? ' · על ידי ' + info.by : ''}`, 524, `500 32px ${SANS}`, '#8a6a4c');
      center(`${entries.length} מסמכים · ${info.pages} עמודים`, 572, `600 32px ${SANS}`, '#8a6a4c');
      y = 670;
      x.font = `700 44px ${SERIF}`; x.fillStyle = '#5a3417'; x.textAlign = 'right'; x.fillText('תוכן העניינים', Wd - M, y);
      y += 30;
    } else {
      x.font = `700 40px ${SERIF}`; x.fillStyle = '#5a3417'; x.textAlign = 'right';
      x.fillText(`${BAKERY.name} · תוכן העניינים (המשך)`, Wd - M, 150);
      y = 190;
    }
    // table
    const cols = { n: Wd - M, title: Wd - M - 70, cat: 600, date: 340, page: M + 50 };
    x.fillStyle = '#f6ecd8'; x.fillRect(M, y, Wd - 2 * M, 50);
    x.font = `800 24px ${SANS}`; x.fillStyle = '#5a3417'; x.textAlign = 'right';
    x.fillText('#', cols.n, y + 34); x.fillText('מסמך', cols.title, y + 34); x.fillText('תיקייה', cols.cat, y + 34); x.fillText('תאריך', cols.date, y + 34);
    x.textAlign = 'center'; x.fillText('עמוד', cols.page, y + 34);
    y += 50;
    const rows = pg === 0 ? FIRST_ROWS : MORE_ROWS;
    for (let r = 0; r < rows && idx < entries.length; r++, idx++) {
      const e = entries[idx];
      if (r % 2) { x.fillStyle = '#fbf6ec'; x.fillRect(M, y, Wd - 2 * M, 46); }
      x.textAlign = 'right';
      x.font = `600 24px ${SANS}`; x.fillStyle = '#8a6a4c'; x.fillText(String(idx + 1), cols.n, y + 32);
      x.font = `700 25px ${SANS}`; x.fillStyle = '#3b2210'; x.fillText(fitText(x, e.title, cols.title - cols.cat - 40), cols.title, y + 32);
      x.font = `500 23px ${SANS}`; x.fillStyle = '#5a3417'; x.fillText(fitText(x, e.cat, cols.cat - cols.date - 30), cols.cat, y + 32);
      x.fillText(e.date, cols.date, y + 32);
      x.textAlign = 'center'; x.font = `700 23px ${SANS}`; x.fillStyle = e.page ? '#3b2210' : '#a83a2c';
      x.fillText(e.page ? String(e.page) : 'קובץ מצורף', cols.page, y + 32);
      x.strokeStyle = 'rgba(90,52,23,.12)'; x.lineWidth = 1; x.beginPath(); x.moveTo(M, y + 46); x.lineTo(Wd - M, y + 46); x.stroke();
      y += 46;
    }
    x.font = `500 22px ${SANS}`; x.fillStyle = '#8a6a4c'; x.textAlign = 'center';
    x.fillText(`הופק באפליקציית הצוות של ${BAKERY.name} · ${BAKERY.address} · עמוד ${pg + 1} מתוך ${pagesNeeded}`, Wd / 2, Ht - 82);
    out.push(await canvasJpeg(c, 0.88));
  }
  return out;
}
async function footerImg(text) {
  const c = canvasEl(1650, 40), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.direction = 'rtl'; x.textAlign = 'center'; x.font = '500 22px Heebo, Arial, sans-serif'; x.fillStyle = '#7a6550';
  x.fillText(fitText(x, text, 1600), c.width / 2, 28);
  return canvasJpeg(c, 0.8);
}

// image pages of one doc -> PDF File
async function docPdf(doc, onProgress = () => {}) {
  const imgs = (doc.pages || []).filter(isImg);
  const pages = [];
  for (let i = 0; i < imgs.length; i++) {
    const blob = await store.fileBlob(imgs[i].path);
    if (!blob) throw new Error('missing page');
    pages.push(fitPage(await jpegFromBlob(blob)));
    onProgress((i + 1) / imgs.length);
  }
  const blob = buildPdf(pages, doc.title);
  return new File([blob], safeName(doc.title) + '.pdf', { type: 'application/pdf' });
}
// everything one doc should be shared as: a PDF of its scanned pages + any original PDFs
async function docFiles(doc) {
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

// ---------- share / download / print ----------
function downloadBlob(file) {
  const url = URL.createObjectURL(file);
  const a = h('a', { href: url, download: file.name || 'מסמך.pdf' });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
const canShareFiles = fs => { try { return !!(navigator.share && navigator.canShare && navigator.canShare({ files: fs })); } catch { return false; } };
async function shareFiles(fs, title) {
  if (canShareFiles(fs)) {
    try { await navigator.share({ files: fs, title, text: `${title} · ${BAKERY.name}` }); return 'shared'; } catch (e) {
      if (e && e.name === 'AbortError') return 'cancel';
      if (e && e.name === 'NotAllowedError') { readySheet(fs, title); return 'sheet'; }
    }
  }
  fs.forEach(downloadBlob);
  toast(fs.length > 1 ? `${fs.length} קבצים ירדו למכשיר ⬇️` : 'הקובץ ירד למכשיר ⬇️', { kind: 'ok' });
  return 'download';
}
// a fresh tap for the share sheet (needed when building the file took too long for the browser)
function readySheet(fs, title, { pages, printUrls, printable = true } = {}) {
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
async function printImages(urls) {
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
async function printDoc(doc) {
  const imgs = (doc.pages || []).filter(isImg);
  if (!imgs.length) {
    const p = (doc.pages || [])[0];
    if (p) { try { window.open(await urlFor(p.path), '_blank', 'noopener'); } catch { toast('לא הצלחנו לפתוח את הקובץ', { kind: 'warn' }); } }
    return;
  }
  try { printImages(await Promise.all(imgs.map(p => urlFor(p.path)))); } catch { toast('לא הצלחנו להכין להדפסה', { kind: 'warn' }); }
}

// ---------- the inspector pack ----------
// pdf-lib merges uploaded PDFs (a licence, a lab report) into the one pack file. It loads on demand
// from the CDN; offline the PDFs simply travel next to the pack as separate files.
let pdfLibP = null;
function loadPdfLib() {
  if (!pdfLibP) {
    pdfLibP = Promise.race([
      import('https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm'),
      sleep(9000).then(() => { throw new Error('pdf-lib timeout'); }),
    ]).then(m => (m && m.PDFDocument ? m : m && m.default && m.default.PDFDocument ? m.default : null))
      .catch(e => { console.warn('pdf-lib unavailable', e); pdfLibP = null; return null; });
  }
  return pdfLibP;
}
async function buildPack(docs, { heading, by, onProgress = () => {} } = {}) {
  const extras = [];
  // uploaded PDFs: merged when possible, otherwise attached
  const att = new Map();
  const hasPdf = docs.some(d => (d.pages || []).some(p => !isImg(p)));
  const PL = hasPdf ? (onProgress(0, 'מצרף את קובצי ה-PDF…'), await loadPdfLib()) : null;
  for (const d of docs) {
    let n = 0;
    for (const p of d.pages || []) {
      if (isImg(p)) continue;
      const b = await store.fileBlob(p.path);
      if (!b) continue;
      const file = new File([b], safeName(d.title) + (++n > 1 ? ` (${n})` : '') + '.pdf', { type: b.type || 'application/pdf' });
      let src = null;
      if (PL) {
        try { src = await PL.PDFDocument.load(new Uint8Array(await b.arrayBuffer()), { ignoreEncryption: true }); if (!src.getPageCount()) src = null; }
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
    const footerFor = () => { k++; packPage++; return footerImg(`${BAKERY.name} · ${d.title}${total > 1 ? ` · עמ׳ ${k}/${total}` : ''} · עמוד ${packPage} בתיק`); };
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
  const name = `${safeName(heading || 'תיק לביקורת')} - ${BAKERY.name} ${todayISO()}.pdf`;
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
      out.setTitle(title); out.setAuthor(BAKERY.name); out.setProducer('Hagvul team app'); out.setCreator('Hagvul team app');
      blob = new Blob([await out.save()], { type: 'application/pdf' });
    } catch (e) {
      // the merge failed: keep the image pack and send the PDFs next to it, as before
      // (the table of contents promised page numbers for the merged files, so it is rebuilt without them)
      console.warn('pack merge failed', e);
      printUrls.forEach(u => URL.revokeObjectURL(u));
      return buildPackPlain(docs, { heading, by, onProgress });
    }
  }
  const pdf = new File([blob], name, { type: 'application/pdf' });
  return { files: [pdf, ...extras], pages: pages.length + merged, printUrls, printable: !merged };
}
// fallback without merging (offline, or a PDF that pdf-lib can't read)
async function buildPackPlain(docs, opts) {
  const keep = pdfLibP;
  pdfLibP = Promise.resolve(null);
  try { return await buildPack(docs, opts); } finally { pdfLibP = keep; }
}
async function runPack(docs, opts) {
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

// ================================================================================================
// Finish sheet: details + upload (used by the scanner and by PDF uploads)
// ================================================================================================
const LS_LASTCAT = 'hg:docs:lastCat';
function finishSheet(ctx, { pages, thumbBlob, thumbUrls = [], meta = {}, heading = 'שמירת המסמך' }) {
  return new Promise(resolve => {
    let cat = catOf(meta.category || localStorage.getItem(LS_LASTCAT) || 'health').id;
    let touched = !!meta.title;
    let busy = false, draft = null, settled = false;
    const docDate = h('input', { type: 'date', value: meta.docDate || todayISO(), id: 'dz_date' });
    const title = h('input', { type: 'text', id: 'dz_title', value: meta.title || defaultTitle(cat, docDate.value), autocomplete: 'off', placeholder: 'למשל: דוח הדברה דצמבר' });
    title.addEventListener('input', () => { touched = true; title.classList.remove('bad'); });
    const sugg = h('div', { class: 'dz-sugg' });
    const catWrap = h('div', { class: 'dz-cats' });
    const expires = h('input', { type: 'date', value: meta.expires || '', id: 'dz_exp' });
    const expChips = h('div', { class: 'dz-sugg' });
    const note = h('textarea', { rows: 2, id: 'dz_note', placeholder: 'למשל: נבדק ע״י המדביר, אין ממצאים' });
    note.value = meta.note || '';
    const bar = h('i'), prog = h('div', { class: 'dz-prog', hidden: true }, bar);
    const errBox = h('div', { class: 'dz-err', hidden: true });
    const size = pages.reduce((s, p) => s + (p.blob ? p.blob.size : 0), 0);

    const paintSugg = () => mount(sugg, (TITLE_SUGG[cat] || []).map(s => h('button', { type: 'button', class: 'chip', onClick: () => {
      title.value = s === 'דוח הדברה' ? defaultTitle('pest', docDate.value) : s; touched = true;
    } }, s)));
    const paintCats = () => mount(catWrap, CATS.map(c => h('button', {
      type: 'button', class: 'dz-cat' + (c.id === cat ? ' on' : ''), 'aria-pressed': c.id === cat ? 'true' : 'false',
      onClick: () => { cat = c.id; if (!touched) title.value = defaultTitle(cat, docDate.value); paintCats(); paintSugg(); },
    }, h('span', { class: 'dz-cat-e' }, c.emoji), h('span', c.short))));
    const setExp = months => {
      if (!months) { expires.value = ''; return; }
      const [y, m, d] = (docDate.value || todayISO()).split('-').map(Number);
      const dt = new Date(y, m - 1 + months, d);
      expires.value = ui.isoDate(dt);
    };
    mount(expChips, [['ללא', 0], ['חצי שנה', 6], ['שנה', 12], ['שנתיים', 24]].map(([l, mo]) => h('button', { type: 'button', class: 'chip sm', onClick: () => setExp(mo) }, l)));
    docDate.addEventListener('change', () => { if (!touched) title.value = defaultTitle(cat, docDate.value || todayISO()); });
    paintSugg(); paintCats();

    const body = h('div', { class: 'm-docs dz-finish' },
      thumbUrls.length ? h('div', { class: 'dz-fthumbs' }, thumbUrls.slice(0, 8).map((u, i) => h('div', { class: 'dz-fthumb' }, u ? h('img', { src: u, alt: '' }) : h('span', '📄'), h('b', { class: 'num' }, i + 1))),
        h('span', { class: 'muted' }, `${plural(pages.length, 'עמוד אחד', 'עמודים')}${size ? ' · ' + fmtSize(size) : ''}`)) : null,
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'שם המסמך'), title),
      sugg,
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'תיקייה'), catWrap),
      h('div', { class: 'dz-two' },
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'תאריך המסמך'), docDate),
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'בתוקף עד (לא חובה)'), expires)),
      h('div', { class: 'dz-explabel' }, h('span', { class: 'muted' }, 'תוקף מהיר:'), expChips),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'הערה (לא חובה)'), note),
      prog, errBox);

    const finish = v => { if (settled) return; settled = true; resolve(v); };
    let close = () => {};
    const save = async () => {
      if (busy) return false;
      const t = title.value.trim();
      if (!t) { title.classList.add('bad'); title.focus(); toast('חסר שם למסמך', { kind: 'warn' }); return false; }
      busy = true;
      errBox.hidden = true;
      prog.hidden = false; bar.style.width = '4%';
      actionsEl().forEach(b => { b.disabled = true; });
      localStorage.setItem(LS_LASTCAT, cat);
      const m = { title: t, category: cat, docDate: docDate.value || todayISO(), expires: expires.value || '', note: note.value.trim(), linkCol: meta.linkCol, linkId: meta.linkId, replaces: meta.replaces };
      if (!draft) {
        draft = { id: 'd' + newId(), docId: newId(), createdAt: new Date().toISOString(), by: (ctx.me() || {}).name || '', meta: m,
          pages: pages.map(p => ({ blob: p.blob, w: p.w || 0, h: p.h || 0, mime: p.mime, ext: p.ext, path: null })), thumbBlob: thumbBlob || null };
        try { await ddb('put', draft); drafts = [...drafts.filter(d => d.id !== draft.id), draft]; } catch { /* memory only */ }
      } else draft.meta = m;
      try {
        const doc = await uploadDraft(draft, p => { bar.style.width = Math.max(4, Math.round(p * 100)) + '%'; });
        haptic(25);
        finish(doc);
        close();
        return true;
      } catch (e) {
        console.warn('upload failed', e);
        busy = false;
        actionsEl().forEach(b => { b.disabled = false; });
        prog.hidden = true;
        mount(errBox,
          h('b', '📶 לא הצלחנו להעלות עכשיו'),
          h('p', 'כנראה אין אינטרנט. הסריקה שמורה בטלפון ולא תלך לאיבוד.'),
          h('div', { class: 'row wrap' },
            h('button', { class: 'btn primary sm', type: 'button', onClick: () => save() }, '🔄 לנסות שוב'),
            h('button', { class: 'btn ghost sm', type: 'button', onClick: () => { emitDrafts(); finish('deferred'); close(); } }, 'להעלות אחר כך')));
        errBox.hidden = false;
        return false;
      }
    };
    const mm = modal({
      title: heading, body,
      onClose: () => finish(draft ? 'deferred' : null),
      actions: [
        { label: 'חזרה', kind: 'ghost' },
        { label: '💾 שמירה לתיקייה', kind: 'primary', onClick: async () => { await save(); return false; } },
      ],
    });
    close = mm.close;
    const actionsEl = () => [...mm.el.querySelectorAll('.modal-actions .btn')];
  });
}

// ================================================================================================
// Scanner
// ================================================================================================
let S = null;
let camInput = null, upInput = null;
function hiddenInput(id, attrs, onFiles) {
  const el = h('input', { type: 'file', id, tabindex: '-1', 'aria-hidden': 'true', ...attrs });
  Object.assign(el.style, { position: 'fixed', left: '-9999px', top: '0', width: '1px', height: '1px', opacity: '0' });
  el.addEventListener('change', () => { const fs = [...(el.files || [])]; el.value = ''; if (fs.length) onFiles(fs); });
  document.body.appendChild(el);
  return el;
}
function cameraInput() {
  if (camInput && camInput.isConnected) return camInput;
  camInput = hiddenInput('dz-cam', { accept: 'image/*', capture: 'environment' }, fs => { if (S) S.addFiles(fs, true); });
  camInput.addEventListener('cancel', () => { if (S && !S.pages.length) S.destroy(); });
  return camInput;
}
function uploadInput() {
  if (upInput && upInput.isConnected) return upInput;
  upInput = hiddenInput('dz-upload', { accept: 'application/pdf,image/*', multiple: true }, fs => handleUploads(upInput._ctx, fs, upInput._meta || {}));
  return upInput;
}
function startScan(ctx, meta = {}) {
  if (!S) S = createScanner(ctx, meta);
  else if (!S.pages.length) S.meta = { ...meta };
  S.openCamera();
}
function startUpload(ctx, meta = {}) {
  const el = uploadInput();
  el._ctx = ctx; el._meta = meta;
  el.click();
}
async function handleUploads(ctx, fs, meta = {}) {
  const imgs = fs.filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i.test(f.name));
  const others = fs.filter(f => !imgs.includes(f));
  for (const f of others) {
    const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
    if (!isPdf) { toast(`"${f.name}" - אפשר להעלות רק PDF או תמונה`, { kind: 'warn' }); continue; }
    if (f.size > MAX_UPLOAD) { toast(`"${f.name}" גדול מדי (${fmtSize(f.size)}). עד 15MB`, { kind: 'warn' }); continue; }
    const base = f.name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').trim();
    const doc = await finishSheet(ctx, {
      pages: [{ blob: f, w: 0, h: 0, mime: 'application/pdf', ext: 'pdf' }], thumbUrls: [''],
      meta: { ...meta, title: meta.title || (/^(scan|img|doc|document|file)?[\d\s_-]*$/i.test(base) ? '' : base) || undefined },
      heading: others.length > 1 ? `שמירת ${f.name}` : 'שמירת הקובץ',
    });
    if (doc && doc.id) { toast(`נשמר בתיקייה ${catOf(doc.category).emoji} ${catOf(doc.category).short} ✓`, { kind: 'ok' }); if (!imgs.length && others.length === 1) nav('docs/f/' + doc.id); }
    else if (doc === 'deferred') toast('נשמר בטלפון. יעלה לבד כשיהיה אינטרנט', { kind: 'ok' });
  }
  if (imgs.length) {
    if (!S) S = createScanner(ctx, meta);
    S.addFiles(imgs, false);
  }
}

function createScanner(ctx, meta0) {
  const pages = [];
  let cur = -1, step = 'crop', A = null, busyCount = 0, histPushed = false, destroyed = false;
  const st = { ctx, meta: { ...meta0 }, pages };
  const dpr = Math.min(2, window.devicePixelRatio || 1);

  // ----- DOM -----
  const titleEl = h('div', { class: 'dz-stitle' });
  const btnClose = h('button', { class: 'dz-ibtn', 'aria-label': 'סגירה', onClick: () => requestClose() }, '✕');
  const top = h('div', { class: 'dz-stop' }, btnClose, titleEl, h('span', { class: 'dz-ibtn dz-ghost', 'aria-hidden': 'true' }));
  const srcCv = h('canvas', { class: 'dz-srccv' });
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg'); svg.setAttribute('class', 'dz-svg');
  const shade = document.createElementNS(svgNS, 'path'); shade.setAttribute('class', 'dz-shade'); shade.setAttribute('fill-rule', 'evenodd');
  const poly = document.createElementNS(svgNS, 'polygon'); poly.setAttribute('class', 'dz-poly');
  svg.append(shade, poly);
  const handles = [0, 1, 2, 3].map(() => h('div', { class: 'dz-h' }));
  const mids = [0, 1, 2, 3].map(() => h('div', { class: 'dz-mid' }));
  const loupeCv = h('canvas', { width: 120 * dpr, height: 120 * dpr });
  const loupe = h('div', { class: 'dz-loupe', hidden: true }, loupeCv);
  const crop = h('div', { class: 'dz-crop' }, srcCv, svg, ...mids, ...handles);
  const result = h('div', { class: 'dz-result', hidden: true });
  const busyText = h('div', { class: 'dz-busy-t' });
  const busy = h('div', { class: 'dz-busy', hidden: true }, h('div', { class: 'dz-spin' }), busyText);
  const hint = h('div', { class: 'dz-hint' });
  const stage = h('div', { class: 'dz-stage' }, crop, result, loupe, busy, hint);
  const tools = h('div', { class: 'dz-tools' });
  const strip = h('div', { class: 'dz-strip' });
  const acts = h('div', { class: 'dz-acts' });
  const el = h('div', { class: 'm-docs dz-scan no-print', hidden: true, role: 'dialog', 'aria-label': 'סורק מסמכים' }, top, stage, tools, strip, acts);
  document.body.appendChild(el);

  const page = () => pages[cur];
  const setBusy = t => { busyCount += t ? 1 : -1; if (busyCount < 0) busyCount = 0; if (t) busyText.textContent = t; busy.hidden = busyCount === 0; };

  // ----- history: the phone's back button steps back instead of leaving -----
  const onPop = () => {
    if (destroyed || el.hidden) return;
    history.pushState({ dzScan: 1 }, '');
    const x = document.querySelector('.modal-back:last-of-type .modal-head .icon-btn');
    if (x) { x.click(); return; }
    if (step === 'crop' && page() && page().done) { step = 'enhance'; paint(); return; }
    requestClose();
  };
  const onKey = e => {
    if (el.hidden || document.querySelector('.modal-back')) return;
    if (e.key === 'Escape') requestClose();
    else if (e.key === 'Enter' && step === 'crop' && page()) process(page());
  };
  const onResize = () => { if (step === 'crop') layoutCrop(); else { const x = result.firstChild; if (x && page()) fitResult(x, page()); } };
  window.addEventListener('popstate', onPop);
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);

  function show() {
    if (!el.hidden) return;
    el.hidden = false;
    if (!histPushed) { history.pushState({ dzScan: 1 }, ''); histPushed = true; }
  }
  function destroy({ then } = {}) {
    if (destroyed) return;
    destroyed = true;
    window.removeEventListener('popstate', onPop);
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    el.classList.add('out');
    setTimeout(() => el.remove(), 200);
    pages.forEach(p => { if (p.outUrl) setTimeout(() => URL.revokeObjectURL(p.outUrl), 30000); });
    job({ op: 'drop' }).catch(() => {});
    if (S === st) S = null;
    if (histPushed && history.state && history.state.dzScan) {
      // the app may still be stepping over closed sheets' history entries: navigate only once it's done
      const go = () => {
        window.removeEventListener('popstate', go); clearTimeout(tm);
        if (!then) return;
        if (typeof ui.whenHistoryIdle === 'function') ui.whenHistoryIdle(then); else then();
      };
      const tm = setTimeout(go, 400);
      window.addEventListener('popstate', go);
      history.back();
    } else if (then) then();
  }
  async function requestClose() {
    if (busyCount) return;
    if (pages.length && !(await confirmDialog(`לצאת בלי לשמור? ${plural(pages.length, 'העמוד שצולם יימחק', 'העמודים שצולמו יימחקו')}.`, { ok: 'יציאה', danger: true, title: 'לצאת מהסריקה?' }))) return;
    destroy();
  }

  // ----- pages -----
  async function addFiles(fs, camera) {
    show();
    setBusy(fs.length > 1 ? `טוען ${fs.length} תמונות…` : 'מזהה את הדף…');
    let last = null;
    try {
      for (const f of fs) {
        try {
          const src = await decodeImage(f, 2400);
          const det = detectQuad(src);
          const p = {
            id: newId(), file: f, camera, corners: (fs.length === 1 ? FULL : (det || (camera ? INSET : FULL))).map(c => [...c]),
            target: det || (camera ? INSET : FULL), auto: !!det, filter: det || camera ? 'doc' : 'orig', rot: 0,
            done: false, out: null, outUrl: null, thumb: smallCanvas(src, 140).toDataURL('image/jpeg', 0.7), ow: 0, oh: 0,
          };
          pages.push(p);
          A = { pid: p.id, src, srcData: null, ver: newId(), fcanvas: null, warpKey: null, final: null };
          cur = pages.length - 1;
          last = p;
        } catch (e) {
          console.warn(e);
          toast('לא הצלחנו לפתוח את התמונה. נסו לצלם שוב', { kind: 'warn' });
        }
      }
    } finally { setBusy(null); }
    if (!pages.length) { destroy(); return; }
    step = 'crop';
    paint();
    if (last && fs.length === 1) {
      crop.classList.add('scanning');
      setTimeout(() => crop.classList.remove('scanning'), 900);
      animateCorners(last, last.target, 520);
      if (!last.auto && camera) flashHint('לא זיהינו את הדף לגמרי - גררו את הפינות');
      else if (last.auto) flashHint('✨ זיהינו את הדף. אפשר לגרור את הפינות');
    }
  }
  function openCamera() {
    const inp = cameraInput();
    try { inp.click(); } catch (e) { console.warn(e); }
  }
  async function ensureActive(p) {
    if (A && A.pid === p.id) return A;
    setBusy('פותח את העמוד…');
    try {
      const src = await decodeImage(p.file, 2400);
      A = { pid: p.id, src, srcData: null, ver: newId(), fcanvas: null, warpKey: null, final: null };
      return A;
    } finally { setBusy(null); }
  }
  function outSize(p, src) {
    const q = p.corners.map(([x, y]) => [x * src.width, y * src.height]);
    let w = Math.max(dist(q[0], q[1]), dist(q[3], q[2])), hh;
    const ar = aspectWH(q, src.width, src.height);
    if (ar) hh = w / ar;
    else hh = w * (dist(q[0], q[3]) + dist(q[1], q[2])) / Math.max(1, dist(q[0], q[1]) + dist(q[3], q[2]));
    const r = hh / w;
    if (Math.abs(r - Math.SQRT2) / Math.SQRT2 < 0.1) hh = w * Math.SQRT2; // looks like A4: make it A4
    else if (Math.abs(r - 1 / Math.SQRT2) / (1 / Math.SQRT2) < 0.1) w = hh * Math.SQRT2;
    const k = Math.min(1.15, 2000 / Math.max(w, hh));
    return { q, ow: Math.max(32, Math.round(w * k)), oh: Math.max(32, Math.round(hh * k)) };
  }
  async function warpAndFilter(p) {
    const a = await ensureActive(p);
    const { q, ow, oh } = outSize(p, a.src);
    const M = homography([[0, 0], [ow, 0], [ow, oh], [0, oh]], q);
    const key = p.id + ':' + p.corners.flat().map(v => v.toFixed(4)).join(',') + ':' + ow + 'x' + oh;
    const msg = { op: 'warp', srcKey: a.ver, sw: a.src.width, sh: a.src.height, H: M, ow, oh, key, filter: p.filter };
    let r;
    for (let attempt = 0; ; attempt++) {
      try {
        r = await job(msg);
        if (r.need === 'src') {
          if (!a.srcData) a.srcData = a.src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, a.src.width, a.src.height);
          const buf = a.srcData.data.buffer.slice(0);
          r = await job({ ...msg, src: buf }, [buf]);
        }
        if (r.need) throw new Error('worker lost state');
        break;
      } catch (e) {
        if (attempt >= 1) throw e;
        W = false; // the worker is unhappy: do it here
      }
    }
    a.warpKey = key;
    await takeResult(p, a, r);
  }
  async function refilter(p) {
    if (!(A && A.pid === p.id && A.warpKey)) return warpAndFilter(p);
    let r;
    try { r = await job({ op: 'filter', key: A.warpKey, filter: p.filter }); } catch { r = { need: 'warp' }; }
    if (r.need) return warpAndFilter(p);
    await takeResult(p, A, r);
  }
  async function takeResult(p, a, r) {
    const fc = canvasEl(r.w, r.h);
    fc.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(r.out), r.w, r.h), 0, 0);
    a.fcanvas = fc;
    await finalize(p, a);
  }
  async function finalize(p, a) {
    const fin = rotated(a.fcanvas, p.rot);
    a.final = fin;
    p.ow = fin.width; p.oh = fin.height;
    p.thumb = smallCanvas(fin, 140).toDataURL('image/jpeg', 0.75);
    p.out = await toBlob(fin, 'image/jpeg', 0.82);
    if (p.outUrl) URL.revokeObjectURL(p.outUrl);
    p.outUrl = URL.createObjectURL(p.out);
    p.done = true;
  }
  async function run(text, fn) {
    if (busyCount) return;
    setBusy(text);
    try { await fn(); } catch (e) { console.error(e); toast('משהו השתבש בעיבוד. נסו שוב', { kind: 'warn' }); }
    finally { setBusy(null); paint(); }
  }
  const process = p => run('מיישר ומחדד את הדף…', async () => { await warpAndFilter(p); step = 'enhance'; result.classList.add('fresh'); });
  const setFilter = (p, f) => { if (p.filter === f && p.done) return; p.filter = f; run('מחדד…', () => refilter(p)); };
  const rotate = p => run('מסובב…', async () => {
    p.rot = (p.rot + 1) % 4;
    if (A && A.pid === p.id && A.fcanvas) await finalize(p, A); else await warpAndFilter(p);
  });
  function select(i) {
    if (busyCount || i === cur) return;
    cur = i;
    const p = page();
    if (p.done) { step = 'enhance'; paint(); }
    else run('פותח את העמוד…', async () => { await ensureActive(p); step = 'crop'; });
  }
  function move(d) {
    const j = cur + d;
    if (j < 0 || j >= pages.length) return;
    [pages[cur], pages[j]] = [pages[j], pages[cur]];
    cur = j; haptic(8); paint();
  }
  function removePage() {
    const p = page(), at = cur;
    pages.splice(cur, 1);
    if (!pages.length) { cur = -1; destroy(); toast('הסריקה בוטלה'); return; }
    cur = Math.min(at, pages.length - 1);
    const q = page();
    if (q.done) { step = 'enhance'; paint(); } else run('פותח את העמוד…', async () => { await ensureActive(q); step = 'crop'; });
    toast('העמוד נמחק', { action: 'ביטול', onAction: () => { if (destroyed) return; pages.splice(at, 0, p); cur = at; step = p.done ? 'enhance' : 'crop'; if (p.done) paint(); else run('פותח…', () => ensureActive(p)); } });
  }
  function retake() {
    const p = page();
    pages.splice(cur, 1);
    cur = pages.length - 1;
    if (pages.length) { step = page().done ? 'enhance' : 'crop'; paint(); }
    if (p.outUrl) URL.revokeObjectURL(p.outUrl);
    openCamera();
  }
  async function finish() {
    if (busyCount) return;
    setBusy('מכין את העמודים…');
    try {
      for (let i = 0; i < pages.length; i++) {
        if (pages[i].done) continue;
        busyText.textContent = `מעבד עמוד ${i + 1} מתוך ${pages.length}…`;
        await warpAndFilter(pages[i]);
      }
    } catch (e) { console.error(e); setBusy(null); toast('משהו השתבש בעיבוד. נסו שוב', { kind: 'warn' }); paint(); return; }
    setBusy(null);
    paint();
    let thumbBlob = null;
    try {
      const im = await decodeImage(pages[0].out, 360);
      thumbBlob = await toBlob(im, 'image/jpeg', 0.72);
    } catch { /* no thumb, the list uses page 1 */ }
    const doc = await finishSheet(ctx, {
      pages: pages.map(p => ({ blob: p.out, w: p.ow, h: p.oh, mime: 'image/jpeg', ext: 'jpg' })),
      thumbBlob, thumbUrls: pages.map(p => p.thumb), meta: st.meta,
    });
    if (doc && doc.id) {
      const c = catOf(doc.category);
      if (st.meta.stay) destroy({ then: () => toast(`נשמר בתיקייה ${c.emoji} ${c.short} ✓`, { kind: 'ok', action: 'לצפייה', onAction: () => mod.open(ctx, doc.id) }) });
      else destroy({ then: () => { nav('docs/f/' + doc.id); toast(`נשמר בתיקייה ${c.emoji} ${c.short} ✓`, { kind: 'ok' }); } });
    } else if (doc === 'deferred') {
      destroy();
      toast('הסריקה שמורה בטלפון ותעלה לבד כשיהיה אינטרנט', { kind: 'ok' });
    }
  }

  // ----- crop editor -----
  function layoutCrop() {
    if (!A || !page() || step !== 'crop') return;
    const r = stage.getBoundingClientRect();
    const pad = 28;
    const sc = Math.min((r.width - pad * 2) / A.src.width, (r.height - pad * 2) / A.src.height);
    const dw = Math.max(40, Math.round(A.src.width * sc)), dh = Math.max(40, Math.round(A.src.height * sc));
    crop.style.width = dw + 'px'; crop.style.height = dh + 'px';
    if (srcCv._for !== A.ver + ':' + dw) {
      srcCv.width = Math.round(dw * dpr); srcCv.height = Math.round(dh * dpr);
      const x = srcCv.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(A.src, 0, 0, srcCv.width, srcCv.height);
      srcCv._for = A.ver + ':' + dw;
    }
    A.disp = { w: dw, h: dh, sc };
    svg.setAttribute('viewBox', `0 0 ${dw} ${dh}`);
    drawQuad();
  }
  function drawQuad() {
    const p = page();
    if (!A || !A.disp || !p) return;
    const { w, h: hh } = A.disp;
    const pts = p.corners.map(([x, y]) => [x * w, y * hh]);
    shade.setAttribute('d', `M-2000 -2000H${w + 2000}V${hh + 2000}H-2000Z M${pts.map(q => q.join(' ')).join(' L')} Z`);
    poly.setAttribute('points', pts.map(q => q.join(',')).join(' '));
    pts.forEach(([x, y], i) => { handles[i].style.left = x + 'px'; handles[i].style.top = y + 'px'; });
    for (let i = 0; i < 4; i++) {
      const a = pts[i], b = pts[(i + 1) % 4];
      const m = mids[i];
      m.style.left = (a[0] + b[0]) / 2 + 'px'; m.style.top = (a[1] + b[1]) / 2 + 'px';
      m.style.transform = `translate(-50%,-50%) rotate(${Math.atan2(b[1] - a[1], b[0] - a[0])}rad)`;
    }
  }
  function animateCorners(p, target, ms = 380) {
    const from = p.corners.map(c => [...c]);
    const t0 = performance.now();
    const ease = t => 1 - Math.pow(1 - t, 3);
    const tick = now => {
      if (page() !== p || destroyed) { p.corners = target.map(c => [...c]); return; }
      const t = Math.min(1, (now - t0) / ms), e = ease(t);
      p.corners = from.map((c, i) => [c[0] + (target[i][0] - c[0]) * e, c[1] + (target[i][1] - c[1]) * e]);
      drawQuad();
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  let hintT;
  function flashHint(t) { hint.textContent = t; hint.classList.add('on'); clearTimeout(hintT); hintT = setTimeout(() => hint.classList.remove('on'), 2600); }
  // drag: grab the nearest corner (big target) or an edge's middle
  let drag = null;
  crop.addEventListener('pointerdown', e => {
    const p = page();
    if (!p || !A || !A.disp || step !== 'crop') return;
    const r = crop.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    const pts = p.corners.map(([x, y]) => [x * A.disp.w, y * A.disp.h]);
    let bi = -1, bd = 1e9;
    pts.forEach((q, i) => { const d = Math.hypot(q[0] - px, q[1] - py); if (d < bd) { bd = d; bi = i; } });
    let edge = -1;
    if (bd > 52) {
      let md = 1e9;
      for (let i = 0; i < 4; i++) { const a = pts[i], b = pts[(i + 1) % 4]; const d = Math.hypot((a[0] + b[0]) / 2 - px, (a[1] + b[1]) / 2 - py); if (d < md) { md = d; edge = i; } }
      if (md > 40) edge = -1;
      if (edge < 0) return;
    }
    e.preventDefault();
    crop.setPointerCapture(e.pointerId);
    drag = edge >= 0
      ? { edge, id: e.pointerId, sx: px, sy: py, start: p.corners.map(c => [...c]) }
      : { i: bi, id: e.pointerId, ox: pts[bi][0] - px, oy: pts[bi][1] - py };
    if (drag.i != null) handles[bi].classList.add('on'); else mids[edge].classList.add('on');
    haptic(6);
    moveDrag(e);
  });
  function moveDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const p = page(); const r = crop.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    const cl = v => Math.min(1, Math.max(0, v));
    let lx, ly;
    if (drag.i != null) {
      p.corners[drag.i] = [cl((px + drag.ox) / A.disp.w), cl((py + drag.oy) / A.disp.h)];
      [lx, ly] = p.corners[drag.i];
    } else {
      const dx = (px - drag.sx) / A.disp.w, dy = (py - drag.sy) / A.disp.h;
      const a = drag.edge, b = (drag.edge + 1) % 4;
      p.corners[a] = [cl(drag.start[a][0] + dx), cl(drag.start[a][1] + dy)];
      p.corners[b] = [cl(drag.start[b][0] + dx), cl(drag.start[b][1] + dy)];
      lx = (p.corners[a][0] + p.corners[b][0]) / 2; ly = (p.corners[a][1] + p.corners[b][1]) / 2;
    }
    p.auto = false;
    drawQuad();
    drawLoupe(lx, ly, px);
  }
  crop.addEventListener('pointermove', moveDrag);
  const endDrag = e => {
    if (!drag || e.pointerId !== drag.id) return;
    handles.forEach(x => x.classList.remove('on')); mids.forEach(x => x.classList.remove('on'));
    drag = null; loupe.hidden = true;
  };
  crop.addEventListener('pointerup', endDrag);
  crop.addEventListener('pointercancel', endDrag);
  function drawLoupe(nx, ny, fingerX) {
    if (!A || !A.disp) return;
    const L = 120, Z = 2.6;
    const lc = loupeCv.getContext('2d');
    const sw = A.src.width, sh = A.src.height;
    const r = (L / 2) / (A.disp.sc * Z); // source px radius
    const cx = nx * sw, cy = ny * sh;
    lc.fillStyle = '#000'; lc.fillRect(0, 0, loupeCv.width, loupeCv.height);
    lc.drawImage(A.src, cx - r, cy - r, 2 * r, 2 * r, 0, 0, loupeCv.width, loupeCv.height);
    const map = ([x, y]) => [((x * sw - (cx - r)) / (2 * r)) * loupeCv.width, ((y * sh - (cy - r)) / (2 * r)) * loupeCv.height];
    const pts = page().corners.map(map);
    lc.strokeStyle = '#e6c36f'; lc.lineWidth = 2 * dpr;
    lc.beginPath(); pts.forEach((q, i) => (i ? lc.lineTo(q[0], q[1]) : lc.moveTo(q[0], q[1]))); lc.closePath(); lc.stroke();
    const m = loupeCv.width / 2;
    lc.strokeStyle = 'rgba(255,255,255,.9)'; lc.lineWidth = 1.5 * dpr;
    lc.beginPath(); lc.moveTo(m - 10 * dpr, m); lc.lineTo(m + 10 * dpr, m); lc.moveTo(m, m - 10 * dpr); lc.lineTo(m, m + 10 * dpr); lc.stroke();
    const sr = stage.getBoundingClientRect(), cr = crop.getBoundingClientRect();
    const fingerAbs = cr.left + fingerX - sr.left;
    loupe.style.left = (fingerAbs < sr.width / 2 ? sr.width - L - 14 : 14) + 'px';
    loupe.hidden = false;
  }

  function fitResult(elx, p) {
    const r = stage.getBoundingClientRect();
    const iw = p.ow || elx.width || 1, ih = p.oh || elx.height || 1;
    const k = Math.min((r.width - 32) / iw, (r.height - 28) / ih);
    elx.style.width = Math.max(20, Math.floor(iw * k)) + 'px';
    elx.style.height = Math.max(20, Math.floor(ih * k)) + 'px';
  }
  // ----- painting -----
  function chip(label, on, onClick, extra = '') { return h('button', { type: 'button', class: 'dz-chip' + (on ? ' on' : '') + extra, onClick }, label); }
  function tool(icon, label, onClick, disabled) { return h('button', { type: 'button', class: 'dz-tool', onClick, disabled: !!disabled }, h('span', { class: 'dz-tool-i' }, icon), h('span', label)); }
  function paint() {
    if (destroyed) return;
    const p = page();
    if (!p) return;
    mount(titleEl, h('b', step === 'crop' ? 'חיתוך הדף' : 'שיפור הסריקה'), pages.length > 1 ? h('span', { class: 'dz-scount' }, h('span', { class: 'num' }, `${cur + 1}/${pages.length}`)) : null);
    crop.hidden = step !== 'crop';
    result.hidden = step !== 'enhance';
    if (step !== 'crop') hint.classList.remove('on');
    if (step === 'crop') {
      layoutCrop();
      requestAnimationFrame(layoutCrop);
      mount(tools,
        tool('✨', 'זיהוי אוטומטי', () => { const d = A && detectQuad(A.src); if (d) { p.auto = true; animateCorners(p, d); haptic(10); } else flashHint('לא מצאנו דף ברור - גררו את הפינות ידנית'); }),
        tool('⬜', 'כל התמונה', () => animateCorners(p, FULL)),
        tool('📷', 'צילום מחדש', retake),
        p.done ? tool('↩︎', 'בלי שינוי', () => { step = 'enhance'; paint(); }) : null);
      mount(acts, h('button', { class: 'btn primary big', type: 'button', onClick: () => process(p) }, 'המשך ✓'));
    } else {
      const show = A && A.pid === p.id && A.final ? A.final : h('img', { src: p.outUrl, alt: 'העמוד הסרוק' });
      mount(result, show);
      fitResult(show, p);
      if (result.classList.contains('fresh')) { show.classList.add('dz-pop'); result.classList.remove('fresh'); }
      mount(tools,
        h('div', { class: 'dz-chips' },
          chip('📄 מסמך', p.filter === 'doc', () => setFilter(p, 'doc')),
          chip('🎨 צבע', p.filter === 'color', () => setFilter(p, 'color')),
          chip('⬛ שחור-לבן', p.filter === 'bw', () => setFilter(p, 'bw')),
          chip('🖼️ מקור', p.filter === 'orig', () => setFilter(p, 'orig'))),
        h('div', { class: 'dz-toolrow' },
          tool('↻', 'סיבוב', () => rotate(p)),
          tool('✂️', 'חיתוך', () => run('פותח…', async () => { await ensureActive(p); step = 'crop'; })),
          pages.length > 1 ? tool('→', 'לפני', () => move(-1), cur === 0) : null,
          pages.length > 1 ? tool('←', 'אחרי', () => move(1), cur === pages.length - 1) : null,
          tool('🗑️', 'מחיקה', removePage)));
      mount(acts,
        h('button', { class: 'btn ghost', type: 'button', onClick: openCamera }, '📷 עוד עמוד'),
        h('button', { class: 'btn primary', type: 'button', onClick: finish }, `סיום${pages.length > 1 ? ` · ${pages.length} עמ׳` : ''} ✓`));
    }
    mount(strip,
      pages.map((q, i) => h('button', { type: 'button', class: 'dz-sp' + (i === cur ? ' on' : ''), 'aria-label': `עמוד ${i + 1}`, onClick: () => select(i) },
        h('img', { src: q.thumb, alt: '' }), h('b', { class: 'num' }, i + 1), q.done ? null : h('i', { class: 'dz-sp-dot' }))),
      h('button', { type: 'button', class: 'dz-sp add', 'aria-label': 'עוד עמוד', onClick: openCamera }, '+'));
    const on = strip.querySelector('.dz-sp.on');
    on && on.scrollIntoView && on.scrollIntoView({ inline: 'center', block: 'nearest' });
  }

  Object.assign(st, { addFiles, openCamera, destroy, el });
  return st;
}

// ================================================================================================
// Screens
// ================================================================================================
let cssDone = false;
function ensureCss() {
  if (cssDone || document.getElementById('css-docs')) { cssDone = true; return; }
  const s = document.createElement('style');
  s.id = 'css-docs';
  s.textContent = CSS;
  document.head.appendChild(s);
  cssDone = true;
}

function docRow(ctx, f, { showCat = true, onClick } = {}) {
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
const draftAsDoc = d => {
  if (!d._u && d.thumbBlob) { try { d._u = URL.createObjectURL(d.thumbBlob); } catch {} }
  return { id: d.id, _draft: true, title: d.meta.title, category: d.meta.category, docDate: d.meta.docDate, pages: d.pages, _thumbUrl: d._u || null };
};
const openDoc = id => { viewerFromApp = true; nav('docs/f/' + id); };

function backLink(label, onClick) { return h('button', { type: 'button', class: 'dz-back', onClick }, label); }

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

function renderHome(wrap, ctx) {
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
    const pend = drafts.map(draftAsDoc);
    if (q) {
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      const hits = list.filter(f => {
        const c = catOf(f.category);
        const hay = [f.title, f.note, c.name, c.short, adder(f), docDay(f) && fullDate(docDay(f))].join(' ').toLowerCase();
        return words.every(w => hay.includes(w));
      }).sort(byDocDate);
      mount(body, hits.length
        ? h('div', { class: 'card' }, h('div', { class: 'muted dz-hits' }, `${plural(hits.length, 'נמצא מסמך אחד', 'מסמכים נמצאו')}`), h('div', { class: 'dz-rows' }, hits.map(f => docRow(ctx, f))))
        : empty('🔍', `לא מצאנו "${q}"`, h('button', { class: 'btn ghost', onClick: () => { search.value = ''; q = ''; paint(); } }, 'ניקוי החיפוש')));
      return;
    }
    const recent = [...list].sort((a, b) => String(b.addedAt || b._at || '').localeCompare(String(a.addedAt || a._at || ''))).slice(0, 12);
    mount(body,
      pend.length ? h('div', { class: 'card warn' },
        h('div', { class: 'card-head' }, h('h3', `⏳ ${plural(pend.length, 'מסמך ממתין', 'מסמכים ממתינים')} להעלאה`),
          h('button', { class: 'btn sm', onClick: () => flushDrafts({ loud: true }) }, '🔄 לנסות עכשיו')),
        h('div', { class: 'dz-rows' }, drafts.map(d => docRow(ctx, draftAsDoc(d), {
          onClick: async () => { if (await confirmDialog(`למחוק את "${d.meta.title}" שעוד לא הועלה?`, { ok: 'מחיקה', danger: true })) discardDraft(d); },
        })))) : null,
      renewStrip(ctx, list),
      !list.length ? h('div', { class: 'card framed dz-first' },
        h('h3', 'מתחילים מהחשובים 👇'),
        h('p', { class: 'muted' }, 'אחרי הביקורת של 18/11 הפקח ביקש לראות קודם כל את תיק ההדברה. כדאי לסרוק עכשיו את שלושת אלה:'),
        h('div', { class: 'dz-firstbtns' },
          h('button', { class: 'btn primary', onClick: () => startScan(ctx, { category: 'pest' }) }, '🐜 דוח ההדברה האחרון'),
          h('button', { class: 'btn ghost', onClick: () => startScan(ctx, { category: 'license', title: 'רישיון יצרן 103453' }) }, '📜 רישיון יצרן 103453'),
          h('button', { class: 'btn ghost', onClick: () => startScan(ctx, { category: 'health', title: 'דוח ביקורת משרד הבריאות 18/11/2026', docDate: '2026-11-18' }) }, '🏛️ דוח הביקורת מ-18/11'))) : readyCard(ctx, list),
      ui.section('תיקיות', folderTiles(list)),
      recent.length ? ui.section('אחרונים', h('div', { class: 'card' }, h('div', { class: 'dz-rows' }, recent.map(f => docRow(ctx, f))))) : null);
  };
  search.addEventListener('input', () => { q = search.value.trim(); paint(); });
  const offD = (draftSubs.add(paint), () => draftSubs.delete(paint));
  const offDrop = dropZone(wrap, ctx, {});
  refreshDrafts();
  const off = ui.live(store, [COL], body, paint);
  return () => { off(); offD(); offDrop(); };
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
    h('p', { class: 'muted' }, 'סעיף 8.29 בדוח הביקורת: דוח הדברה חודשי בתיק (ולהעלות לפורטל שירותי המזון).'),
    h('div', { class: 'dz-months' }, months.map(x => h('button', {
      type: 'button', class: 'dz-month' + (x.has.length ? ' ok' : x.cur ? ' cur' : ' miss'),
      title: x.has.length ? x.has[0].title : 'חסר - לחצו לסריקה',
      onClick: () => x.has.length ? openDoc(x.has[0].id) : startScan(ctx, { category: 'pest', title: `דוח הדברה ${monthName(x.key + '-01')}`, docDate: x.cur ? todayISO() : x.key + '-01' }),
    }, h('span', { class: 'dz-month-n' }, x.d.toLocaleDateString('he-IL', { month: 'short' })), h('span', { class: 'dz-month-i' }, x.has.length ? '✓' : x.cur ? '•' : '✕')))));
}

function renderFolder(wrap, ctx, catId) {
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
      fs.length ? [...groups].map(([y, g]) => ui.section(y, h('div', { class: 'card' }, h('div', { class: 'dz-rows' }, g.map(f => docRow(ctx, f, { showCat: false }))))))
        : empty(c.emoji, `התיקייה "${c.short}" עוד ריקה. מצלמים את המסמך הראשון?`, h('button', { class: 'btn primary', onClick: () => startScan(ctx, { category: c.id }) }, '📷 סריקה')));
  };
  const offDrop = dropZone(wrap, ctx, { category: c.id });
  const off = ui.live(store, [COL], body, paint);
  return () => { off(); offDrop(); };
}

// ---------- viewer ----------
async function editDetails(ctx, f) {
  const v = await formDialog('פרטי המסמך', [
    { key: 'title', label: 'שם המסמך', value: f.title, required: true },
    { key: 'category', label: 'תיקייה', type: 'select', value: catOf(f.category).id, options: CATS.map(c => ({ value: c.id, label: `${c.emoji} ${c.name}` })) },
    { key: 'docDate', label: 'תאריך המסמך', type: 'date', value: f.docDate || '', half: true },
    { key: 'expires', label: 'בתוקף עד', type: 'date', value: f.expires || '', half: true },
    { key: 'note', label: 'הערה', type: 'textarea', value: f.note || '', rows: 2 },
  ]);
  if (!v) return;
  store.update(COL, f.id, { title: v.title, category: v.category, docDate: v.docDate, expires: v.expires || '', note: v.note });
  toast('נשמר ✓', { kind: 'ok' });
}
function moveSheet(f) {
  const m = modal({
    title: 'העברה לתיקייה',
    body: h('div', { class: 'm-docs' }, h('div', { class: 'dz-cats big' }, CATS.map(c => h('button', {
      type: 'button', class: 'dz-cat' + (catOf(f.category).id === c.id ? ' on' : ''),
      onClick: () => { store.update(COL, f.id, { category: c.id }); m.close(); toast(`הועבר ל${c.emoji} ${c.short}`, { kind: 'ok' }); },
    }, h('span', { class: 'dz-cat-e' }, c.emoji), h('span', c.short))))),
  });
}
async function deleteDoc(f) {
  if (!(await confirmDialog(`למחוק את "${f.title}" לצמיתות? ${plural((f.pages || []).length, 'העמוד יימחק', 'העמודים יימחקו')} גם מהשרת.`, { ok: 'מחיקה', danger: true, title: 'מחיקת מסמך' }))) return false;
  for (const p of f.pages || []) store.deleteFile(p.path).catch(() => {});
  if (f.thumb) store.deleteFile(f.thumb).catch(() => {});
  store.remove(COL, f.id);
  toast('המסמך נמחק');
  return true;
}

let viewerFromApp = false;
function renderViewer(wrap, ctx, id) {
  const f0 = store.get(COL, id);
  if (!f0) {
    mount(wrap, empty('🔍', 'המסמך לא נמצא (אולי נמחק)', h('button', { class: 'btn primary', onClick: () => nav('docs') }, 'לתיקיית המסמכים')));
    return null;
  }
  ctx.setTitle(f0.title);
  const cameIn = viewerFromApp; viewerFromApp = false;
  let doc = f0, idx = 0, prep = null, prepKey = '';
  const close = () => { if (cameIn) history.back(); else nav('docs/c/' + catOf(doc.category).id); };
  const titleEl = h('div', { class: 'dz-vtitle' });
  const counter = h('span', { class: 'dz-vcount num' });
  const pagesEl = h('div', { class: 'dz-vpages', dir: 'rtl' });
  const info = h('div', { class: 'dz-vinfo' });
  const nextBtn = h('button', { class: 'dz-varrow next', 'aria-label': 'העמוד הבא', onClick: () => go(idx + 1) }, '‹');
  const prevBtn = h('button', { class: 'dz-varrow prev', 'aria-label': 'העמוד הקודם', onClick: () => go(idx - 1) }, '›');
  const layer = h('div', { class: 'm-docs dz-viewer no-print', role: 'dialog', 'aria-label': f0.title },
    h('div', { class: 'dz-vtop' },
      h('button', { class: 'dz-ibtn', 'aria-label': 'חזרה', onClick: close }, '→'),
      titleEl, counter),
    h('div', { class: 'dz-vstage' }, pagesEl, prevBtn, nextBtn),
    info,
    h('div', { class: 'dz-vacts' },
      h('button', { class: 'dz-vact primary', onClick: () => share() }, h('span', '📤'), 'שיתוף'),
      h('button', { class: 'dz-vact', onClick: () => downloadPdf() }, h('span', '⬇️'), 'הורדה'),
      h('button', { class: 'dz-vact', onClick: () => printDoc(doc) }, h('span', '🖨️'), 'הדפסה'),
      h('button', { class: 'dz-vact', onClick: () => editDetails(ctx, doc) }, h('span', '✏️'), 'פרטים'),
      h('button', { class: 'dz-vact', onClick: () => moreSheet() }, h('span', '⋯'), 'עוד')));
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
  function paintHead() {
    const c = catOf(doc.category), ex = expiryInfo(doc);
    mount(titleEl, h('b', doc.title), h('span', `${c.emoji} ${c.short}${docDay(doc) ? ' · ' + fullDate(docDay(doc)) : ''}`));
    mount(info,
      ex ? h('span', { class: 'pill ' + ex.kind }, ex.kind === 'ok' ? `✓ ${ex.text}` : `⏳ ${ex.text}`) : null,
      doc.replacedBy ? h('button', { class: 'pill info', onClick: () => nav('docs/f/' + doc.replacedBy) }, 'הוחלף בגרסה חדשה ←') : null,
      doc.linkCol === 'pest' && doc.linkId && ctx.module('safety') && store.get('pest', doc.linkId)
        ? h('button', { class: 'pill info', onClick: () => ctx.nav('safety/pest') }, '🐜 מקושר לביקור המדביר ←') : null,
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
        urlFor(p.path).then(u => { img.src = u; }).catch(() => { sp.remove(); box.appendChild(h('div', { class: 'dz-vpdf' }, h('div', '📶'), h('p', 'לא הצלחנו לטעון את העמוד'))); });
        zoomable(box, img, pagesEl);
      } else {
        const card = h('div', { class: 'dz-vpdf' }, h('div', { class: 'dz-vpdf-i' }, '📄'), h('b', 'קובץ PDF'), h('span', { class: 'muted' }, fmtSize(doc.size)));
        const open = h('button', { class: 'btn primary', onClick: async () => { try { window.open(await urlFor(p.path), '_blank', 'noopener'); } catch { toast('לא הצלחנו לפתוח', { kind: 'warn' }); } } }, 'פתיחת הקובץ');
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
    prep = docFiles(doc);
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
    try { const fs = await prepare(); fs.forEach(downloadBlob); toast('הקובץ ירד למכשיר ⬇️', { kind: 'ok' }); }
    catch (e) { console.error(e); toast('לא הצלחנו להכין את הקובץ', { kind: 'warn' }); }
  }
  function moreSheet() {
    const m = modal({
      title: doc.title,
      body: h('div', { class: 'm-docs dz-more' },
        h('button', { class: 'dz-moreb', onClick: () => { m.close(); moveSheet(doc); } }, '📂 העברה לתיקייה אחרת'),
        h('button', { class: 'dz-moreb', onClick: () => { m.close(); startScan(ctx, { category: catOf(doc.category).id, title: doc.title, replaces: doc.id }); } }, '🔁 יש גרסה חדשה - סריקה והחלפה'),
        h('button', { class: 'dz-moreb', onClick: () => { m.close(); runPack([doc], { heading: doc.title, by: (ctx.me() || {}).name }); } }, '🕵️ PDF עם שער של המאפייה'),
        h('button', { class: 'dz-moreb bad', onClick: () => { m.close(); deleteDoc(doc); } }, '🗑️ מחיקת המסמך')),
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
// pinch / double-tap zoom on one page
function zoomable(box, img, carousel) {
  let s = 1, x = 0, y = 0, lastTap = 0, gesture = null;
  const pts = new Map();
  const apply = (anim) => {
    img.style.transition = anim ? 'transform .22s ease' : 'none';
    img.style.transform = `translate(${x}px,${y}px) scale(${s})`;
    const z = s > 1.02;
    box.classList.toggle('zoomed', z);
    carousel.classList.toggle('locked', z);
  };
  const center = () => { const r = box.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const clampPan = () => {
    const r = box.getBoundingClientRect();
    const mx = Math.max(0, (img.offsetWidth * s - r.width) / 2), my = Math.max(0, (img.offsetHeight * s - r.height) / 2);
    x = Math.max(-mx, Math.min(mx, x)); y = Math.max(-my, Math.min(my, y));
  };
  const zoomAt = (fx, fy, ns) => {
    const [cx, cy] = center();
    const px = fx - cx, py = fy - cy;
    x = px - (px - x) * ns / s; y = py - (py - y) * ns / s; s = ns;
    if (s <= 1.02) { s = 1; x = y = 0; }
    clampPan();
  };
  box.addEventListener('pointerdown', e => {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now(), sx: e.clientX, sy: e.clientY });
    if (pts.size === 2 || s > 1) { try { box.setPointerCapture(e.pointerId); } catch {} }
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      gesture = { d0: Math.hypot(a.x - b.x, a.y - b.y), s0: s, x0: x, y0: y, m0: [(a.x + b.x) / 2, (a.y + b.y) / 2] };
    } else if (pts.size === 1) gesture = { pan: true, x0: x, y0: y, sx: e.clientX, sy: e.clientY };
  });
  box.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX; p.y = e.clientY;
    if (pts.size === 2 && gesture && gesture.d0) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const ns = Math.max(1, Math.min(5, gesture.s0 * d / (gesture.d0 || 1)));
      const [cx, cy] = center();
      const m = [(a.x + b.x) / 2, (a.y + b.y) / 2];
      const qx = (gesture.m0[0] - cx - gesture.x0) / gesture.s0, qy = (gesture.m0[1] - cy - gesture.y0) / gesture.s0;
      s = ns; x = m[0] - cx - ns * qx; y = m[1] - cy - ns * qy;
      clampPan(); apply(false);
      e.preventDefault();
    } else if (pts.size === 1 && s > 1 && gesture && gesture.pan) {
      x = gesture.x0 + (e.clientX - gesture.sx); y = gesture.y0 + (e.clientY - gesture.sy);
      clampPan(); apply(false);
      e.preventDefault();
    }
  });
  const up = e => {
    const p = pts.get(e.pointerId);
    pts.delete(e.pointerId);
    if (pts.size < 2 && gesture && gesture.d0) { gesture = null; if (s <= 1.02) { s = 1; x = y = 0; apply(true); } }
    if (!p || e.type === 'pointercancel') return;
    const now = performance.now();
    if (now - p.t < 280 && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 12) {
      if (now - lastTap < 320) { lastTap = 0; if (s > 1) { s = 1; x = y = 0; } else zoomAt(e.clientX, e.clientY, 2.6); apply(true); }
      else lastTap = now;
    }
  };
  box.addEventListener('pointerup', up);
  box.addEventListener('pointercancel', up);
  box.addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.max(1, Math.min(5, s * (e.deltaY < 0 ? 1.15 : 0.87)))); apply(false); }, { passive: false });
}

// ---------- inspector pack ----------
const packSel = new Set();
function presetHealth(list) {
  const yearAgo = addDays(todayISO(), -365);
  const cats = new Set(['health', 'pest', 'license', 'haccp', 'lab', 'staff', 'suppliers']);
  return list.filter(f => cats.has(catOf(f.category).id) && !f.replacedBy && (!f.expires || f.expires >= todayISO()) &&
    (docDay(f) >= yearAgo || ['license', 'haccp'].includes(catOf(f.category).id) || (f.expires && f.expires >= todayISO())));
}
const presetPest = list => { const from = addDays(todayISO(), -366); return list.filter(f => catOf(f.category).id === 'pest' && docDay(f) >= from); };
// the order an inspector reads a file in: licence first, then the last inspection, then pest control...
const PACK_ORDER = ['license', 'health', 'pest', 'haccp', 'lab', 'staff', 'suppliers', 'kosher', 'invoices', 'other'];
function packOrder(list) {
  const order = Object.fromEntries(CATS.map(c => [c.id, PACK_ORDER.includes(c.id) ? PACK_ORDER.indexOf(c.id) : 99]));
  return [...list].sort((a, b) => (order[catOf(a.category).id] - order[catOf(b.category).id]) || byDocDate(a, b));
}
function renderPack(wrap, ctx) {
  ctx.setTitle('תיק לפקח');
  const body = h('div');
  const barInfo = h('div', { class: 'grow dz-pbar-info' });
  const bar = h('div', { class: 'm-docs dz-pbar no-print' }, h('div', { class: 'dz-pbar-in' }, barInfo,
    h('button', { class: 'btn ghost sm', onClick: () => { packSel.clear(); paint(); } }, 'ניקוי'),
    h('button', { class: 'btn primary', onClick: () => make('פקח') }, '📄 הכנת התיק')));
  const setSel = (ids, heading) => { packSel.clear(); ids.forEach(f => packSel.add(f.id)); paint(); if (heading) bar.dataset.heading = heading; haptic(10); if (!ids.length) toast('אין עדיין מסמכים שמתאימים', { kind: 'warn' }); };
  const make = () => {
    const list = packOrder(files().filter(f => packSel.has(f.id)));
    runPack(list, { heading: bar.dataset.heading || 'תיק מסמכים לביקורת', by: (ctx.me() || {}).name });
  };
  mount(wrap,
    h('div', { class: 'dz-topline' }, backLink('→ לתיקיית המסמכים', () => nav('docs'))),
    h('div', { class: 'dz-packhero' },
      h('div', { class: 'dz-packhero-e' }, '🕵️'),
      h('div', null,
        h('h1', { class: 'dz-h1' }, 'תיק לפקח'),
        h('p', { class: 'dz-sub' }, 'בוחרים מסמכים, ומקבלים PDF אחד מסודר: שער של המאפייה, תוכן עניינים וכל העמודים. שולחים בווצאפ או במייל, או מדפיסים.'))),
    h('div', { class: 'dz-presets' },
      h('button', { class: 'dz-preset main', onClick: () => setSel(presetHealth(files()), 'תיק מסמכים לביקורת משרד הבריאות') },
        h('b', '⚡ כל מסמכי הבריאות וההדברה'), h('span', 'מהשנה האחרונה + רישיונות ונהלים בתוקף')),
      h('button', { class: 'dz-preset', onClick: () => setSel(presetPest(files()), 'תיק הדברה - 12 חודשים') },
        h('b', '🐜 תיק הדברה'), h('span', '12 החודשים האחרונים (סעיף\u00a08.29)')),
      h('button', { class: 'dz-preset', onClick: () => setSel(files().filter(f => !f.replacedBy), 'תיק מסמכים') },
        h('b', '📚 הכול'), h('span', 'כל המסמכים בתוקף'))),
    body, h('div', { class: 'dz-pbar-space' }));
  document.body.appendChild(bar);
  const paint = () => {
    const list = files();
    for (const id of [...packSel]) if (!list.some(f => f.id === id)) packSel.delete(id);
    const sel = list.filter(f => packSel.has(f.id));
    const pagesN = sel.reduce((s, f) => s + (f.pages || []).filter(isImg).length, 0);
    const attach = sel.filter(f => (f.pages || []).some(p => !isImg(p))).length;
    mount(barInfo, sel.length ? h('b', `${plural(sel.length, 'מסמך אחד', 'מסמכים')} · ${pagesN} עמ׳`) : h('b', 'בחרו מסמכים'),
      h('div', { class: 'muted' }, sel.length ? (attach ? `שער + תוכן עניינים, ${plural(attach, 'וקובץ ה-PDF נכנס', 'וקובצי ה-PDF נכנסים')} לתיק` : 'שער + תוכן עניינים יתווספו לבד') : 'או לחצו על אחת האפשרויות למעלה'));
    bar.querySelector('.btn.primary').disabled = !sel.length;
    if (!list.length) { mount(body, empty('📂', 'עוד אין מסמכים בתיקייה. סורקים קודם, ואז התיק מוכן בלחיצה.', h('button', { class: 'btn primary', onClick: () => startScan(ctx, {}) }, '📷 סריקת מסמך'))); return; }
    mount(body, CATS.map(c => {
      const fs = list.filter(f => catOf(f.category).id === c.id).sort(byDocDate);
      if (!fs.length) return null;
      const all = fs.every(f => packSel.has(f.id));
      return h('div', { class: 'card dz-pgroup' },
        h('div', { class: 'card-head' }, h('h3', `${c.emoji} ${c.short}`),
          h('button', { class: 'btn ghost sm', onClick: () => { fs.forEach(f => all ? packSel.delete(f.id) : packSel.add(f.id)); paint(); } }, all ? 'ביטול הכול' : 'בחירת הכול')),
        h('div', { class: 'dz-rows' }, fs.map(f => {
          const on = packSel.has(f.id);
          const row = docRow(ctx, f, { showCat: false, onClick: () => { on ? packSel.delete(f.id) : packSel.add(f.id); haptic(6); paint(); } });
          row.classList.add('sel');
          row.setAttribute('role', 'checkbox'); row.setAttribute('aria-checked', on ? 'true' : 'false');
          row.prepend(h('span', { class: 'check' + (on ? ' on' : '') }, on ? '✓' : ''));
          return row;
        })));
    }));
  };
  const off = ui.live(store, [COL], body, paint);
  return () => { off(); bar.remove(); };
}

// ================================================================================================
// Home widgets
// ================================================================================================
function expCard(ctx, exp) {
  const bad = exp.some(f => expiryInfo(f).kind === 'bad');
  return h('div', { class: 'card m-docs ' + (bad ? 'alert' : 'warn') },
    h('div', { class: 'card-head' }, h('h3', '⏳ מסמכים לחידוש'), h('span', { class: 'pill ' + (bad ? 'bad' : 'warn') }, exp.length)),
    h('div', { class: 'dz-rows' }, exp.slice(0, 4).map(f => {
      const ex = expiryInfo(f), c = catOf(f.category);
      return h('div', { class: 'dz-wrow' },
        h('button', { type: 'button', class: 'dz-wrow-main', onClick: () => { viewerFromApp = true; nav('docs/f/' + f.id); } },
          h('span', { class: 'li-emoji' }, c.emoji),
          h('span', { class: 'grow' }, h('b', f.title), h('span', { class: 'dz-wrow-s' }, h('span', { class: 'pill ' + ex.kind }, ex.text), h('span', { class: 'muted num' }, fullDate(f.expires))))),
        h('button', { type: 'button', class: 'btn sm', onClick: () => mod.openScan(ctx, { category: c.id, title: f.title, replaces: f.id }) }, '📷 חידוש'));
    })),
    exp.length > 4 ? h('button', { class: 'btn ghost sm', onClick: () => ctx.nav('docs') }, `ועוד ${exp.length - 4} בתיקייה`) : null);
}
// The monthly pest-report reminder. Safety's visit log (when installed) times it: a visit logged without
// its report → scan that report, linked to the visit; a visit still ahead, or safety's own "the exterminator
// is due" card on the home screen → stay quiet (one pest card on the home screen, not two).
function pestReminder(ctx, list) {
  if (pestThisMonth(list)) return null;
  const m = todayISO().slice(0, 7);
  let safety = null, ps = null;
  try { safety = ctx.module && ctx.module('safety'); ps = safety && safety.pestStatus ? safety.pestStatus(ctx) : null; } catch { ps = null; }
  const visits = (ps && ps.visits) || [];
  const visit = visits.find(v => (v.date || '').slice(0, 7) === m && !list.some(f => f.linkCol === 'pest' && f.linkId === v.id));
  if (visit) return { visit };
  if (safety && safety.pestCardShown && safety.pestCardShown(ctx)) return null;
  if (ps && ps.next && ps.next.slice(0, 7) === m && ps.next > todayISO()) return null;
  return new Date().getDate() >= 20 ? {} : null;
}
function pestCard(ctx, { visit } = {}) {
  const t = visit ? `דוח הדברה ${fullDate(visit.date)}${visit.company ? ' · ' + visit.company : ''}` : '';
  return h('div', { class: 'card warn m-docs' },
    h('div', { class: 'card-head' }, h('h3', visit ? '🐜 לסרוק את דוח המדביר' : '🐜 עוד לא נסרק דוח הדברה החודש')),
    h('p', { class: 'muted' }, visit
      ? ['המדביר ביקר ', visit.date === todayISO() ? 'היום' : visit.date === addDays(todayISO(), -1) ? 'אתמול' : ['ב-', h('span', { class: 'num' }, fullDate(visit.date))],
        visit.company ? ` (${visit.company})` : '', '. סורקים את הדוח שהשאיר, והוא נכנס לתיק ההדברה לפקח (סעיף\u00a08.29).']
      : `סעיף 8.29: הפקח ביקש תיק הדברה עם דוח לכל חודש. סורקים את הדוח של ${monthName()} ושולחים לפורטל.`),
    h('div', { class: 'row wrap' },
      h('button', { class: 'btn primary', onClick: () => mod.openScan(ctx, visit ? { category: 'pest', docDate: visit.date, title: t, linkCol: 'pest', linkId: visit.id } : { category: 'pest' }) }, '📷 סריקה'),
      h('button', { class: 'btn ghost', onClick: () => ctx.nav(visit ? 'safety/pest' : 'docs/c/pest') }, visit ? 'לביקור' : 'לתיק ההדברה')));
}
function draftsCard(ctx) {
  return h('div', { class: 'card warn m-docs' },
    h('div', { class: 'card-head' }, h('h3', `⏳ ${plural(drafts.length, 'סריקה ממתינה', 'סריקות ממתינות')} להעלאה`)),
    h('p', { class: 'muted' }, 'שמורות בטלפון ויעלו לבד כשיהיה אינטרנט.'),
    h('div', { class: 'row wrap' },
      h('button', { class: 'btn primary sm', onClick: () => flushDrafts({ loud: true }) }, '🔄 לנסות עכשיו'),
      h('button', { class: 'btn ghost sm', onClick: () => ctx.nav('docs') }, 'לתיקייה')));
}

const mod = {
  id: 'docs',
  title: 'תיקיית מסמכים',
  CATS,
  catOf,
  render(root, ctx) {
    ensureCss();
    const wrap = h('div', { class: 'm-docs' });
    root.appendChild(wrap);
    const [sub, arg] = ctx.params || [];
    if (sub === 'f' && arg) return renderViewer(wrap, ctx, decodeURIComponent(arg));
    if (sub === 'c' && arg) return renderFolder(wrap, ctx, decodeURIComponent(arg));
    if (sub === 'pack') return renderPack(wrap, ctx);
    return renderHome(wrap, ctx);
  },
  widgets(ctx) {
    const out = [];
    try {
      ensureCss();
      const list = files();
      const exp = expiring(list);
      if (exp.length) out.push({ order: 22, el: expCard(ctx, exp) });
      const pr = pestReminder(ctx, list);
      if (pr) out.push({ order: 28, el: pestCard(ctx, pr) });
      if (drafts.length) out.push({ order: 15, el: draftsCard(ctx) });
    } catch (e) { console.error('docs widgets', e); }
    return out;
  },
  quick(ctx) { return [{ emoji: '📷', label: 'סריקת מסמך', run: c => mod.openScan(c || ctx, {}) }]; },
  badge() { return null; },
  // Opens the camera straight away (must run inside a tap) and shows the folder underneath.
  // A scan linked to another module's record (safety's pest visit) keeps the person on that screen,
  // so they see it attached right after saving; a plain scan shows the folder underneath.
  openScan(ctx, { category, title, linkCol, linkId, replaces, docDate } = {}) {
    ensureCss();
    const stay = !!(linkCol && linkId);
    startScan(ctx, { category: category ? catOf(category).id : undefined, title, linkCol, linkId, replaces, docDate, stay });
    if (!stay && !/^#\/docs(\/|$)/.test(location.hash)) ctx.nav('docs');
  },
  openUpload(ctx, meta = {}) { ensureCss(); startUpload(ctx, meta); },
  listFor(ctx, { category, linkCol, linkId } = {}) {
    let list = store.list(COL);
    if (linkCol && linkId) list = list.filter(f => f.linkCol === linkCol && f.linkId === linkId);
    else if (category) { const c = catOf(category).id; list = list.filter(f => catOf(f.category).id === c); }
    return list.sort(byDocDate);
  },
  open(ctx, id) { viewerFromApp = true; ctx.nav('docs/f/' + id); },
  // what an inspector asks for first: [{cat, label, ok}] (safety's "if the inspector comes tomorrow" uses it)
  readiness() { return readiness(files()); },
};
export default mod;

// ================================================================================================
const CSS = `
.m-docs .dz-topline{display:flex;justify-content:flex-start;margin:2px 0 4px}
.m-docs .dz-back{display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:0 14px;border-radius:999px;font-weight:700;font-size:14px;color:var(--brown-2);background:var(--card);border:1px solid var(--line)}
.m-docs .dz-back:active{transform:scale(.97)}
.m-docs .dz-head{display:flex;align-items:flex-end;justify-content:space-between;gap:10px;margin:8px 2px 12px}
.m-docs .dz-h1{font:900 28px/1.1 var(--serif);color:var(--brown)}
.m-docs .dz-sub{color:var(--muted);font-weight:600;font-size:14px;margin-top:4px}
.m-docs.dz-dragging{outline:3px dashed var(--gold);outline-offset:6px;border-radius:18px}

.m-docs .dz-hero{position:relative;overflow:hidden;border-radius:22px;padding:18px 16px 16px;margin-bottom:14px;color:#fdf3df;
  background:radial-gradient(120% 90% at 85% 0%,rgba(210,171,85,.35),transparent 55%),linear-gradient(155deg,#714522 0%,#3c210d 75%);box-shadow:0 18px 40px -20px rgba(62,35,15,.9)}
.m-docs .dz-hero::before{content:"";position:absolute;inset:0;background:repeating-linear-gradient(115deg,rgba(255,255,255,.025) 0 2px,transparent 2px 9px);pointer-events:none}
.m-docs .dz-scanbtn{position:relative;display:flex;align-items:center;gap:16px;width:100%;text-align:start;color:inherit;padding:2px}
.m-docs .dz-scanbtn:active{transform:scale(.985)}
.m-docs .dz-paper{position:relative;flex:none;width:66px;height:86px;border-radius:5px;background:#fffaf0;box-shadow:0 10px 20px -6px rgba(0,0,0,.65);overflow:hidden;transform:rotate(-7deg);padding-top:6px}
.m-docs .dz-paper i{display:block;height:5px;margin:7px 9px 0;background:#cdb88f;border-radius:3px}
.m-docs .dz-paper em{position:absolute;inset-inline:0;top:-24px;height:22px;background:linear-gradient(180deg,transparent,rgba(214,170,70,.9) 70%,#fff3c4);box-shadow:0 6px 14px rgba(214,170,70,.8);animation:dzBeam 2.8s cubic-bezier(.5,0,.5,1) infinite}
@keyframes dzBeam{0%{top:-24px}55%,100%{top:92px}}
.m-docs .dz-scan-txt{display:flex;flex-direction:column;gap:4px;min-width:0}
.m-docs .dz-scan-t{font:900 27px/1.1 var(--serif);letter-spacing:-.3px}
.m-docs .dz-scan-s{opacity:.82;font-size:14px;line-height:1.35}
.m-docs .dz-hero-row{position:relative;display:flex;gap:8px;margin-top:16px}
.m-docs .dz-hero-row .btn{flex:1;min-height:46px;padding:0 10px;border-color:rgba(253,243,223,.38);color:#fdf3df;background:rgba(255,255,255,.06)}
.m-docs .dz-hero-row .btn.gold{background:linear-gradient(180deg,#d6b25c,#a37b2b);border-color:#a37b2b;color:#fffaf0}

.m-docs .dz-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
.m-docs .dz-tile{position:relative;display:flex;flex-direction:column;align-items:flex-start;gap:3px;padding:14px 12px 12px;border-radius:16px;background:var(--card);border:1px solid var(--line);box-shadow:var(--shadow);text-align:start;min-height:118px;transition:transform .1s}
.m-docs .dz-tile:active{transform:scale(.97)}
.m-docs .dz-tile.none{box-shadow:none;background:transparent;border-style:dashed}
.m-docs .dz-tile.warn{border-color:rgba(180,102,26,.5);background:linear-gradient(0deg,var(--card) 55%,var(--warn-bg))}
.m-docs .dz-tile-e{font-size:30px;line-height:1;margin-bottom:6px;filter:drop-shadow(0 3px 4px rgba(90,52,23,.2))}
.m-docs .dz-tile-c{position:absolute;top:12px;left:12px;font:900 24px/1 var(--serif);color:var(--gold-d)}
.m-docs .dz-tile.none .dz-tile-c{color:var(--muted);opacity:.6}
.m-docs .dz-tile-n{font-weight:800;color:var(--brown);font-size:14.5px;line-height:1.25}
.m-docs .dz-tile-s{font-size:12px;color:var(--muted);font-weight:600;margin-top:auto}
.m-docs .dz-tile.warn .dz-tile-s{color:var(--warn)}

.m-docs .dz-rows{display:flex;flex-direction:column}
.m-docs .dz-row{display:flex;align-items:center;gap:12px;width:100%;padding:10px 2px;border-bottom:1px dashed var(--line);text-align:start;min-height:66px}
.m-docs .dz-row:last-child{border-bottom:none}
.m-docs .dz-row:active{background:var(--line)}
.m-docs .dz-row.draft{opacity:.85}
.m-docs .dz-row-main{flex:1;min-width:0}
.m-docs .dz-row-t{font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--ink)}
.m-docs .dz-row-s{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;font-size:12.5px;color:var(--muted);margin-top:3px}
.m-docs .dz-row .check{width:28px;height:28px}
.m-docs .dz-thumb{position:relative;flex:none;width:46px;height:60px;border-radius:6px;background:var(--paper-2);border:1px solid var(--line);overflow:hidden;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 10px -5px rgba(0,0,0,.4)}
.m-docs .dz-thumb img{width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .25s}
.m-docs .dz-thumb.ok img{opacity:1}
.m-docs .dz-thumb-pdf{font:800 11px/1 var(--sans);color:#fff;background:#b23a2c;padding:4px 6px;border-radius:4px}
.m-docs .dz-thumb-n{position:absolute;bottom:3px;right:3px;min-width:18px;height:18px;padding:0 4px;border-radius:9px;background:rgba(30,18,8,.72);color:#fff;font:800 11px/18px var(--sans);text-align:center}
.m-docs .dz-hits{margin-bottom:4px}

.m-docs .dz-renew{display:flex;gap:10px;overflow-x:auto;margin:0 -14px;padding:2px 14px 10px;scrollbar-width:none;scroll-snap-type:x mandatory}
.m-docs .dz-renew::-webkit-scrollbar{display:none}
.m-docs .dz-rcard{flex:none;width:228px;scroll-snap-align:start;display:flex;flex-direction:column;gap:10px;padding:12px;border-radius:16px;background:var(--card);border:1px solid var(--line);box-shadow:var(--shadow)}
.m-docs .dz-rcard.bad{border-color:rgba(168,58,44,.45);background:linear-gradient(0deg,var(--card) 50%,var(--bad-bg))}
.m-docs .dz-rcard.warn{border-color:rgba(180,102,26,.4);background:linear-gradient(0deg,var(--card) 50%,var(--warn-bg))}
.m-docs .dz-rcard-main{text-align:start;display:flex;flex-direction:column;gap:4px}
.m-docs .dz-rcard-top{display:flex;align-items:center;justify-content:space-between}
.m-docs .dz-rcard-e{font-size:26px}
.m-docs .dz-rcard-t{font-weight:800;color:var(--brown);line-height:1.25}

.m-docs .dz-wrow{display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px dashed var(--line)}
.m-docs .dz-wrow:last-child{border-bottom:none}
.m-docs .dz-wrow-main{flex:1;min-width:0;display:flex;align-items:center;gap:8px;text-align:start}
.m-docs .dz-wrow-main b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--ink)}
.m-docs .dz-wrow-s{display:flex;align-items:center;gap:8px;margin-top:3px}
.m-docs .dz-wrow .btn{flex:none}
.m-docs .dz-ready-card h3{margin-bottom:2px}
.m-docs .dz-readychips{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}
.m-docs .dz-rchip{display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:0 11px 0 12px;border-radius:999px;font:700 13px/1 var(--sans);border:1.5px dashed rgba(180,102,26,.55);color:var(--warn);background:transparent}
.m-docs .dz-rchip span{font-weight:900}
.m-docs .dz-rchip.ok{border:1.5px solid transparent;background:var(--ok-bg);color:var(--ok)}
.m-docs .dz-first p{margin-bottom:12px}
.m-docs .dz-firstbtns{display:flex;flex-direction:column;gap:8px}
.m-docs .dz-firstbtns .btn{justify-content:flex-start}

.m-docs .dz-fhead{display:flex;align-items:center;gap:14px;margin:10px 2px 12px}
.m-docs .dz-fhead-e{font-size:44px;width:68px;height:68px;border-radius:20px;display:flex;align-items:center;justify-content:center;background:var(--card);border:1px solid var(--line);box-shadow:var(--shadow);flex:none}
.m-docs .dz-factions{display:flex;gap:8px;margin-bottom:6px}
.m-docs .dz-factions .btn{flex:1}
.m-docs .dz-months{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;margin-top:10px}
.m-docs .dz-month{display:flex;flex-direction:column;align-items:center;gap:3px;padding:8px 0;border-radius:12px;font-weight:700;font-size:12px;color:var(--muted);background:var(--paper);border:1.5px solid transparent;min-height:52px}
.m-docs .dz-month-i{font-size:15px;font-weight:900}
.m-docs .dz-month.ok{background:var(--ok-bg);color:var(--ok)}
.m-docs .dz-month.miss{background:var(--bad-bg);color:var(--bad)}
.m-docs .dz-month.cur{border-color:var(--gold);border-style:dashed;color:var(--gold-d)}
.m-docs .dz-pestyear p{margin-top:-2px}

/* finish sheet */
.m-docs.dz-finish{display:flex;flex-direction:column;gap:12px}
.m-docs .dz-fthumbs{display:flex;align-items:center;gap:8px;overflow-x:auto;padding-bottom:2px}
.m-docs .dz-fthumb{position:relative;flex:none;width:44px;height:58px;border-radius:5px;overflow:hidden;background:var(--paper-2);border:1px solid var(--line);display:flex;align-items:center;justify-content:center}
.m-docs .dz-fthumb img{width:100%;height:100%;object-fit:cover}
.m-docs .dz-fthumb b{position:absolute;bottom:2px;right:2px;background:rgba(30,18,8,.7);color:#fff;font-size:10px;border-radius:7px;padding:0 4px}
.m-docs .dz-sugg{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;margin-top:-4px}
.m-docs .dz-sugg::-webkit-scrollbar{display:none}
.m-docs .dz-sugg .chip{flex:none}
.m-docs .dz-sugg .chip.sm{min-height:30px;font-size:13px;padding:0 11px}
.m-docs .dz-cats{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}
.m-docs .dz-cats.big{grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px}
.m-docs .dz-cat{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;min-height:58px;padding:6px 2px;border-radius:12px;border:1.5px solid var(--line-2);background:var(--card);font:700 11.5px/1.15 var(--sans);color:var(--brown-2);text-align:center}
.m-docs .dz-cats.big .dz-cat{min-height:76px;font-size:13px}
.m-docs .dz-cat-e{font-size:21px;line-height:1}
.m-docs .dz-cat.on{border-color:var(--gold);background:linear-gradient(180deg,rgba(210,171,85,.22),rgba(210,171,85,.08));color:var(--brown);box-shadow:0 0 0 2px rgba(184,145,58,.25)}
.m-docs .dz-two{display:flex;gap:10px}
.m-docs .dz-two .field{flex:1;min-width:0}
.m-docs .dz-explabel{display:flex;align-items:center;gap:8px;margin-top:-4px}
.m-docs .dz-explabel .dz-sugg{margin:0}
.m-docs .dz-prog{height:10px;border-radius:5px;background:var(--line);overflow:hidden}
.m-docs .dz-prog i{display:block;height:100%;width:0;border-radius:5px;background:linear-gradient(90deg,var(--gold),#e6c36f);transition:width .25s}
.m-docs .dz-err{padding:12px;border-radius:12px;background:var(--warn-bg);border:1px solid rgba(180,102,26,.35);display:flex;flex-direction:column;gap:6px}
.m-docs .dz-ready{display:flex;align-items:center;gap:14px;padding:4px 0 8px}
.m-docs .dz-ready b{word-break:break-word}
.m-docs .dz-ready-ic{font-size:40px;width:64px;height:76px;border-radius:8px;display:flex;align-items:center;justify-content:center;background:var(--paper-2);border:1px solid var(--line);flex:none}
.m-docs.dz-more{display:flex;flex-direction:column;gap:6px}
.m-docs .dz-moreb{display:flex;align-items:center;gap:10px;min-height:52px;padding:0 14px;border-radius:14px;background:var(--paper);font-weight:700;color:var(--brown);text-align:start}
.m-docs .dz-moreb.bad{color:var(--bad)}

/* scanner */
.m-docs.dz-scan{position:fixed;inset:0;z-index:90;display:flex;flex-direction:column;background:#0d0905;color:#f6ead2;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom);overscroll-behavior:contain;animation:dzUp .22s ease;user-select:none;-webkit-user-select:none}
.m-docs.dz-scan.out,.m-docs.dz-viewer.out{opacity:0;transition:opacity .18s}
@keyframes dzUp{from{opacity:0;transform:translateY(16px)}}
.m-docs .dz-stop,.m-docs .dz-vtop{display:flex;align-items:center;gap:8px;min-height:56px;padding:4px 10px}
.m-docs .dz-stitle{flex:1;text-align:center;font-size:16px}
.m-docs .dz-stitle b{font:700 18px/1 var(--serif)}
.m-docs .dz-scount{opacity:.7;margin-inline-start:8px}
.m-docs .dz-ibtn{flex:none;width:44px;height:44px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:19px;color:#f6ead2;background:rgba(255,255,255,.09)}
.m-docs .dz-ibtn:active{background:rgba(255,255,255,.2)}
.m-docs .dz-ghost{visibility:hidden}
.m-docs .dz-stage{position:relative;flex:1;min-height:0;display:flex;align-items:center;justify-content:center;overflow:hidden;touch-action:none;background:radial-gradient(70% 60% at 50% 45%,#231910,#0d0905)}
.m-docs .dz-crop{position:relative;direction:ltr;flex:none;touch-action:none;box-shadow:0 20px 50px -20px #000}
.m-docs .dz-crop canvas{display:block;width:100%;height:100%;border-radius:2px}
.m-docs .dz-svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}
.m-docs .dz-shade{fill:rgba(8,5,2,.55)}
.m-docs .dz-poly{fill:rgba(230,195,111,.08);stroke:#e6c36f;stroke-width:2.5;stroke-linejoin:round;filter:drop-shadow(0 0 6px rgba(230,195,111,.65))}
.m-docs .dz-h{position:absolute;width:48px;height:48px;margin:-24px 0 0 -24px;pointer-events:none;display:flex;align-items:center;justify-content:center}
.m-docs .dz-h::after{content:"";width:24px;height:24px;border-radius:50%;background:rgba(230,195,111,.28);border:3px solid #f1d58c;box-shadow:0 0 0 4px rgba(0,0,0,.28),0 0 16px rgba(230,195,111,.8);transition:transform .12s}
.m-docs .dz-h.on::after{transform:scale(1.35);background:rgba(241,213,140,.55)}
.m-docs .dz-mid{position:absolute;width:30px;height:8px;border-radius:4px;background:#f1d58c;box-shadow:0 0 0 3px rgba(0,0,0,.25);pointer-events:none;opacity:.9}
.m-docs .dz-mid.on{background:#fff}
.m-docs .dz-crop.scanning::after{content:"";position:absolute;inset-inline:0;top:0;height:28%;background:linear-gradient(180deg,transparent,rgba(230,195,111,.35) 80%,rgba(255,240,190,.9));animation:dzSweep .9s cubic-bezier(.5,0,.4,1) forwards;pointer-events:none}
@keyframes dzSweep{from{transform:translateY(-100%)}to{transform:translateY(360%);opacity:0}}
.m-docs .dz-loupe{position:absolute;top:12px;width:120px;height:120px;border-radius:50%;border:3px solid #f1d58c;box-shadow:0 12px 30px rgba(0,0,0,.7);overflow:hidden;pointer-events:none;background:#000;z-index:3}
.m-docs .dz-loupe canvas{width:100%;height:100%;display:block}
.m-docs .dz-result{display:flex;align-items:center;justify-content:center;width:100%;height:100%;padding:16px 18px}
.m-docs .dz-result canvas,.m-docs .dz-result img{display:block;flex:none;border-radius:2px;background:#fff;box-shadow:0 22px 50px -14px #000,0 0 0 1px rgba(255,255,255,.06)}
.m-docs .dz-pop{animation:dzPop .45s cubic-bezier(.2,.9,.25,1.15)}
@keyframes dzPop{from{opacity:.2;transform:scale(.9) perspective(600px) rotateX(8deg)}}
.m-docs .dz-busy{position:absolute;inset:0;z-index:4;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:rgba(13,9,5,.55);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);font-weight:700}
.m-docs .dz-spin{width:46px;height:46px;border-radius:50%;border:4px solid rgba(230,195,111,.22);border-top-color:#f1d58c;animation:dzSpin .8s linear infinite}
@keyframes dzSpin{to{transform:rotate(360deg)}}
.m-docs .dz-hint{position:absolute;bottom:10px;inset-inline:0;margin:auto;width:max-content;max-width:90%;padding:8px 14px;border-radius:999px;background:rgba(0,0,0,.6);font-size:13.5px;font-weight:600;opacity:0;transform:translateY(6px);transition:.25s;pointer-events:none;z-index:2}
.m-docs .dz-hint.on{opacity:1;transform:none}
.m-docs .dz-tools{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:6px;padding:8px 10px 2px}
.m-docs .dz-tools:empty{display:none}
.m-docs .dz-chips,.m-docs .dz-toolrow{width:100%;display:flex;gap:6px;justify-content:center;flex-wrap:wrap}
.m-docs .dz-chip{min-height:38px;padding:0 13px;border-radius:999px;border:1.5px solid rgba(246,234,210,.22);color:#f6ead2;font-weight:700;font-size:14px;display:inline-flex;align-items:center;gap:6px;background:rgba(255,255,255,.04)}
.m-docs .dz-chip.on{background:#f1d58c;border-color:#f1d58c;color:#2a1a0c}
.m-docs .dz-tool{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:62px;min-height:52px;padding:4px;border-radius:12px;color:#f6ead2;font-size:11.5px;font-weight:700}
.m-docs .dz-tool:active{background:rgba(255,255,255,.1)}
.m-docs .dz-tool:disabled{opacity:.3}
.m-docs .dz-tool-i{font-size:20px;line-height:1.1}
.m-docs .dz-strip{display:flex;gap:8px;overflow-x:auto;padding:8px 12px;scrollbar-width:none;align-items:center;min-height:86px}
.m-docs .dz-strip::-webkit-scrollbar{display:none}
.m-docs .dz-sp{position:relative;flex:none;width:52px;height:70px;border-radius:6px;overflow:hidden;background:#2a2018;border:2px solid rgba(255,255,255,.08);transition:transform .15s}
.m-docs .dz-sp.on{border-color:#f1d58c;transform:translateY(-3px);box-shadow:0 8px 16px -6px rgba(241,213,140,.5)}
.m-docs .dz-sp img{width:100%;height:100%;object-fit:cover;display:block}
.m-docs .dz-sp b{position:absolute;bottom:2px;right:2px;min-width:16px;height:16px;border-radius:8px;background:rgba(0,0,0,.7);color:#fff;font:800 10px/16px var(--sans);text-align:center;padding:0 3px}
.m-docs .dz-sp-dot{position:absolute;top:3px;inset-inline-end:3px;width:9px;height:9px;border-radius:50%;background:#f1d58c;box-shadow:0 0 0 2px rgba(0,0,0,.5)}
.m-docs .dz-sp.add{display:flex;align-items:center;justify-content:center;border:2px dashed rgba(246,234,210,.3);background:transparent;color:#f6ead2;font-size:26px;font-weight:300}
.m-docs .dz-acts{display:flex;gap:10px;padding:6px 12px 12px;width:100%;max-width:640px;margin:0 auto}
.m-docs .dz-acts .btn{flex:1;min-height:54px;font-size:17px}
.m-docs .dz-acts .btn.big{width:auto}
.m-docs .dz-acts .btn.ghost{color:#f6ead2;border-color:rgba(246,234,210,.32)}
.m-docs .dz-acts .btn.primary{background:linear-gradient(180deg,#f3d991,#d9b45e);border-color:#d9b45e;color:#2a1a0c;box-shadow:0 10px 24px -10px rgba(241,213,140,.7)}

/* viewer */
.m-docs.dz-viewer{position:fixed;inset:0;z-index:60;display:flex;flex-direction:column;background:#0d0905;color:#f6ead2;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom);animation:dzFade .18s ease}
@keyframes dzFade{from{opacity:0}}
.m-docs .dz-vtitle{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.m-docs .dz-vtitle b{font:700 17px/1.2 var(--serif);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.m-docs .dz-vtitle span{font-size:12.5px;opacity:.7}
.m-docs .dz-vcount{font-weight:800;opacity:.8;padding:0 6px}
.m-docs .dz-vstage{position:relative;flex:1;min-height:0}
.m-docs .dz-vpages{position:absolute;inset:0;display:flex;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;scrollbar-width:none;overscroll-behavior:contain}
.m-docs .dz-vpages::-webkit-scrollbar{display:none}
.m-docs .dz-vpages.locked{overflow:hidden}
.m-docs .dz-vpage{position:relative;flex:none;width:100%;height:100%;scroll-snap-align:center;display:flex;align-items:center;justify-content:center;padding:10px 14px;overflow:hidden;touch-action:pan-x}
.m-docs .dz-vpage.zoomed{touch-action:none}
.m-docs .dz-vpage img{max-width:100%;max-height:100%;border-radius:2px;background:#fff;box-shadow:0 20px 50px -14px #000;opacity:0;transition:opacity .25s;transform-origin:center;user-select:none;-webkit-user-drag:none}
.m-docs .dz-vpage img.ok{opacity:1}
.m-docs .dz-vpage .dz-spin{position:absolute}
.m-docs .dz-vpdf{display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center;padding:30px;border-radius:20px;background:rgba(255,255,255,.05)}
.m-docs .dz-vpdf .muted{color:rgba(246,234,210,.65)}
.m-docs .dz-vpdf-i{font-size:64px}
.m-docs .dz-vpdf .btn.primary{background:#f1d58c;border-color:#f1d58c;color:#2a1a0c}
.m-docs .dz-vframe{width:100%;height:100%;border:0;border-radius:6px;background:#fff}
.m-docs .dz-vframe-bar{position:absolute;bottom:18px;inset-inline:0;display:flex;justify-content:center}
.m-docs .dz-vframe-bar .btn.primary{background:#f1d58c;border-color:#f1d58c;color:#2a1a0c}
.m-docs .dz-varrow{position:absolute;top:50%;transform:translateY(-50%);width:46px;height:46px;border-radius:50%;background:rgba(0,0,0,.45);color:#fff;font-size:30px;line-height:1;display:none;align-items:center;justify-content:center;z-index:2}
.m-docs .dz-varrow.next{left:12px} .m-docs .dz-varrow.prev{right:12px}
@media (pointer:fine){.m-docs .dz-varrow{display:flex}.m-docs .dz-varrow[hidden]{display:none}}
.m-docs .dz-vinfo{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px 10px;padding:8px 14px 2px;font-size:13px}
.m-docs .dz-vinfo:empty{display:none}
.m-docs .dz-vinfo button.pill{min-height:40px;padding:0 14px;cursor:pointer}
.m-docs .dz-vnote{opacity:.9;max-width:100%}
.m-docs .dz-vmeta{opacity:.6}
.m-docs .dz-vacts{display:flex;justify-content:center;gap:4px;padding:8px 8px 12px}
.m-docs .dz-vact{flex:1;max-width:96px;display:flex;flex-direction:column;align-items:center;gap:3px;min-height:58px;padding:6px 2px;border-radius:14px;color:#f6ead2;font-weight:700;font-size:12.5px}
.m-docs .dz-vact span{font-size:22px;line-height:1.1}
.m-docs .dz-vact:active{background:rgba(255,255,255,.1)}
.m-docs .dz-vact.primary{background:rgba(241,213,140,.16);color:#f6dc9a}

/* inspector pack */
.m-docs .dz-packhero{display:flex;gap:14px;align-items:flex-start;margin:8px 2px 14px}
.m-docs .dz-packhero-e{font-size:40px;width:68px;height:68px;flex:none;border-radius:20px;display:flex;align-items:center;justify-content:center;background:linear-gradient(160deg,#714522,#3c210d);box-shadow:var(--shadow)}
.m-docs .dz-packhero .dz-sub{font-weight:500;line-height:1.45}
.m-docs .dz-presets{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:14px}
.m-docs .dz-preset{display:flex;flex-direction:column;align-items:flex-start;gap:4px;padding:12px;border-radius:16px;background:var(--card);border:1.5px solid var(--line-2);text-align:start;min-height:74px}
.m-docs .dz-preset:active{transform:scale(.98)}
.m-docs .dz-preset b{color:var(--brown);font-size:15px}
.m-docs .dz-preset span{color:var(--muted);font-size:12.5px;line-height:1.3}
.m-docs .dz-preset.main{grid-column:1/-1;border-color:var(--gold);background:linear-gradient(160deg,rgba(210,171,85,.24),rgba(210,171,85,.05)),var(--card)}
.m-docs .dz-preset.main b{font-size:17px}
.m-docs .dz-pgroup .card-head{margin-bottom:2px}
.m-docs .dz-row.sel{gap:10px}
.m-docs .dz-pbar-space{height:84px}
.m-docs.dz-pbar{position:fixed;inset-inline:0;bottom:calc(var(--nav-h) + env(safe-area-inset-bottom));z-index:16;background:var(--card);border-top:1px solid var(--line);box-shadow:0 -12px 30px -18px rgba(0,0,0,.45)}
.m-docs .dz-pbar-in{max-width:760px;margin:0 auto;display:flex;align-items:center;gap:8px;padding:10px 14px}
.m-docs .dz-pbar-info{line-height:1.25}
.m-docs .dz-pbar-info b{color:var(--brown)}
.m-docs .dz-pbar-info .muted{font-size:12px}

.m-docs.dz-print{display:none}
@media print{
  .m-docs.dz-print{display:block}
  .m-docs.dz-print img{display:block;width:100%;height:auto;max-height:98vh;object-fit:contain;margin:0 auto;break-after:page;page-break-after:always}
  .m-docs.dz-print img:last-child{break-after:auto;page-break-after:auto}
}
@media (prefers-color-scheme:dark){
  .m-docs .dz-tile.none{background:transparent}
  .m-docs .dz-thumb-pdf{background:#c9503f}
}
@media (min-width:700px){
  .m-docs .dz-presets{grid-template-columns:2fr 1fr 1fr}
  .m-docs .dz-preset.main{grid-column:auto}
  .m-docs .dz-firstbtns{flex-direction:row;flex-wrap:wrap}
  .m-docs .dz-stage{margin:0 auto;width:100%}
}
`;
