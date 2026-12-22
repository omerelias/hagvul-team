// Things that went wrong (or could) with the first version of the syncing, played out on real phones.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bakery, until, nap } from '../harness.mjs';
let b; before(async () => { b = await bakery(); }); after(() => b.close());

test('what one phone adds, the other sees; and it is saved', async () => {
  const [x, y] = [await b.phone('dana'), await b.phone('yossi')];
  await x.app(hg => hg.store.put('cart', { id: 'k1', name: 'קמח', qty: 2 }));
  await until(() => y.app(hg => hg.store.get('cart', 'k1')), 'the line on the second phone');
  await y.app(hg => hg.store.remove('cart', 'k1'));
  await until(async () => !(await x.app(hg => hg.store.get('cart', 'k1'))), 'the line to go away');
  await x.close(); await y.close();
});
test('same moment, same line, different fields: nothing is lost', async () => {
  const [x, y] = [await b.phone('dana'), await b.phone('yossi')];
  await x.app(hg => hg.store.put('cart', { id: 'k2', name: 'קמח', qty: 2, note: '' }));
  await until(() => y.app(hg => hg.store.get('cart', 'k2')), 'line');
  await Promise.all([x.app(hg => hg.store.update('cart', 'k2', { qty: 10 })), y.app(hg => hg.store.update('cart', 'k2', { note: 'מלא' }))]);
  await until(async () => { const r = await b.row('cart', 'k2'); return r.qty === 10 && r.note === 'מלא'; }, 'both changes');
  for (const p of [x, y]) await until(() => p.app(hg => { const r = hg.store.get('cart', 'k2'); return r.qty === 10 && r.note === 'מלא'; }), 'both changes on the phone');
  await x.close(); await y.close();
});
test('a phone that was offline adds its change without undoing the others', async () => {
  const [x, y] = [await b.phone('dana'), await b.phone('yossi')];
  await x.app(hg => hg.store.put('posts', { id: 'pp', kind: 'note', text: 'שלום', acks: [] })); await until(() => y.app(hg => hg.store.get('posts', 'pp')), 'post');
  const ack = hg => { const p = hg.store.get('posts', 'pp'); hg.store.update('posts', 'pp', { acks: [...p.acks, hg.ctx.me().id] }); };
  await x.online(false); await x.app(ack); await y.app(ack); await until(async () => (await b.row('posts', 'pp')).acks.length === 1, 'first ack');
  assert.equal(await x.app(hg => hg.store.pending), 1);
  await x.online(true); await until(async () => (await b.row('posts', 'pp')).acks.length === 2, 'both acks');
  await x.close(); await y.close();
});
test('two tabs offline: both changes get out, even after closing both', async () => {
  const x = await b.phone('dana'); const t2 = await x.tab(); await t2.waitForSelector('.hero-hi');
  await x.online(false);
  await x.app(hg => hg.store.put('cart', { id: 'flour', name: 'קמח', qty: 5 }));
  await t2.evaluate(() => { hg.store.put('cart', { id: 'salt', name: 'מלח', qty: 1 }); });
  await until(() => x.app(hg => hg.store.get('cart', 'salt')), 'the other tab to see it'); await nap(150);
  await x.page.close(); await t2.close(); await x.online(true);
  x.page = await x.tab(); await until(async () => (await b.row('cart', 'flour')) && (await b.row('cart', 'salt')), 'both lines on the server');
  await until(async () => (await x.app(hg => hg.store.pending)) === 0, 'nothing waiting'); await x.close();
});
test('opening is instant, also when the network is slow or missing', async () => {
  const x = await b.phone('dana'); await x.page.close(); b.server.net.delay = 5000;
  try {
    const t = Date.now(); x.page = await x.tab(); await x.page.waitForSelector('.hero-hi'); const ms = Date.now() - t;
    assert.ok(ms < 1500, `home after ${ms}ms`);
  } finally { b.server.net.delay = 0; }
  await x.close();
});
test('closing the app in the middle of receiving never skips anything', async () => {
  const x = await b.phone('dana');
  for (let round = 0; round < 6; round++) {
    await b.server.sql("insert into public.hagvul_docs (col, id, data) select 'cart', $1 || g, '{\"name\":\"x\",\"qty\":1}' from generate_series(1, 300) g", [`r${round}-`]);
    x.page.evaluate(() => { hg.store.sync(); }).catch(() => {}); await nap(round * 25); await x.page.close(); x.page = await x.tab(); await x.page.waitForSelector('.hero-hi');
  }
  await x.sync(); const want = (await b.rows('cart')).length; assert.equal(await x.app(hg => hg.store.list('cart').length), want);
  await x.page.reload(); await x.page.waitForSelector('.hero-hi'); assert.equal(await x.app(hg => hg.store.list('cart').length), want);
  await b.server.sql("delete from public.hagvul_docs where id like 'r%-%'"); await x.close();
});
test('the phone cannot save: it says so, still sends, and repairs its copy later', async () => {
  const x = await b.phone('dana');
  await x.page.evaluate(() => { const real = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (...a) { if (window.__full) throw new DOMException('full', 'QuotaExceededError'); return real.apply(this, a); }; window.__full = true; });
  await x.app(hg => hg.store.put('cart', { id: 'full1', name: 'סוכר', qty: 1 }));
  await until(() => b.row('cart', 'full1'), 'sent anyway');
  await b.server.sql("insert into public.hagvul_docs (col, id, data) values ('cart', 'full2', '{\"name\":\"שמן\",\"qty\":1}')"); await x.sync();
  assert.ok(await x.app(hg => hg.store.storageError)); assert.ok(await x.page.locator('.status-dot.bad').count());
  await x.page.evaluate(() => { window.__full = false; }); await x.app(hg => hg.store.put('cart', { id: 'full3', name: 'שמרים', qty: 1 })); await until(() => b.row('cart', 'full3'), 'third'); await x.sync();
  await x.online(false); await x.page.close(); await x.online(true); b.server.net.down = true; x.page = await x.tab(); await x.page.waitForSelector('.hero-hi');
  const ids = await x.app(hg => hg.store.list('cart').map(c => c.id)); b.server.net.down = false;
  for (const id of ['full1', 'full2', 'full3']) assert.ok(ids.includes(id), id + ' is in the saved copy'); await x.close();
  b.problems.length = 0; // the failures above are logged on purpose
});
test('a refused change is taken back, and the person is told', async () => {
  const y = await b.phone('yossi');
  await y.app(hg => hg.store.update('suppliers', 'sup-flour', { name: 'פריצה' }));
  await y.page.waitForSelector('.toast:has-text("אין לך הרשאה")');
  assert.notEqual(await y.app(hg => hg.store.get('suppliers', 'sup-flour').name), 'פריצה'); assert.equal(await y.app(hg => hg.store.pending), 0); await y.close();
});
test('quick taps on a quantity become one change', async () => {
  const x = await b.phone('dana');
  await x.app(hg => { hg.store.put('cart', { id: 'taps', name: 'ביצים', qty: 1 }); for (let i = 2; i <= 9; i++) hg.store.update('cart', 'taps', { qty: i }); });
  await until(async () => ((await b.row('cart', 'taps')) || {}).qty === 9, 'last value'); assert.equal((await b.server.sql("select count(*)::int n from public.hagvul_history where id = 'taps'"))[0].n, 1); await x.close();
});
test('no errors along the way', () => assert.deepEqual(b.problems, []));
