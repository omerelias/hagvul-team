// The team's shared data, as every screen sees it.
//
//   store.list('cart') / get(col, id)          read (always instant, from memory)
//   store.put(col, doc) / update / remove      write (shown at once, sent in the background)
//   store.on(cols, cb)                         told when something changed, here or on another phone
//
// What the screens see = the rows the server confirmed + this phone's unconfirmed changes on top.
// Changes go out in order; when the server refuses one (no permission, someone got there first) it is
// dropped, the screen goes back to the truth and a 'refused' event tells the person why.
// Several tabs of the same phone share one database: one of them syncs at a time (Web Locks), and they
// keep each other up to date through a BroadcastChannel.
import CONFIG from '../config.js';
import { openDb, memoryDb } from './db.js';
import { rpc, files, listen, session, ApiError } from './api.js';
import { diff, apply, join, strip } from './ops.js';

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const LS_ME = 'hg2:me';
const JOIN_MS = 4000, SEND_AFTER = 350;
const STALE_MS = 45 * 86400e3;       // away longer than this: start from a clean copy
const KEEP_LOGS_MS = 400 * 86400e3;  // logs older than 13 months leave the phone (the server keeps them)

class Store {
  constructor() {
    this.mode = CONFIG.DEMO ? 'local' : 'supabase';
    this.rows = new Map();   // col -> Map(id -> {c,i,d,x,r,a,b}) confirmed by the server
    this.ops = [];           // unconfirmed changes, in order
    this.view = new Map();   // col -> Map(id -> state) only for documents that have unconfirmed changes
    this.cursor = null;      // {rev, at}
    this.status = 'starting';
    this.synced = false;     // did a full copy ever arrive on this phone?
    this.listeners = new Map();
    this.me = null;          // {id, name, role} of the person signed in on this phone
    this._emitCols = new Set();
    this._seq = 0;
  }

  // ---------- opening ----------
  // Resolves as soon as the phone's own copy is in memory. Never waits for the network.
  async open() {
    try { this.db = await openDb(); } catch (e) { console.warn('no database on this phone, working from memory', e); this.db = memoryDb(); }
    let saved = { rows: [], ops: [], cursor: null };
    try { saved = await this.db.load(); } catch (e) { console.warn('could not read the saved copy', e); this.db = memoryDb(); }
    try { this.me = JSON.parse(localStorage.getItem(LS_ME) || 'null'); } catch { this.me = null; }
    const old = Date.now() - KEEP_LOGS_MS, dead = [];
    for (const r of saved.rows) {
      if ((r.c === 'checkLogs' || r.c === 'temps') && Date.parse(r.a) < old) { dead.push([r.c, r.i]); continue; }
      this._setRow(r);
    }
    if (dead.length) this.db.removeRows(dead).catch(() => {});
    this.ops = saved.ops.sort((a, b) => a.seq - b.seq);
    this._seq = this.ops.length ? this.ops[this.ops.length - 1].seq : 0;
    this.cursor = saved.cursor || null;
    this.synced = this.mode === 'local' || !!this.cursor;
    this._rebuild();
    this._tabs();
    if (this.mode === 'local') this._setStatus('local');
    else if (!session.token) this._setStatus('signed-out');
  }
  // Starts syncing in the background.
  connect() {
    if (this.mode === 'local' || this._connected || !session.token) return;
    this._connected = true;
    const go = () => { if (!document.hidden) this.sync(); };
    this._poll = setInterval(go, CONFIG.POLL_MS);
    window.addEventListener('online', go);
    window.addEventListener('offline', () => this._setStatus('offline'));
    document.addEventListener('visibilitychange', go);
    this.sync();
  }
  get pending() { return this.ops.length; }

