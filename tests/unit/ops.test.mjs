import test from 'node:test';
import assert from 'node:assert/strict';
import { diff, apply, join } from '../../src/js/core/ops.js';

test('only what changed is sent', () => {
  assert.equal(diff('cart', { a: 1, b: { c: 1 } }, { b: { c: 1 }, a: 1 }), null);
  assert.deepEqual(diff('cart', { a: 1, b: 2, c: 3 }, { a: 1, b: 5 }), { act: 'set', set: { b: 5 }, unset: ['c'], add: {}, rem: {} });
  assert.deepEqual(diff('posts', { acks: ['x', 'y'] }, { acks: ['y', 'z'] }), { act: 'set', set: {}, unset: [], add: { acks: ['z'] }, rem: { acks: ['x'] } });
});
test('the same document with its keys in another order is no change', () => assert.equal(diff('avail', { marks: { a: 1, b: 2 } }, { marks: { b: 2, a: 1 } }), null));
test('applying', () => {
  const s = apply(null, { act: 'new', set: { a: 1 } });
  assert.deepEqual(apply(s, { act: 'set', set: { b: 2 }, unset: ['a'], add: { l: [1] } }).d, { b: 2, l: [1] });
  const gone = apply(s, { act: 'del' }); assert.ok(gone.x); assert.equal(apply(gone, { act: 'set', set: { a: 9 } }), gone);
  assert.deepEqual(apply(gone, { act: 'new', set: { z: 1 } }).d, { z: 1 });
});
test('joining quick changes gives the same result as sending both', () => {
  const st = { d: { a: 1, b: 1, c: 1 } }, p = (o) => ({ c: 'cart', i: 'x', act: 'set', set: {}, unset: [], add: {}, rem: {}, ...o });
  for (const [x, y] of [[p({ set: { a: 2 } }), p({ set: { a: 3, b: 2 } })], [p({ unset: ['a'] }), p({ set: { a: 5 } })], [p({ set: { a: 5 } }), p({ unset: ['a', 'c'] })]])
    assert.deepEqual(apply(st, join(x, y)).d, apply(apply(st, x), y).d);
  assert.equal(join(p({}), p({ act: 'del' })), null); assert.equal(join(p({}), { ...p({}), i: 'y' }), null); assert.equal(join(p({ add: { l: [1] } }), p({})), null);
});
