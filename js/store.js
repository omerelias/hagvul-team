// Shared data store for the bakery team app.
//
// Every record is a JSON document in a "collection" (orders cart, suppliers, shifts...).
// The store keeps a full copy on the device (localStorage), so the app opens instantly and
// keeps working without internet. Writes are applied on the device at once, then sent to the
// server; if the server can't be reached they wait in an outbox and go out when it can.
//
// Backends:
//   supabase - a single `docs` table (see sql/schema.sql). A team code, sent as the
//              x-team-key header, is checked by row-level security. Changes from other
//              phones arrive through a realtime "something changed" ping plus a light
//              incremental poll (rows whose updated_at moved), so deletes are soft.
//   local    - no server configured: data lives on this device only (demo mode), and other
//              tabs of the same browser stay in step through BroadcastChannel.
import CONFIG from '../config.js';

const LS_CACHE = 'hg:cache:v1';
const LS_OUTBOX = 'hg:outbox:v1';
const LS_SYNC = 'hg:lastSync:v1';
const LS_KEY = 'hg:teamKey';
const POLL_MS = 12000;
// Names on the server (prefixed: the tables live inside a shared Supabase project)
const TABLE = CONFIG.TABLE || 'hagvul_docs';
const RPC_OK = CONFIG.RPC_OK || 'hagvul_team_ok';
const BUCKET = CONFIG.BUCKET || 'hagvul-files';

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function readJSON(k, fallback) {
  try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
}
function writeJSON(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn('storage full?', e); }
}

class Store {
  constructor() {
    // cache: { [col]: { [id]: {data, at, by, deleted} } }
    this.cache = readJSON(LS_CACHE, {});
    this.outbox = readJSON(LS_OUTBOX, []);
    this.lastSync = localStorage.getItem(LS_SYNC) || '1970-01-01T00:00:00Z';
    this.listeners = new Map(); // col | '*' | 'status' -> Set(cb)
    this.status = 'starting';
    this.me = null; // set by the app: {id, name}
    // On localhost (development and tests) the app runs in demo mode unless the address has ?live
    const dev = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && !/[?&]live\b/.test(location.search);
    this.mode = CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY && !dev ? 'supabase' : 'local';
    this._saveTimer = null;
    this._emitQueue = new Set();
    this._emitTimer = null;
  }

  // ---------- team key (supabase mode) ----------
  get teamKey() {
    return localStorage.getItem(LS_KEY) || '';
  }
  setTeamKey(k) {
    localStorage.setItem(LS_KEY, String(k || '').trim());
  }