  // ---------- signing in ----------
  // -> {ok:true, me} | {error:'bad_code'|'slow_down'}; throws ApiError when there is no connection
  async login(code, device) {
    const r = await rpc('login', { p_code: code, p_device: device });
    if (r.error) return r;
    if (!this.me || this.me.id !== r.me.id) { await this.db.wipe({ ops: true }).catch(() => {}); this.rows.clear(); this.ops = []; this.cursor = null; this.synced = false; this._rebuild(); }
    session.token = r.token;
    this._setMe(r.me);
    this._setStatus('starting');
    this._tell({ t: 'reload' });
    this.connect(); this.sync();
    return { ok: true, me: r.me };
  }
  async logout() {
    if (this.ops.length) await this.sync().catch(() => {});
    try { await rpc('logout'); } catch { /* offline: the token is thrown away here anyway */ }
    await this._forget({ ops: true });
  }
  // This phone is not signed in any more. The team's data leaves it; changes that never got out wait for the
  // same person to come back.
  async _forget({ ops = false } = {}) {
    session.token = '';
    this.rows.clear(); this.cursor = null; this.synced = false;
    if (ops) { this.ops = []; this._setMe(null); }
    await this.db.wipe({ ops }).catch(() => {});
    this._rebuild();
    this._tell({ t: 'reload' });
    this._setStatus('signed-out');
  }
  _setMe(me) {
    const next = me ? { id: me.id, name: me.name || '', role: me.role || 'staff' } : null;
    if (JSON.stringify(next) === JSON.stringify(this.me)) return;
    this.me = next;
    try { next ? localStorage.setItem(LS_ME, JSON.stringify(next)) : localStorage.removeItem(LS_ME); } catch { /* private mode */ }
    this._queueEmit('employees');
  }
  invite(empId) { return this._ask('invite', { p_emp: empId }); }         // -> {code, days}
  devices() { return this._ask('devices'); }                             // -> {devices:[{sid, emp, device, since, seen, current}]}
  revoke({ sid = null, emp = null }) { return this._ask('revoke', { p_sid: sid, p_emp: emp }); }
  // who changed what: [{seq, at, emp_id, emp_name, col, id, act:'new'|'set'|'del', before, after}] newest first
  async changes(cols, { from = null, id = null, limit = 200 } = {}) {
    if (this.mode === 'local') return [];
    return (await this._ask('changes', { p_cols: cols, p_from: from, p_id: id, p_limit: limit })).changes;
  }
  async _ask(fn, args) {
    if (this.mode === 'local') throw new ApiError('server', 'במצב הדגמה אין שרת');
    const r = await rpc(fn, args);
    if (r.error === 'signed_out') { await this._forget(); throw new ApiError('server', 'צריך להיכנס מחדש'); }
    if (r.error) throw new ApiError('server', r.error === 'forbidden' ? 'אין הרשאה לזה' : r.error);
    return r;
  }

  // ---------- reading ----------
  _state(col, id) {
    const v = this.view.get(col), s = v && v.get(id);
    if (s) return s;
    const c = this.rows.get(col);
    return (c && c.get(id)) || null;
  }
  _out(id, s) { return { ...s.d, id, _at: s.a, _by: s.b }; }
  list(col, { includeDeleted = false } = {}) {
    const out = [], v = this.view.get(col), c = this.rows.get(col);
    if (c) for (const [id, s0] of c) { const s = (v && v.get(id)) || s0; if (includeDeleted || !s.x) out.push(this._out(id, s)); }
    if (v) for (const [id, s] of v) if (!(c && c.has(id)) && (includeDeleted || !s.x)) out.push(this._out(id, s));
    return out;
  }
  get(col, id) { const s = this._state(col, id); return s && !s.x ? this._out(id, s) : null; }

  // ---------- writing ----------
  // put: creates (no id, or an id that doesn't exist) or replaces. Returns the saved document.
  put(col, doc) {
    const id = doc.id || uid();
    const cur = this._state(col, id);
    const d = diff(col, cur && !cur.x ? cur.d : null, strip(doc));
    if (d) this._write({ c: col, i: id, ...d });
    return this.get(col, id) || { ...strip(doc), id };
  }
  // update: only the given fields. A document that doesn't exist (any more) stays that way.
  update(col, id, patch) {
    const cur = this.get(col, id);
    if (!cur) return null;
    return this.put(col, { ...cur, ...patch, id });
  }
  remove(col, id) {
    const s = this._state(col, id);
    if (s && !s.x) this._write({ c: col, i: id, act: 'del' });
  }

