// The phone's own database (IndexedDB). Three stores:
//   rows  the last version the server confirmed, one record per document   key: [c, i]
//   ops   changes made here that the server hasn't confirmed yet           key: seq (order of making)
//   meta  where we are: {k:'cursor', rev, at}, and whose copy this is: {k:'epoch', v}
// Anything that must stay in step is written in ONE transaction, so closing the app at any moment
// never leaves a cursor that is ahead of the data.
const NAME = 'hagvul-v2';

const done = tx => new Promise((res, rej) => {
  tx.oncomplete = () => res();
  tx.onerror = tx.onabort = () => rej(tx.error || new Error('storage failed'));
});
const ask = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

const open = () => new Promise((res, rej) => {
  const o = indexedDB.open(NAME, 1);
  o.onupgradeneeded = () => {
    o.result.createObjectStore('rows', { keyPath: ['c', 'i'] });
    o.result.createObjectStore('ops', { keyPath: 'seq' });
    o.result.createObjectStore('meta', { keyPath: 'k' });
  };
  o.onsuccess = () => res(o.result);
  o.onerror = () => rej(o.error);
  o.onblocked = () => rej(new Error('blocked'));
});
const newEpoch = () => Date.now().toString(36) + Math.random().toString(36).slice(2);

export async function openDb() {
  let db = null;
  const get = async () => {
    if (!db) { const d = await open(); d.onversionchange = () => { d.close(); if (db === d) db = null; }; d.onclose = () => { if (db === d) db = null; }; db = d; }
    return db;
  };
  // Phones sometimes drop the connection of an app that was in the background; then it is opened again, once.
  const lost = e => e && (e.name === 'InvalidStateError' || e.name === 'UnknownError' || /connection/i.test(e.message || ''));
  const run = async (stores, mode, fn) => {
    for (let again = false; ; again = true) {
      try { return await fn((await get()).transaction(stores, mode)); }
      catch (e) { if (again || !lost(e)) throw e; try { db && db.close(); } catch { /* already gone */ } db = null; }
    }
  };
  await get();
  return {
    // epoch: changes whenever the phone is emptied for another person
    load() {
      return run(['rows', 'ops', 'meta'], 'readonly', async t => {
        const M = t.objectStore('meta');
        const [rows, ops, cursor, epoch] = await Promise.all([ask(t.objectStore('rows').getAll()), ask(t.objectStore('ops').getAll()), ask(M.get('cursor')), ask(M.get('epoch'))]);
        return { rows, ops, cursor, epoch: epoch ? epoch.v : '' };
      });
    },
    ops() { return run('ops', 'readonly', t => ask(t.objectStore('ops').getAll())); },
    putOp(op) { return run('ops', 'readwrite', t => { t.objectStore('ops').put(op); return done(t); }); },
    // One step of syncing: confirmed rows in, finished changes out, cursor forward. All or nothing.
    // -> false, and nothing is written, when the saved copy isn't the one this step was made for: emptied for
    // another person (epoch), or moved on by another tab (was = the cursor this step started from; null = none).
    // A change is removed only if it is still the one that was sent (another tab may have extended it), or when
    // it is this tab's own (force): then what is saved can only be an older version of what was sent.
    commit({ rows = [], drop = [], cursor = null, clear = false, epoch = '', was }) {
      return run(['rows', 'ops', 'meta'], 'readwrite', async t => {
        const end = done(t); end.catch(() => {});
        try {
          const R = t.objectStore('rows'), O = t.objectStore('ops'), M = t.objectStore('meta');
          const [e, c] = await Promise.all([ask(M.get('epoch')), ask(M.get('cursor'))]);
          if ((e ? e.v : '') !== epoch || (was !== undefined && (c ? c.rev : null) !== was)) { t.abort(); return false; }
          if (clear) { R.clear(); M.delete('cursor'); for (const r of rows) R.put(r); }
          else for (const r of rows) { const g = R.get([r.c, r.i]); g.onsuccess = () => { if (!g.result || g.result.r < r.r) R.put(r); }; }
          if (cursor) M.put({ k: 'cursor', ...cursor });
          for (const { seq, op, force } of drop) { const g = O.get(seq); g.onsuccess = () => { if (g.result && (force || g.result.op === op)) O.delete(seq); }; }
        } catch (e) { try { t.abort(); } catch { /* already over */ } throw e; } // half a step must never stay
        await end;
        return true;
      });
    },
    removeRows(keys) { return run('rows', 'readwrite', t => { for (const k of keys) t.objectStore('rows').delete(k); return done(t); }); },
    // -> the new epoch
    wipe({ ops = false } = {}) {
      return run(['rows', 'ops', 'meta'], 'readwrite', async t => {
        const v = newEpoch(), M = t.objectStore('meta');
        t.objectStore('rows').clear(); M.clear(); if (ops) t.objectStore('ops').clear();
        M.put({ k: 'epoch', v });
        await done(t);
        return v;
      });
    },
  };
}

// Private mode or a full/blocked phone storage: keep working from memory.
export function memoryDb() {
  let ops = [];
  return {
    memory: true,
    async load() { return { rows: [], ops: [], cursor: null, epoch: '' }; },
    async ops() { return ops.map(o => ({ ...o })); },
    async putOp(op) { ops = [...ops.filter(o => o.seq !== op.seq), op]; },
    async commit({ drop = [] }) { ops = ops.filter(o => !drop.some(d => d.seq === o.seq && (d.force || d.op === o.op))); return true; },
    async removeRows() {},
    async wipe({ ops: all } = {}) { if (all) ops = []; return ''; },
  };
}
