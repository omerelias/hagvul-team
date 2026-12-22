// What waits on this phone for the internet: scans that didn't go up yet (with their pictures, in IndexedDB),
// and page files of deleted documents that still have to leave the server.
import store from '../../core/store.js';
import * as ui from '../../ui/index.js';
import { COL, plural } from './folders.js';
import { primeUrl } from './parts.js';
const { toast, todayISO } = ui;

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

// ---------- scans ----------
// draft = {id, docId, createdAt, by, byId, meta:{title, category, docDate, expires, note, linkCol, linkId, replaces},
//          pages:[{blob, w, h, mime, ext, path}], thumbBlob, thumbPath}
let drafts = [];
const unsaved = new Set(); // drafts this phone had no room to keep: they live only as long as the app is open
const dropped = new Set(); // deleted by the person while going up
const uploading = new Map(); // draft id -> the upload that is running
const signedIn = () => store.mode === 'local' || (!!store.me && store.status !== 'signed-out');
// someone else's scans on a shared phone wait until that person is back (older ones don't say whose they are)
export const waiting = () => drafts.filter(d => !d.byId || (store.me && d.byId === store.me.id));
export const emitDrafts = () => store.touch(COL);

export async function refreshDrafts() {
  try { const kept = (await ddb('all')) || []; drafts = [...kept, ...drafts.filter(d => unsaved.has(d.id))]; } catch { /* no IndexedDB: drafts live in memory only */ }
  emitDrafts();
}
// -> false when the phone couldn't keep it
export async function keepDraft(draft) {
  drafts = [...drafts.filter(d => d.id !== draft.id), draft];
  try { await ddb('put', draft); unsaved.delete(draft.id); return true; } catch (e) { console.warn('no room for the scan', e); unsaved.add(draft.id); return false; }
}
const saveProgress = draft => { if (!unsaved.has(draft.id)) ddb('put', draft).catch(() => {}); };
async function forget(draft) {
  await ddb('delete', draft.id).catch(() => {});
  drafts = drafts.filter(d => d.id !== draft.id);
  unsaved.delete(draft.id);
  emitDrafts();
}

// Uploads the pages and adds the document to the folder. The same draft never goes up twice at once.
export function uploadDraft(draft, onProgress = () => {}) {
  if (!uploading.has(draft.id)) {
    const p = (navigator.locks ? navigator.locks.request('hg-docs-' + draft.id, () => sendDraft(draft, onProgress)) : sendDraft(draft, onProgress));
    uploading.set(draft.id, p);
    p.catch(() => {}).then(() => uploading.delete(draft.id));
  }
  return uploading.get(draft.id);
}
async function sendDraft(draft, onProgress) {
  const inFolder = () => store.list(COL, { includeDeleted: true }).some(f => f.id === draft.docId);
  if (!inFolder()) { // (another tab, or a moment before the app was closed, may have finished it already)
    const total = draft.pages.length + (draft.thumbBlob ? 1 : 0);
    let done = 0;
    for (const p of draft.pages) {
      if (!p.path) {
        p.path = await store.uploadFile(p.blob, p.ext);
        primeUrl(p.path, p.blob);
        saveProgress(draft);
      }
      onProgress(++done / total);
    }
    if (draft.thumbBlob && !draft.thumbPath) {
      draft.thumbPath = await store.uploadFile(draft.thumbBlob, 'jpg');
      primeUrl(draft.thumbPath, draft.thumbBlob);
      saveProgress(draft);
      onProgress(++done / total);
    }
  }
  if (dropped.has(draft.id)) { dropPages(draft); return null; }
  if (!inFolder()) {
    const m = draft.meta;
    store.put(COL, {
      id: draft.docId, title: m.title, category: m.category,
      pages: draft.pages.map(p => ({ path: p.path, w: p.w || 0, h: p.h || 0, mime: p.mime })),
      docDate: m.docDate || todayISO(), expires: m.expires || '', note: m.note || '',
      size: draft.pages.reduce((s, p) => s + (p.blob ? p.blob.size : 0), 0),
      thumb: draft.thumbPath || '', addedAt: draft.createdAt, addedBy: draft.by || '', addedById: draft.byId || (store.me && store.me.id) || '',
      ...(m.linkCol && m.linkId ? { linkCol: m.linkCol, linkId: m.linkId } : {}),
    });
    if (m.replaces && store.get(COL, m.replaces)) store.update(COL, m.replaces, { replacedBy: draft.docId });
  }
  await forget(draft);
  return store.get(COL, draft.docId);
}

