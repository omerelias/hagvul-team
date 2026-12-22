// The phone's own database (IndexedDB). Three stores:
//   rows  the last version the server confirmed, one record per document   key: [c, i]
//   ops   changes made here that the server hasn't confirmed yet           key: seq (order of making)
//   meta  where we are: {k:'cursor', rev, at}
// Anything that must stay in step is written in ONE transaction, so closing the app at any moment
// never leaves a cursor that is ahead of the data.
const NAME = 'hagvul-v2';

const done = tx => new Promise((res, rej) => {
  tx.oncomplete = () => res();
  tx.onerror = tx.onabort = () => rej(tx.error || new Error('storage failed'));
});
const ask = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export async function openDb() {
  const db = await new Promise((res, rej) => {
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
  db.onversionchange = () => db.close();
  const tx = (stores, mode, opts) => db.transaction(stores, mode, opts);
  return {
    async load() {
      const t = tx(['rows', 'ops', 'meta'], 'readonly');
      const [rows, ops, cursor] = await Promise.all([ask(t.objectStore('rows').getAll()), ask(t.objectStore('ops').getAll()), ask(t.objectStore('meta').get('cursor'))]);
      return { rows, ops, cursor };
    },
    ops() { return ask(tx('ops', 'readonly').objectStore('ops').getAll()); },
    async putOp(op) { const t = tx('ops', 'readwrite'); t.objectStore('ops').put(op); return done(t); },
    // one step of syncing: confirmed rows in, finished changes out, cursor forward. All or nothing.
    // A change is removed only if it is still the one that was sent (it may have been extended meanwhile).
    async commit({ rows = [], drop = [], cursor = null, clear = false }) {
      const t = tx(['rows', 'ops', 'meta'], 'readwrite');
      try {
        const R = t.objectStore('rows'), O = t.objectStore('ops');
        if (clear) R.clear();
        for (const r of rows) R.put(r);
        if (cursor) t.objectStore('meta').put({ k: 'cursor', ...cursor });
        for (const { seq, op } of drop) { const g = O.get(seq); g.onsuccess = () => { if (g.result && g.result.op === op) O.delete(seq); }; }
      } catch (e) { t.abort(); throw e; } // half a step must never stay
      return done(t);
    },
    async removeRows(keys) { const t = tx('rows', 'readwrite'); for (const k of keys) t.objectStore('rows').delete(k); return done(t); },
    async wipe({ ops = false } = {}) {
      const t = tx(['rows', 'ops', 'meta'], 'readwrite');
      t.objectStore('rows').clear(); t.objectStore('meta').clear(); if (ops) t.objectStore('ops').clear();
      return done(t);
    },
  };
}

// Private mode or a full/blocked phone storage: keep working from memory.
export function memoryDb() {
  let ops = [];
  return {
    memory: true,
    async load() { return { rows: [], ops: [], cursor: null }; },
    async ops() { return ops.map(o => ({ ...o })); },
    async putOp(op) { ops = [...ops.filter(o => o.seq !== op.seq), op]; },
    async commit({ drop = [] }) { ops = ops.filter(o => !drop.some(d => d.seq === o.seq && d.op === o.op)); },
    async removeRows() {},
    async wipe({ ops: all } = {}) { if (all) ops = []; },
  };
}
