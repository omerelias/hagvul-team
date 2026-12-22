// Changes as small steps. Screens still say store.put('cart', wholeDocument); here it is compared with what
// they started from, and only the fields that really changed are sent. So when Dana changes a quantity and
// Yossi writes a note on the same line, both survive.

// List fields where people add and remove themselves: sent as "add me" / "take me out", never as a whole list.
const SETS = { posts: ['acks'], employees: ['jobs'] };

// (the server returns an object's keys in its own order, so order must not count)
function same(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a).filter(k => a[k] !== undefined), kb = Object.keys(b).filter(k => b[k] !== undefined);
  return ka.length === kb.length && ka.every(k => same(a[k], b[k]));
}
// Half an emoji (a text cut in the middle of one) and the zero character can't be stored in the database.
const BROKEN = /\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/;
function text(s) {
  if (!BROKEN.test(s)) return s;
  let out = '';
  for (const ch of s) { const c = ch.codePointAt(0); if (c && !(c >= 0xD800 && c <= 0xDFFF)) out += ch; }
  return out;
}
function clean(v) {
  if (typeof v === 'string') return text(v);
  if (Array.isArray(v)) return v.map(clean);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [text(k), clean(x)]));
  return typeof v === 'number' && !Number.isFinite(v) ? null : v;
}
export function strip(doc) {
  const d = {};
  for (const k in doc) if (k !== 'id' && k !== '_at' && k !== '_by' && doc[k] !== undefined) d[k] = clean(doc[k]);
  return d;
}

// before: the current data (null = no such document). -> {act, set, unset, add, rem} or null when nothing changed
export function diff(col, before, after) {
  if (!before) return { act: 'new', set: after };
  const set = {}, unset = [], add = {}, rem = {};
  for (const k in after) {
    if (same(before[k], after[k])) continue;
    if ((SETS[col] || []).includes(k) && Array.isArray(after[k]) && Array.isArray(before[k] || [])) {
      const a = before[k] || [], b = after[k];
      const plus = b.filter(v => !a.includes(v)), minus = a.filter(v => !b.includes(v));
      if (plus.length) add[k] = plus;
      if (minus.length) rem[k] = minus;
    } else set[k] = after[k];
  }
  for (const k in before) if (!(k in after)) unset.push(k);
  if (!Object.keys(set).length && !unset.length && !Object.keys(add).length && !Object.keys(rem).length) return null;
  return { act: 'set', set, unset, add, rem };
}

// The same arithmetic as hagvul_push on the server: state = {d, x} -> the state after the change
export function apply(state, op) {
  const live = state && !state.x;
  if (op.act === 'del') return live ? { ...state, x: true, a: op.at, b: op.by } : state;
  if (op.act === 'set' && !live) return state; // someone deleted it meanwhile
  const d = { ...(live ? state.d : {}), ...(op.set || {}) };
  for (const k of op.unset || []) delete d[k];
  for (const k in op.add || {}) d[k] = [...new Set([...(Array.isArray(d[k]) ? d[k] : []), ...op.add[k]])];
  for (const k in op.rem || {}) d[k] = (Array.isArray(d[k]) ? d[k] : []).filter(v => !op.rem[k].includes(v));
  return { ...(state || {}), d, x: false, a: op.at, b: op.by };
}

// Two quick changes to the same line, neither sent yet -> one ("+ + + +" on a quantity is one change).
// Returns the joined change, or null when they can't be joined.
export function join(a, b) {
  if (a.c !== b.c || a.i !== b.i || a.act === 'del' || b.act !== 'set') return null;
  if (a.act === 'new' && b.set && 'status' in b.set) return null; // asked for and taken back: two events, each with its own rules
  if (a.grp || b.grp || a.if || b.if || a.seen) return null; // sent exactly as they were made
  if ([a.add, a.rem, b.add, b.rem].some(x => x && Object.keys(x).length)) return null;
  const set = { ...(a.set || {}), ...(b.set || {}) };
  for (const k of b.unset || []) delete set[k];
  const unset = [...new Set([...(a.unset || []), ...(b.unset || [])])].filter(k => !(k in (b.set || {})));
  return { ...a, set, unset: a.act === 'new' ? [] : unset, at: b.at, by: b.by, op: b.op };
}