  _write(part) {
    const op = { ...part, op: uid() + uid(), at: new Date().toISOString(), by: this.me ? this.me.name : '', seq: 0 };
    if (this.mode === 'local') { // demo: this browser is the server
      const s = apply(this._state(op.c, op.i), op);
      const row = { c: op.c, i: op.i, d: s.d, x: !!s.x, r: ++this._seq, a: op.at, b: op.by };
      this._setRow(row); this._queueEmit(op.c);
      this._save(this.db.commit({ rows: [row] }));
      this._tell({ t: 'rows', rows: [row], drop: [] });
      return;
    }
    const last = this.ops[this.ops.length - 1];
    const joined = last && last.mine && !last.sent && Date.now() - last.t0 < JOIN_MS ? join(last, op) : null;
    let saved;
    if (joined) { Object.assign(last, joined); saved = last; }
    else {
      // by the clock (plus a little noise), so changes from two tabs also line up in the order they were made
      this._seq = Math.max(this._seq + 1, Date.now() * 1000 + Math.floor(Math.random() * 1000));
      saved = { ...op, seq: this._seq, mine: true, t0: Date.now() }; this.ops.push(saved);
    }
    this._overlay(op.c, op.i);
    this._queueEmit(op.c);
    const { mine, sent, t0, ...rec } = saved;
    const writing = this._save(this.db.putOp(rec));
    this._writes = Promise.all([this._writes, writing]).then(() => {});
    this._tell({ t: 'op', op: rec });
    clearTimeout(this._sendT);
    this._sendT = setTimeout(() => this.sync(), SEND_AFTER);
    if (this.status === 'online') this._setStatus('sending');
  }
  // One failed save means the saved copy has a hole, so the next one writes everything again.
  async _commit(step) {
    if (this._hole) {
      const rows = []; for (const c of this.rows.values()) rows.push(...c.values());
      step = { ...step, rows: [...rows, ...step.rows], clear: true, cursor: step.cursor || this.cursor };
    }
    let ok = false;
    await this._save(this.db.commit(step).then(() => { ok = true; }));
    this._hole = !ok;
  }
  // the phone's storage is full or blocked: say so instead of losing things quietly
  _save(p) {
    return p.then(() => { this.storageError = false; }, e => {
      console.error('saving on this phone failed', e);
      if (!this.storageError) { this.storageError = true; this._emit('status', this.status); }
    });
  }