  // ---------- startup ----------
  async start() {
    // A team code can arrive in the invite link: ...#k=CODE or ?k=CODE
    const m = location.href.match(/[?&#]k=([^&#]+)/);
    if (m) {
      this.setTeamKey(decodeURIComponent(m[1]));
      const url = location.href.replace(/([?&#])k=[^&#]+&?/, '$1').replace(/[?&#]+$/, '').replace(/[?&]#/, '#');
      history.replaceState(null, '', url);
    }

    if (this.mode === 'local') {
      this.bc = 'BroadcastChannel' in window ? new BroadcastChannel('hg-local') : null;
      if (this.bc) this.bc.onmessage = (e) => {
        if (e.data && e.data.type === 'changed') {
          this.cache = readJSON(LS_CACHE, {});
          (e.data.cols || []).forEach(c => this._queueEmit(c));
        }
      };
      this._setStatus('local');
      return;
    }

    if (!this.teamKey) { this._setStatus('needs-key'); return; }
    await this._connect();
  }

  async _connect() {
    let createClient;
    try {
      ({ createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm'));
    } catch (e) { /* offline at first open: keep working from the copy on the device */ }
    if (!createClient) { this._setStatus('offline'); setTimeout(() => this._connect(), 15000); return; }
    this.sb = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { 'x-team-key': this.teamKey } },
      realtime: { params: { eventsPerSecond: 5 } },
    });
    const ok = await this.verifyKey();
    if (ok === false) { this._setStatus('bad-key'); return; }
    this.channel = this.sb.channel('hagvul-team', { config: { broadcast: { self: false } } });
    this.channel.on('broadcast', { event: 'chg' }, () => this.pull());
    this.channel.subscribe();
    await this.pull();
    await this.flush();
    clearInterval(this._poll);
    this._poll = setInterval(() => { this.pull(); this.flush(); }, POLL_MS);
    window.addEventListener('online', () => { this.pull(); this.flush(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { this.pull(); this.flush(); } });
  }

  // true = code accepted, false = rejected, null = couldn't tell (offline)
  async verifyKey() {
    try {
      const { data, error } = await this.sb.rpc(RPC_OK);
      if (error) return null;
      return data === true;
    } catch { return null; }
  }

  // ---------- reading ----------
  list(col, { includeDeleted = false } = {}) {
    const c = this.cache[col] || {};
    const out = [];
    for (const id in c) {
      const r = c[id];
      if (!includeDeleted && r.deleted) continue;
      out.push({ ...r.data, id, _at: r.at, _by: r.by });
    }
    return out;
  }
  get(col, id) {
    const r = this.cache[col] && this.cache[col][id];
    if (!r || r.deleted) return null;
    return { ...r.data, id, _at: r.at, _by: r.by };
  }

  // ---------- writing ----------
  // put(col, doc): creates (no id) or replaces the document. Returns the saved doc.
  put(col, doc) {
    const id = doc.id || uid();
    const data = { ...doc };
    delete data.id; delete data._at; delete data._by;
    const at = new Date().toISOString();
    const by = this.me ? this.me.name : '';
    (this.cache[col] ||= {})[id] = { data, at, by, deleted: false };
    this._enqueue({ col, id, data, by, deleted: false });
    this._changed(col);
    return { ...data, id, _at: at, _by: by };
  }
  // update(col, id, patch): shallow merge into an existing doc (creates it if missing)
  update(col, id, patch) {
    const cur = this.get(col, id) || { id };
    return this.put(col, { ...cur, ...patch, id });
  }
  remove(col, id) {
    const r = this.cache[col] && this.cache[col][id];
    if (!r) return;
    r.deleted = true; r.at = new Date().toISOString();
    this._enqueue({ col, id, data: r.data, by: this.me ? this.me.name : '', deleted: true });
    this._changed(col);
  }

  _enqueue(op) {
    if (this.mode === 'local') return;
    // keep only the latest op for a doc
    this.outbox = this.outbox.filter(o => !(o.col === op.col && o.id === op.id));
    this.outbox.push(op);
    writeJSON(LS_OUTBOX, this.outbox);
    clearTimeout(this._flushT);
    this._flushT = setTimeout(() => this.flush(), 250);
  }

  async flush() {
    if (!this.sb || !this.outbox.length || this._flushing) return;
    this._flushing = true;
    try {
      const batch = this.outbox.slice(0, 200);
      const rows = batch.map(o => ({ col: o.col, id: o.id, data: o.data, updated_by: o.by, deleted: o.deleted }));
      const { error } = await this.sb.from(TABLE).upsert(rows, { onConflict: 'col,id' });
      if (error) throw error;
      // drop what was sent, unless it was changed again meanwhile
      this.outbox = this.outbox.filter(o => !batch.includes(o));
      writeJSON(LS_OUTBOX, this.outbox);
      const cols = [...new Set(batch.map(o => o.col))];
      this.channel && this.channel.send({ type: 'broadcast', event: 'chg', payload: { cols } });
      this._setStatus('online');
      if (this.outbox.length) setTimeout(() => this.flush(), 50);
    } catch (e) {
      console.warn('flush failed', e);
      this._setStatus(navigator.onLine ? 'error' : 'offline');
    } finally {
      this._flushing = false;
    }
  }

  async pull() {
    if (!this.sb || this._pulling) return;
    this._pulling = true;
    try {
      // a little overlap protects against rows committed out of order
      const since = new Date(new Date(this.lastSync).getTime() - 5000).toISOString();
      let from = 0, newest = this.lastSync;
      const changedCols = new Set();
      for (;;) {
        const { data, error } = await this.sb.from(TABLE)
          .select('col,id,data,updated_at,updated_by,deleted')
          .gt('updated_at', since).order('updated_at', { ascending: true }).range(from, from + 999);
        if (error) throw error;
        for (const row of data) {
          // a local edit still waiting in the outbox wins over the server's older copy
          if (this.outbox.some(o => o.col === row.col && o.id === row.id)) continue;
          const c = (this.cache[row.col] ||= {});
          const cur = c[row.id];
          if (cur && cur.at === row.updated_at && !!cur.deleted === !!row.deleted) continue;
          c[row.id] = { data: row.data || {}, at: row.updated_at, by: row.updated_by || '', deleted: !!row.deleted };
          changedCols.add(row.col);
          if (row.updated_at > newest) newest = row.updated_at;
        }
        if (data.length < 1000) break;
        from += 1000;
      }
      this.lastSync = newest;
      localStorage.setItem(LS_SYNC, newest);
      if (changedCols.size) { this._persist(); changedCols.forEach(c => this._queueEmit(c)); }
      this._setStatus('online');
    } catch (e) {
      console.warn('pull failed', e);
      this._setStatus(navigator.onLine ? 'error' : 'offline');
    } finally {
      this._pulling = false;
    }
  }

  // ---------- change notification ----------
  on(col, cb) {
    const cols = Array.isArray(col) ? col : [col];
    cols.forEach(c => { if (!this.listeners.has(c)) this.listeners.set(c, new Set()); this.listeners.get(c).add(cb); });
    return () => cols.forEach(c => this.listeners.get(c) && this.listeners.get(c).delete(cb));
  }
  _changed(col) {
    if (this.bc) {
      // demo mode: other tabs re-read localStorage when told, so write it before telling them.
      // Writes made in one go (a bulk auto-assign...) are saved and announced once, right after.
      (this._bcCols ||= new Set()).add(col);
      if (!this._bcQueued) {
        this._bcQueued = true;
        queueMicrotask(() => {
          this._bcQueued = false;
          clearTimeout(this._saveTimer);
          writeJSON(LS_CACHE, this.cache);
          const cols = [...this._bcCols]; this._bcCols.clear();
          this.bc.postMessage({ type: 'changed', cols });
        });
      }
    } else this._persist();
    this._queueEmit(col);
  }
  _queueEmit(col) {
    this._emitQueue.add(col);
    clearTimeout(this._emitTimer);
    this._emitTimer = setTimeout(() => {
      const cols = [...this._emitQueue];
      this._emitQueue.clear();
      const called = new Set();
      for (const c of [...cols, '*']) {
        const set = this.listeners.get(c);
        if (!set) continue;
        for (const cb of set) {
          if (called.has(cb)) continue;
          called.add(cb);
          try { cb(cols); } catch (e) { console.error(e); }
        }
      }
    }, 30);
  }
  _persist() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => writeJSON(LS_CACHE, this.cache), 120);
  }
  _setStatus(s) {
    if (this.status === s) return;
    this.status = s;
    const set = this.listeners.get('status');
    if (set) for (const cb of set) cb(s);
  }

  // ---------- files (scanned documents) ----------
  // uploadFile(blob, ext) -> path. Server: private Storage bucket guarded by the team code.
  // Demo mode: IndexedDB on this device.
  async uploadFile(blob, ext = 'jpg') {
    const path = `${new Date().toISOString().slice(0, 7)}/${uid()}.${ext}`;
    if (this.mode === 'local') { await idb('put', path, blob); return path; }
    if (!this.sb) throw new Error('אין חיבור לשרת. נסו שוב כשיש אינטרנט.');
    const { error } = await this.sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type || undefined, upsert: false });
    if (error) throw error;
    return path;
  }
  // -> a URL the browser can show or download (valid for an hour on the server)
  async fileUrl(path, { download = false } = {}) {
    if (this.mode === 'local') { const b = await idb('get', path); return b ? URL.createObjectURL(b) : ''; }
    if (!this.sb) throw new Error('אין חיבור לשרת');
    const { data, error } = await this.sb.storage.from(BUCKET).createSignedUrl(path, 3600, download ? { download: true } : undefined);
    if (error) throw error;
    return data.signedUrl;
  }
  async fileBlob(path) {
    if (this.mode === 'local') return idb('get', path);
    if (!this.sb) throw new Error('אין חיבור לשרת');
    const { data, error } = await this.sb.storage.from(BUCKET).download(path);
    if (error) throw error;
    return data;
  }
  async deleteFile(path) {
    if (this.mode === 'local') return idb('delete', path);
    if (!this.sb) return;
    await this.sb.storage.from(BUCKET).remove([path]);
  }

  // for export / backup
  dump() { return JSON.parse(JSON.stringify(this.cache)); }
}

// tiny IndexedDB key-value store for files in demo mode
function idb(op, key, val) {
  return new Promise((res, rej) => {
    const open = indexedDB.open('hg-files', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('f');
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('f', op === 'get' ? 'readonly' : 'readwrite');
      const st = tx.objectStore('f');
      const r = op === 'put' ? st.put(val, key) : op === 'get' ? st.get(key) : st.delete(key);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    };
  });
}

export const store = new Store();
export default store;