let flushing = false;
export async function flushDrafts({ loud = false } = {}) {
  if (flushing || !signedIn() || !waiting().length) return;
  flushing = true;
  let ok = 0, offline = false, refused = false;
  try {
    for (const d of waiting()) {
      try { if (await uploadDraft(d)) ok++; }
      catch (e) { console.warn('a scan is still waiting', e); if (e && e.kind === 'server') refused = true; else { offline = true; break; } }
    }
  } finally { flushing = false; }
  if (ok) toast(`${plural(ok, 'מסמך אחד הועלה', 'מסמכים הועלו')} לתיקייה ✓`, { kind: 'ok' });
  if (loud && offline) toast('עדיין אין חיבור. ננסה שוב לבד כשיחזור האינטרנט', { kind: 'warn' });
  else if (loud && refused) toast('השרת לא קיבל את המסמך. הוא נשאר שמור כאן', { kind: 'warn' });
}
const dropPages = d => { for (const path of [...d.pages.map(p => p.path), d.thumbPath]) if (path) store.deleteFile(path).catch(() => {}); };
export async function discardDraft(d) {
  dropped.add(d.id);
  if (!uploading.has(d.id)) dropPages(d);
  await forget(d);
}

// a draft shown as a document in the lists
const thumbs = new Map(); // draft id -> address of its little picture
export function draftAsDoc(d) {
  if (d.thumbBlob && !thumbs.has(d.id)) { try { thumbs.set(d.id, URL.createObjectURL(d.thumbBlob)); } catch { /* shown without a picture */ } }
  return { id: d.id, _draft: true, title: d.meta.title, category: d.meta.category, docDate: d.meta.docDate, pages: d.pages, _thumbUrl: thumbs.get(d.id) || null };
}

// ---------- page files of deleted documents ----------
// The document goes first and its pages only after the server agreed: a refused delete must not leave a
// document without its pages, and pages that couldn't be deleted now (no internet) are remembered.
const LS_TRASH = 'hg:docs:trash'; // [{id, paths}]
const readTrash = () => { try { return JSON.parse(localStorage.getItem(LS_TRASH)) || []; } catch { return []; } };
const writeTrash = l => { try { l.length ? localStorage.setItem(LS_TRASH, JSON.stringify(l)) : localStorage.removeItem(LS_TRASH); } catch { /* private mode */ } };
export function throwPages(doc) {
  const paths = [...(doc.pages || []).map(p => p.path), doc.thumb].filter(Boolean);
  if (paths.length) writeTrash([...readTrash(), { id: doc.id, paths }]);
  emptyTrash();
}
async function emptyTrash() {
  if (!readTrash().length || !signedIn()) return;
  await store.sync();
  if (store.mode !== 'local' && (store.status !== 'online' || store.pending)) return; // not agreed yet: next time
  for (const t of readTrash()) {
    if (!store.get(COL, t.id)) { // still in the folder = the server refused, so its pages stay
      try { for (const p of t.paths) await store.deleteFile(p); } catch (e) { if (!e || e.kind !== 'server') return; }
    }
    writeTrash(readTrash().filter(x => x.id !== t.id));
  }
}

const again = () => { flushDrafts(); emptyTrash(); };
export function startDrafts() {
  refreshDrafts();
  setTimeout(again, 2500);
  window.addEventListener('online', again);
  setInterval(() => { if (navigator.onLine) again(); }, 60000);
}