  // ---------- syncing ----------
  // Sends what is waiting, then brings what is new. Calls that come while it runs make it run once more.
  sync() {
    if (this.mode === 'local' || !session.token) return Promise.resolve();
    if (this._syncing) { this._again = true; return this._syncing; }
    const run = async () => {
      do {
        this._again = false;
        const round = () => this._round();
        if (!navigator.locks) { await round(); continue; }
        const giveUp = new AbortController(), timer = setTimeout(() => giveUp.abort(), 45000); // a frozen tab may be holding it
        try { await navigator.locks.request('hg-sync', { signal: giveUp.signal }, () => { clearTimeout(timer); return round(); }); }
        catch (e) { throw e && e.name === 'AbortError' ? new ApiError('offline', 'busy') : e; }
        finally { clearTimeout(timer); }
      } while (this._again && session.token);
    };
    this._syncing = run().then(() => {
      this._setStatus(!session.token ? 'signed-out' : this.ops.length ? 'sending' : 'online');
    }, e => {
      if (!(e instanceof ApiError)) console.error(e);
      if (session.token) this._setStatus(e.kind === 'offline' ? 'offline' : 'error');
    }).finally(() => { this._syncing = null; });
    return this._syncing;
  }
  async _round() {
    await this._writes;
    // --- send
    for (;;) {
      const all = new Map();
      try { for (const o of await this.db.ops()) all.set(o.seq, o); } catch (e) { console.warn(e); }
      for (const o of this.ops) if (o.mine) all.set(o.seq, o); // this tab's own version wins (and is there even if saving failed)
      const missed = this.ops.filter(o => !all.has(o.seq)); // another tab already sent these
      if (missed.length) this._settle([], missed);
      const waiting = [...all.values()].sort((a, b) => a.seq - b.seq).slice(0, 100);
      if (!waiting.length) break;
      const ids = new Set(waiting.map(o => o.op));
      for (const o of this.ops) if (ids.has(o.op)) o.sent = true; // from here on it isn't joined with newer ones
      const r = await rpc('push', { p_ops: waiting.map(({ op, c, i, act, set, unset, add, rem }) => ({ op, c, i, act, set, unset, add, rem })) }, 30000);
      if (r.error === 'signed_out') { await this._forget(); return; }
      if (r.error) throw new ApiError('server', r.error);
      const byId = new Map(waiting.map(o => [o.op, o]));
      const drop = r.results.map(x => byId.get(x.op)).filter(Boolean).map(o => ({ seq: o.seq, op: o.op }));
      await this._commit({ rows: r.rows, drop });
      this._settle(r.rows, drop);
      this._tell({ t: 'rows', rows: r.rows, drop });
      const refused = r.results.filter(x => x.error).map(x => ({ ...byId.get(x.op), error: x.error }));
      if (refused.length) this._emit('refused', refused);
      this._setMe(r.me);
      if (this._line) this._line.ping();
      if (!drop.length) throw new ApiError('server', 'push made no progress');
    }
    // --- receive
    const stale = this.cursor && Date.now() - this.cursor.at > STALE_MS;
    let fresh = !this.cursor || stale, since = fresh ? 0 : this.cursor.rev, first = true;
    for (;;) {
      const r = await rpc('pull', { p_since: since, p_fresh: fresh });
      if (r.error === 'signed_out') { await this._forget(); return; }
      if (r.error) throw new ApiError('server', r.error);
      const clear = fresh && first;
      if (clear) this.rows.clear();
      since = r.rev;
      // while a first copy is still arriving in parts, the cursor isn't saved: if it stops midway it starts over
      const cursor = fresh && r.more ? null : { rev: r.rev, at: Date.now() };
      this._settle(r.rows, []);
      if (clear) this._rebuild();
      if (cursor) this.cursor = cursor;
      await this._commit({ rows: r.rows, cursor, clear });
      if (r.rows.length || clear) this._tell(clear ? { t: 'refresh' } : { t: 'rows', rows: r.rows, drop: [] });
      this._setMe(r.me);
      this._topic(r.topic);
      first = false;
      if (!r.more) break;
    }
    if (!this.synced) { this.synced = true; this._queueEmit('*'); }
  }
  _topic(topic) {
    if (!topic || this._line || this._lineBusy) return;
    this._lineBusy = true;
    listen(topic, () => this.sync()).then(l => { this._line = l; }, e => console.warn('no live channel, polling only', e)).finally(() => { this._lineBusy = false; });
  }
  // confirmed rows in, finished changes out of memory, views rebuilt - in one go, so nothing flickers
  _settle(rows, drop) {
    const cols = new Set();
    const gone = new Set(drop.map(d => d.op));
    if (gone.size) { for (const o of this.ops) if (gone.has(o.op)) cols.add(o.c); this.ops = this.ops.filter(o => !gone.has(o.op)); }
    for (const r of rows) {
      const cur = this.rows.get(r.c) && this.rows.get(r.c).get(r.i);
      if (cur && cur.r >= r.r) continue;
      this._setRow(r); cols.add(r.c);
    }
    if (!cols.size) return;
    for (const c of cols) this.view.delete(c);
    for (const o of this.ops) if (cols.has(o.c)) this._overlay(o.c, o.i);
    cols.forEach(c => this._queueEmit(c));
  }
  _setRow(r) { let c = this.rows.get(r.c); if (!c) this.rows.set(r.c, c = new Map()); c.set(r.i, r); }
  _overlay(col, id) {
    let s = (this.rows.get(col) && this.rows.get(col).get(id)) || null;
    for (const o of this.ops) if (o.c === col && o.i === id) s = apply(s, o);
    let v = this.view.get(col); if (!v) this.view.set(col, v = new Map());
    if (s) v.set(id, s); else v.delete(id);
  }
  _rebuild() { this.view.clear(); for (const o of this.ops) this._overlay(o.c, o.i); this._queueEmit('*'); }

