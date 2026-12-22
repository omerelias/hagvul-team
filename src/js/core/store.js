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
//
// Two things may change under a sync that is waiting for the network: the person (signed out, someone else
// signed in) and the saved copy (another tab moved on). `_gen` catches the first, the checks inside
// db.commit() catch both: a late answer is thrown away, never mixed in.
import CONFIG from '../config.js';
import { openDb, memoryDb } from './db.js';
import { rpc, files, listen, session, ApiError } from './api.js';
import { diff, apply, join, strip } from './ops.js';

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const LS_ME = 'hg2:me';
const JOIN_MS = 2500, SEND_AFTER = 350;
const LOCK_MS = 12000, BEAT_MS = 4000; // a tab that syncs says so every few seconds; silent for this long = frozen, take over
const PING_MS = 2000;                // the live channel causes at most one sync in this time
const BATCH_OPS = 100, BATCH_CHARS = 250000;
const STALE_MS = 45 * 86400e3;       // away longer than this: start from a clean copy
const KEEP_LOGS_MS = 400 * 86400e3;  // logs older than 13 months leave the phone (the server keeps them)

class Moved extends Error {}         // what this sync started from is no longer true: stop, touch nothing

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
    this._gen = 0;           // goes up whenever the person on this phone changes
    this._answered = new Map(); // seq -> what the server already answered but this phone's storage couldn't let go of
    this._copy = null;       // a first copy that is still arriving, page by page
  }

  // ---------- opening ----------
  // Resolves as soon as the phone's own copy is in memory. Never waits for the network.
  async open() {
    try { this.db = await openDb(); } catch (e) { console.warn('no database on this phone, working from memory', e); this.db = memoryDb(); }
    let saved = { rows: [], ops: [], cursor: null };
    try { saved = await this.db.load(); this.epoch = saved.epoch; } catch (e) { console.warn('could not read the saved copy', e); this.db = memoryDb(); }
    try { this.me = JSON.parse(localStorage.getItem(LS_ME) || 'null'); } catch { this.me = null; }
    const old = Date.now() - KEEP_LOGS_MS, dead = [];
    for (const r of saved.rows) {
      if ((r.c === 'checkLogs' || r.c === 'temps') && Date.parse(r.a) < old) { dead.push([r.c, r.i]); continue; }
      this._setRow(r);
    }
    if (dead.length) this.db.removeRows(dead).catch(() => {});
    this.ops = saved.ops.sort((a, b) => a.seq - b.seq);
    this._seq = this.ops.length ? this.ops[this.ops.length - 1].seq : 0;
    if (this.mode === 'local') for (const r of saved.rows) this._seq = Math.max(this._seq, r.r); // (demo: goes on counting where it stopped)
    this._token = session.token; // together with `me`: whose data this tab holds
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
    window.addEventListener('offline', () => { if (session.token) this._setStatus('offline'); });
    document.addEventListener('visibilitychange', go);
    this.sync();
  }
  get pending() { return this.ops.length; }
  get signedIn() { return this.mode === 'local' || !!session.token; }

  // ---------- signing in ----------
  // -> {ok:true, me} | {error:'bad_code'|'slow_down'}; throws ApiError when there is no connection
  async login(code, device) {
    const r = await rpc('login', { p_code: code, p_device: device }, 15000, '');
    if (r.error) return r;
    const other = !this.me || this.me.id !== r.me.id;
    this._gen++; // from here on, answers that are still on their way to the previous person are ignored
    await this._clear({ ops: other });
    this._token = session.token = r.token;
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
    this._gen++;
    this._token = session.token = '';
    if (ops) this._setMe(null);
    await this._clear({ ops });
    this._tell({ t: 'reload' });
    this._setStatus('signed-out');
  }
  async _clear({ ops }) {
    this.rows.clear(); this.cursor = null; this._copy = null; this.synced = false; this._hole = false;
    if (ops) { this.ops = []; forgetDrafts(); }
    this._answered.clear();
    this._rebuild();
    try { this.epoch = await this.db.wipe({ ops }); } catch (e) { console.warn('could not clear the saved copy', e); this.db = memoryDb(); }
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
  // who changed what -> {changes: [{seq, at, emp_id, emp_name, col, id, act:'new'|'set'|'del', before, after}] newest first, since}
  // fixes: only corrections, without first-time entries. since: the day the log starts.
  async changes(cols, { from = null, id = null, limit = 200, fixes = false } = {}) {
    if (this.mode === 'local') return { changes: [], since: null };
    return this._ask('changes', { p_cols: cols, p_from: from, p_id: id, p_limit: limit, p_fixes: fixes });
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
  put(col, doc, extra) {
    const id = doc.id || uid();
    const cur = this._state(col, id);
    const d = diff(col, cur && !cur.x ? cur.d : null, strip(doc));
    if (d) this._write({ c: col, i: id, ...d, ...extra });
    return this.get(col, id) || { ...strip(doc), id };
  }
  // update: only the given fields. A document that doesn't exist (any more) stays that way.
  // extra: {if: {field: value}} = only while these are still so on the server;
  //        {seen: time} = a new check mark by someone who knows of the problem reported then (see hagvul_push)
  //        {grp: 'some id'} = part of one bigger change: if one part is refused, so are the ones after it
  update(col, id, patch, extra) {
    const cur = this.get(col, id);
    if (!cur) return null;
    return this.put(col, { ...cur, ...patch, id }, extra);
  }
  remove(col, id, extra) {
    const s = this._state(col, id);
    if (s && !s.x) this._write({ c: col, i: id, act: 'del', ...extra });
  }

  _write(part) {
    // made on top of a "new" that has no answer yet: the server may have to put both somewhere else
    const under = part.act === 'new' ? null : this.ops.filter(o => o.c === part.c && o.i === part.i).pop();
    const after = under ? (under.act === 'new' ? under.op : under.after) : undefined;
    const op = { ...part, ...(after ? { after } : {}), op: uid() + uid(), at: new Date().toISOString(), by: this.me ? this.me.name : '', who: this.me ? this.me.id : '', seq: 0 };
    if (this.mode === 'local') { // demo: this browser is the server
      const s = apply(this._state(op.c, op.i), op);
      const row = { c: op.c, i: op.i, d: s.d, x: !!s.x, r: ++this._seq, a: op.at, b: op.by };
      this._setRow(row); this._queueEmit(op.c);
      this.db.commit({ rows: [row], epoch: this.epoch }).then(() => this._saved(null), e => this._saved(e));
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
    this._writes = Promise.all([this._writes, this._keepOp(saved)]).then(() => {});
    this._tell({ t: 'op', op: bare(saved) });
    clearTimeout(this._sendT);
    this._sendT = setTimeout(() => this.sync(), SEND_AFTER);
    if (this.status === 'online') this._setStatus('sending');
  }
  // ---------- keeping it on the phone ----------
  // The phone's storage may be full or blocked. Then the app says so and goes on from memory, and what
  // couldn't be saved is saved again together with the next thing that works.
  async _keepOp(op) {
    try { await this.db.putOp(bare(op)); op.loose = false; } catch (e) { op.loose = true; this._saved(e); return; }
    await this._keepLoose();
  }
  async _keepLoose() {
    try { for (const o of this.ops) if (o.loose) { await this.db.putOp(bare(o)); o.loose = false; } } catch (e) { this._saved(e); return; }
    this._saved(null);
  }
  _saved(e) {
    if (e) console.error('saving on this phone failed', e);
    const bad = !!e || !!this._hole || this.ops.some(o => o.loose);
    if (bad !== !!this.storageError) { this.storageError = bad; this._emit('status', this.status); }
  }
  // One failed commit means the saved copy has a hole, so the next one writes everything again.
  async _commit(step) {
    if (this._answered.size) step = { ...step, drop: [...(step.drop || []), ...this._answered.values()] };
    if (this._hole) {
      const rows = new Map(); for (const c of this.rows.values()) for (const r of c.values()) rows.set(r.c + '/' + r.i, r);
      for (const r of step.rows) { const k = r.c + '/' + r.i, cur = rows.get(k); if (!cur || cur.r < r.r) rows.set(k, r); }
      step = { ...step, rows: [...rows.values()], clear: true, cursor: step.cursor || this.cursor, was: undefined };
    }
    let ok;
    try { ok = await this.db.commit({ ...step, epoch: this.epoch }); } catch (e) {
      this._hole = true; this._saved(e);
      // what was answered must never be sent again. Deleting usually works even when there is no room to write.
      try { if (step.drop && step.drop.length && await this.db.commit({ drop: step.drop, epoch: this.epoch })) { this._answered.clear(); return; } } catch { /* not even that */ }
      for (const d of step.drop || []) this._answered.set(d.seq, d);
      return;
    }
    if (!ok) throw new Moved(); // another tab, or another person, changed the saved copy meanwhile
    this._hole = false; this._answered.clear();
    for (const o of this.ops) if (o.loose && (step.drop || []).some(d => d.op === o.op)) o.loose = false; // answered: no need to keep it any more
    await this._keepLoose();
  }

  // ---------- syncing ----------
  // Sends what is waiting, then brings what is new. Calls that come while it runs make it run once more.
  sync() {
    if (this.mode === 'local') return Promise.resolve();
    // someone else signed in (or out) in another tab, and this one hasn't heard: never send with their token
    if (session.token !== this._token) { location.reload(); return new Promise(() => {}); }
    if (!session.token) return Promise.resolve();
    if (this._syncing) { this._again = true; return this._syncing; }
    const run = async () => {
      let retried = false;
      do {
        this._again = false;
        try { await this._locked(() => this._round()); } catch (e) {
          if (e instanceof Moved) { await this._reload(); if (retried) break; retried = this._again = true; continue; }
          // the network came back while an old request was still hanging: use it now, not at the next poll
          if (e.kind === 'offline' && this._again && !retried) { retried = true; continue; }
          throw e;
        }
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
  // One tab at a time. A tab that the phone froze in the middle would hold the others forever, so when it has
  // been silent for a while the lock is taken from it; if it wakes up, db.commit() won't let it write.
  async _locked(fn) {
    if (!navigator.locks) return fn();
    const work = async () => {
      const beat = setInterval(() => this._tell({ t: 'busy' }), BEAT_MS);
      try { return await fn(); } finally { clearInterval(beat); }
    };
    const stop = new AbortController();
    let timer = null;
    this._heard = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), LOCK_MS); };
    const mine = () => { clearTimeout(timer); this._heard = null; };
    this._heard();
    try { return await navigator.locks.request('hg-sync', { signal: stop.signal }, () => { mine(); return work(); }); }
    catch (e) {
      if (!e || e.name !== 'AbortError') throw e;
      if (!stop.signal.aborted) throw new Moved(); // our own lock was taken by another tab
      return await navigator.locks.request('hg-sync', { steal: true }, work).catch(x => { throw x && x.name === 'AbortError' ? new Moved() : x; });
    } finally { mine(); }
  }
  // memory := what is saved on the phone (another tab is ahead of this one)
  async _reload() {
    if (!session.token || this.db.memory) return; // (no storage on this phone: what is in memory is all there is)
    let s; try { s = await this.db.load(); } catch { return; }
    if (this.epoch !== s.epoch) { location.reload(); return; } // someone else signed in on this phone
    this.rows.clear(); s.rows.forEach(r => this._setRow(r));
    this.cursor = s.cursor || null; if (s.cursor) this.synced = true;
    s.ops = s.ops.filter(o => !this._answered.has(o.seq));
    const have = new Set(s.ops.map(o => o.seq));
    this.ops = this.ops.filter(o => have.has(o.seq) || o.mine).concat(s.ops.filter(o => !this.ops.some(x => x.seq === o.seq))).sort((a, b) => a.seq - b.seq);
    this._rebuild();
  }

  async _round() {
    const gen = this._gen, token = this._token;
    if (!token || session.token !== token) return;
    const still = v => { if (this._gen !== gen) throw new Moved(); return v; };
    const ask = async (fn, args, ms) => {
      const r = still(await rpc(fn, args, ms, token));
      if (r.error === 'signed_out') { await this._forget(); throw new Moved(); }
      if (r.error === 'busy') throw new ApiError('offline', 'busy');
      if (r.error) throw new ApiError('server', r.error);
      return r;
    };
    await this._writes; still();
    let failed = null;
    try { await this._send(ask, still); } catch (e) { if (e.kind !== 'server') throw e; failed = e; } // a refusal to take is no reason not to receive
    await this._receive(ask, still);
    if (failed) throw failed;
  }

  async _send(ask, still) {
    let one = false; // the server couldn't read a batch: go one by one and find the change it chokes on
    for (;;) {
      const all = new Map();
      let known = true;
      try { for (const o of await this.db.ops()) if (!this._answered.has(o.seq)) all.set(o.seq, o); } catch (e) { console.warn(e); known = false; }
      still();
      for (const o of this.ops) if (o.mine || !known) all.set(o.seq, o); // this tab's own version wins (and is there even if saving failed)
      if (known) { const missed = this.ops.filter(o => !all.has(o.seq)); if (missed.length) this._settle([], missed); } // another tab already sent these
      const waiting = [], strange = []; let size = 0;
      for (const o of [...all.values()].sort((a, b) => a.seq - b.seq)) {
        if (o.who && this.me && o.who !== this.me.id) { strange.push({ seq: o.seq, op: o.op, force: true }); continue; } // written by whoever used the phone before
        if (!o.mine && Date.now() - Date.parse(o.at) < JOIN_MS + 500 && Date.parse(o.at) <= Date.now() && !this._alone()) { // its own tab may still be adding to it
          clearTimeout(this._sendT); this._sendT = setTimeout(() => this.sync(), JOIN_MS + 600); break;
        }
        const len = JSON.stringify(o).length, prev = waiting[waiting.length - 1];
        // (what belongs together goes together)
        if (prev && !(o.grp && o.grp === prev.grp) && (one || waiting.length >= BATCH_OPS || size + len > BATCH_CHARS)) break;
        waiting.push(o); size += len;
      }
      if (strange.length) { await this._commit({ rows: [], drop: strange }); still(); this._settle([], strange); }
      if (!waiting.length) return;
      const ids = new Set(waiting.map(o => o.op));
      for (const o of this.ops) if (ids.has(o.op)) o.sent = true; // from here on it isn't joined with newer ones
      let r;
      try {
        r = await ask('push', { p_ops: waiting.map(({ op, c, i, act, set, unset, add, rem, if: only, grp, after, seen }) => ({ op, c, i, act, set, unset, add, rem, if: only, grp, after, seen })) }, 30000);
      } catch (e) {
        const unreadable = e.kind === 'server' && (e.status === 400 || e.status === 413 || e.status === 422 || e.message === 'bad_request');
        if (!unreadable) throw e;
        if (waiting.length > 1 && !one) { one = true; continue; }
        r = { results: waiting.map(o => ({ op: o.op, error: 'bad_request' })), rows: [] }; // this very change can never go: let it go, so the rest can
      }
      const byId = new Map(waiting.map(o => [o.op, o]));
      const drop = r.results.map(x => byId.get(x.op)).filter(Boolean).map(o => ({ seq: o.seq, op: o.op, force: !!o.mine }));
      if (!drop.length) throw new ApiError('server', 'push made no progress');
      await this._commit({ rows: r.rows, drop }); still();
      this._settle(r.rows, drop);
      this._tell({ t: 'rows', rows: r.rows, drop });
      const refused = [], bad = new Set();
      for (const x of r.results) if (x.error) {
        const o = byId.get(x.op); if (!o) continue;
        const k = o.c + '/' + o.i;
        if (x.error !== 'linked' && !(x.error === 'gone' && bad.has(k))) refused.push({ ...o, error: x.error }); // (a change to something that was itself refused, or the rest of a group: said once)
        bad.add(k);
      }
      if (refused.length) this._emit('refused', refused);
      if (r.me) this._setMe(r.me);
      if (this._line) this._line.ping();
    }
  }

  async _receive(ask, still) {
    const stale = this.cursor && Date.now() - this.cursor.at > STALE_MS;
    if (!this.cursor || stale) await this._fullCopy(ask, still);
    for (;;) {
      const was = this.cursor.rev;
      const r = await ask('pull', { p_since: was, p_fresh: false });
      const cursor = { rev: r.rev, at: Date.now() };
      await this._commit({ rows: r.rows, cursor, was }); still();
      this.cursor = cursor;
      this._settle(r.rows, []);
      if (r.rows.length) this._tell({ t: 'rows', rows: r.rows, drop: [], cursor, was });
      this._setMe(r.me);
      this._topic(r.topic);
      if (!r.more) break;
    }
    if (!this.synced) { this.synced = true; this._queueEmit('*'); }
  }
  // Everything from the beginning: a new phone, or one that was away for long. The pages gather on the side
  // and go in together with the last one, so the screen never shows half a copy, and nothing is saved before
  // it is whole. A page that fails is asked for again next time, without starting over.
  async _fullCopy(ask, still) {
    const old = this.cursor ? this.cursor.rev : null;
    if (!this._copy || this._copy.gen !== this._gen) this._copy = { gen: this._gen, rows: new Map(), since: 0, head: null };
    const copy = this._copy;
    for (;;) {
      const r = await ask('pull', { p_since: copy.since, p_fresh: true });
      if (copy.head === null) copy.head = r.head;
      for (const x of r.rows) copy.rows.set(x.c + '/' + x.i, x);
      copy.since = r.rev;
      this._setMe(r.me);
      if (!r.more) break;
    }
    const rows = [...copy.rows.values()], cursor = { rev: copy.head, at: Date.now() };
    this._hole = false;
    await this._commit({ rows, cursor, clear: true, was: old }); still();
    this._copy = null;
    this.rows.clear(); rows.forEach(r => this._setRow(r));
    this.cursor = cursor;
    this._rebuild();
    this._tell({ t: 'refresh' });
  }
  _topic(topic) {
    if (!topic || this._lineBusy || (this._line && this._lineOf === topic)) return;
    if (this._line) { this._line.close(); this._line = null; } // the channel was renamed: someone left the team
    this._lineBusy = true;
    listen(topic, () => this._pinged()).then(l => { this._line = l; this._lineOf = topic; }, e => console.warn('no live channel, polling only', e)).finally(() => { this._lineBusy = false; });
  }
  _pinged() {
    if (this._pingT || document.hidden) return;
    const wait = Math.max(0, PING_MS - (Date.now() - (this._pingAt || 0)));
    this._pingT = setTimeout(() => { this._pingT = null; this._pingAt = Date.now(); this.sync(); }, wait);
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
    this._tab = uid();
    this._bc.onmessage = async ({ data: m }) => {
      if (m.t === 'reload') { location.reload(); return; }
      if (m.t === 'busy') { this._heard && this._heard(); return; }
      if (m.t === 'op') {
        const i = this.ops.findIndex(o => o.seq === m.op.seq);
        if (i >= 0) this.ops[i] = m.op; else { this.ops.push(m.op); this.ops.sort((a, b) => a.seq - b.seq); }
        this._overlay(m.op.c, m.op.i); this._queueEmit(m.op.c);
      } else if (m.t === 'rows') {
        this._settle(m.rows, m.drop);
        // this tab may move forward too, unless it missed something on the way
        if (m.cursor) { if (this.cursor && this.cursor.rev === m.was) this.cursor = m.cursor; else await this._reload(); }
      }
      else if (m.t === 'refresh') await this._reload();
      else if (m.t === 'hi') { if (this._seen(m.id)) this._tell({ t: 'hi', id: this._tab }); }
    };
    this._tell({ t: 'hi', id: this._tab });
  }
  // is this the only open tab? (only a hint: it saves a short wait)
  _seen(id) { const isNew = id !== this._tab && !(this._tabsSeen ||= new Set()).has(id); if (isNew) this._tabsSeen.add(id); return isNew; }
  _alone() { return !this._bc || !(this._tabsSeen && this._tabsSeen.size); }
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
    // the folder is the person's id: the server lets each one write only in theirs
    const path = `${this.me ? this.me.id : 'demo'}/${new Date().toISOString().slice(0, 7)}/${uid()}${uid()}.${ext}`;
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

// What someone began to fill in and didn't hand in ('hg2:draft:...') leaves the phone together with them.
function forgetDrafts() { try { for (const k of Object.keys(localStorage)) if (k.startsWith('hg2:draft:')) localStorage.removeItem(k); } catch { /* private mode */ } }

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

const bare = ({ mine, sent, t0, loose, ...op }) => op; // without this tab's own notes

export const store = new Store();
export default store;