  // ---------- other tabs of this phone ----------
  _tabs() {
    if (!('BroadcastChannel' in window)) return;
    this._bc = new BroadcastChannel('hg-tabs-v2');
    this._bc.onmessage = async ({ data: m }) => {
      if (m.t === 'reload') { location.reload(); return; }
      if (m.t === 'op') {
        const i = this.ops.findIndex(o => o.seq === m.op.seq);
        if (i >= 0) this.ops[i] = m.op; else { this.ops.push(m.op); this.ops.sort((a, b) => a.seq - b.seq); }
        this._overlay(m.op.c, m.op.i); this._queueEmit(m.op.c);
      } else if (m.t === 'rows') this._settle(m.rows, m.drop);
      else if (m.t === 'refresh') {
        try { const s = await this.db.load(); this.rows.clear(); s.rows.forEach(r => this._setRow(r)); this.cursor = s.cursor || this.cursor; this.synced = true; this._rebuild(); } catch { /* next sync */ }
      }
    };
  }
  _tell(m) { try { this._bc && this._bc.postMessage(m); } catch { /* closing */ } }

  // ---------- telling the screens ----------
  // cols: a collection or several; '*' = anything. Special ones: 'status' (cb(status)), 'refused' (cb(changes)).
  on(cols, cb) {
    const list = Array.isArray(cols) ? cols : [cols];
    for (const c of list) { if (!this.listeners.has(c)) this.listeners.set(c, new Set()); this.listeners.get(c).add(cb); }
    return () => list.forEach(c => this.listeners.get(c) && this.listeners.get(c).delete(cb));
  }
  // screens repaint as if this collection changed (docs uses it for scans that wait on the phone)
  touch(col) { this._queueEmit(col); }
  _queueEmit(col) {
    this._emitCols.add(col);
    if (this._emitT) return;
    this._emitT = setTimeout(() => {
      this._emitT = null;
      const cols = [...this._emitCols], all = cols.includes('*'), called = new Set();
      this._emitCols.clear();
      for (const [c, set] of this.listeners) {
        if (c === 'status' || c === 'refused' || !(all || c === '*' || cols.includes(c))) continue;
        for (const cb of [...set]) { if (called.has(cb)) continue; called.add(cb); try { cb(cols); } catch (e) { console.error(e); } }
      }
    }, 20);
  }
  _emit(ch, v) { for (const cb of [...(this.listeners.get(ch) || [])]) try { cb(v); } catch (e) { console.error(e); } }
  _setStatus(s) { if (this.status !== s) { this.status = s; this._emit('status', s); } }

  // ---------- files (scanned documents) ----------
  async uploadFile(blob, ext = 'jpg') {
    const path = `${new Date().toISOString().slice(0, 7)}/${uid()}${uid()}.${ext}`;
    if (this.mode === 'local') await demoFiles('put', path, blob); else await files.upload(path, blob);
    return path;
  }
  async fileUrl(path, opts) { // a link the browser can show or download, good for an hour
    if (this.mode === 'local') { const b = await demoFiles('get', path); return b ? URL.createObjectURL(b) : ''; }
    return files.url(path, opts);
  }
  async fileBlob(path) { return this.mode === 'local' ? demoFiles('get', path) : files.blob(path); }
  async deleteFile(path) { return this.mode === 'local' ? demoFiles('delete', path) : files.remove([path]); }

  // everything, for a backup file
  dump() {
    const out = {};
    for (const c of new Set([...this.rows.keys(), ...this.view.keys()])) out[c] = this.list(c);
    return out;
  }
}

function demoFiles(op, key, val) {
  return new Promise((res, rej) => {
    const open = indexedDB.open('hg-files', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('f');
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const st = open.result.transaction('f', op === 'get' ? 'readonly' : 'readwrite').objectStore('f');
      const r = op === 'put' ? st.put(val, key) : op === 'get' ? st.get(key) : st.delete(key);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    };
  });
}

export const store = new Store();
export default store;
