// The nasty cases a review of the sync engine found: people changing mid-air, frozen tabs, broken storage.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bakery, until, nap } from '../harness.mjs';
let b; before(async () => { b = await bakery(); }); after(() => b.close());
const count = x => x.app(hg => hg.store.list('products').length);

test('switching person while an answer is on its way: the new person gets everything', async () => {
  const x = await b.phone('yossi'); const code = await b.server.code('emp-maya'), all = await count(x);
  b.server.net.delay = 400; x.app(hg => { hg.store.sync(); }); await nap(50);
  await x.app((hg, c) => hg.store.login(c, 'test'), code); b.server.net.delay = 0;
  await until(async () => (await count(x)) === all, 'all products'); assert.equal(await x.app(hg => hg.store.me.id), 'emp-maya');
  await x.page.reload(); await x.page.waitForSelector('.hero-hi:has-text("מאיה")'); assert.equal(await count(x), all); await x.close();
});
test('signing out while an answer is on its way leaves nothing behind', async () => {
  const x = await b.phone('yossi'); b.server.net.delay = 300; x.app(hg => { hg.store.sync(); }); await nap(50); await x.app(hg => hg.store.logout()); b.server.net.delay = 0; await nap(700);
  const left = await x.app(hg => hg.store.db.load().then(s => [s.rows.length, !!s.cursor, hg.store.me])); assert.deepEqual(left, [0, false, null]); await x.close();
});
test('a first copy in several pages: interrupted, continued, with something deleted meanwhile', async () => {
  await b.server.sql("insert into public.hagvul_docs (col, id, data) select 'cart', 'pg-' || g, '{\"name\":\"x\",\"qty\":1}' from generate_series(1, 2300) g");
  const x = await b.phone('dana'); await x.sync(); await x.app(hg => { hg.store.cursor.at = 0; }); // "away for a year": starts a clean copy
  const all = await x.app(hg => hg.store.list('cart').length); assert.ok(all >= 2300);
  let n = 0; await x.context.route(/hagvul_pull/, async r => { n++; if (n === 2) { await b.server.sql("update public.hagvul_docs set deleted = true, rev = nextval('public.hagvul_rev') where id = 'pg-1'"); await b.server.sql("update public.hagvul_docs set data = data || '{\"qty\":2}', rev = nextval('public.hagvul_rev') where id = 'pg-2'"); return r.abort(); } return r.continue(); });
  await x.sync(); assert.equal(await x.app(hg => hg.store.list('cart').length), all, 'the old copy stays on screen until the new one is whole');
  await x.sync(); await until(async () => (await x.app(hg => hg.store.list('cart').length)) === all - 1, 'the deletion'); assert.equal(await x.app(hg => hg.store.get('cart', 'pg-2').qty), 2); assert.equal(await x.app(hg => hg.store.get('cart', 'pg-1')), null);
  await x.page.reload(); await x.page.waitForSelector('.hero-hi'); assert.equal(await x.app(hg => hg.store.list('cart').length), all - 1);
  await b.server.sql("delete from public.hagvul_docs where id like 'pg-%'"); await x.close();
});
test('half an emoji does not block the phone', async () => {
  const x = await b.phone('dana'); await x.app(hg => { hg.store.put('cart', { id: 'half', name: 'לחם \ud83e', qty: 1, note: 'a\u0000b' }); }); await until(() => b.row('cart', 'half'), 'sent'); assert.equal((await b.row('cart', 'half')).note, 'ab'); await x.close();
});
test('a change the server cannot read is dropped alone; the rest goes out, and news still come in', async () => {
  const x = await b.phone('dana'); await x.context.route(/hagvul_push/, r => (r.request().postData().includes('POISON') ? r.fulfill({ status: 400, contentType: 'application/json', body: '{"message":"bad json"}' }) : r.continue()));
  await x.app(hg => { hg.store.put('cart', { id: 'ok1', name: 'א', qty: 1 }); hg.store.put('cart', { id: 'bad', name: 'POISON', qty: 1 }); hg.store.put('cart', { id: 'ok2', name: 'ב', qty: 1 }); });
  await until(async () => (await b.row('cart', 'ok1')) && (await b.row('cart', 'ok2')), 'the good ones'); await until(async () => (await x.app(hg => hg.store.pending)) === 0, 'nothing waiting'); assert.equal(await x.app(hg => hg.store.get('cart', 'bad')), null); await x.close();
});
test('disconnected by a manager, then no reception: still the sign-in screen, and it works', async () => {
  const x = await b.phone('yossi'); await b.server.sql("delete from public.hagvul_sessions where emp_id = 'emp-yossi'"); await x.sync(); await x.page.waitForSelector('.who-form');
  await x.online(false); await nap(200); assert.ok(await x.page.locator('.who-form').count()); await x.online(true); await x.page.fill('.code-in', await b.server.code('emp-yossi')); await x.page.click('.who-form button'); await x.page.waitForSelector('.hero-hi'); await x.close();
});
test('the phone drops its storage connection: waiting changes stay and are sent', async () => {
  const x = await b.phone('dana'); await x.online(false); await x.app(hg => hg.store.put('cart', { id: 'w1', name: 'א', qty: 1 })); await nap(100); await x.page.close(); await x.online(true); b.server.net.down = true; x.page = await x.tab(); await x.page.waitForSelector('.hero-hi');
  await x.page.evaluate(() => { let n = 0; const real = IDBDatabase.prototype.transaction; IDBDatabase.prototype.transaction = function (...a) { if (n++ < 3) throw new DOMException('Connection to Indexed Database server lost', 'UnknownError'); return real.apply(this, a); }; });
  b.server.net.down = false; await x.sync(); await until(() => b.row('cart', 'w1'), 'the waiting change'); await x.close();
});
test('one save failed for a moment: it is saved again with the next one', async () => {
  const x = await b.phone('dana'); await x.online(false);
  await x.page.evaluate(() => { const real = IDBObjectStore.prototype.put; let once = true; IDBObjectStore.prototype.put = function (...a) { if (once) { once = false; throw new DOMException('full', 'QuotaExceededError'); } return real.apply(this, a); }; });
  await x.app(hg => hg.store.put('cart', { id: 'l1', name: 'א', qty: 1 })); await nap(100); assert.ok(await x.app(hg => hg.store.storageError)); await x.app(hg => hg.store.put('cart', { id: 'l2', name: 'ב', qty: 1 })); await nap(150);
  assert.equal(await x.app(hg => hg.store.storageError), false); assert.deepEqual((await x.app(hg => hg.store.db.ops())).map(o => o.i).sort(), ['l1', 'l2']); await x.close();
});
test('a frozen tab holding the sync does not block the other one', async () => {
  const x = await b.phone('dana'); const t2 = await x.tab(); await t2.waitForSelector('.hero-hi'); await nap(300);
  await t2.evaluate(() => { navigator.locks.request('hg-sync', () => new Promise(() => {})).catch(() => {}); }); await nap(100);
  await x.app(hg => hg.store.put('cart', { id: 'fz', name: 'א', qty: 1 })); await until(() => b.row('cart', 'fz'), 'sent in spite of it', 20000); await x.close();
});
test('two tabs, one line, quick taps from one while the other syncs: the amount is right', async () => {
  const x = await b.phone('dana'); const t2 = await x.tab(); await t2.waitForSelector('.hero-hi'); await nap(300);
  await x.app(hg => hg.store.put('cart', { id: 'tt', name: 'א', unit: 'ק״ג', qty: 1 }));
  for (let q = 2; q <= 8; q++) { t2.evaluate(() => { hg.store.sync(); }); await x.app((hg, v) => { hg.store.update('cart', 'tt', { qty: v }); }, q); await nap(60); }
  await until(async () => ((await b.row('cart', 'tt')) || {}).qty === 8 && (await x.app(hg => hg.store.pending)) === 0, '8'); await nap(300); assert.equal((await b.row('cart', 'tt')).qty, 8); assert.equal(await t2.evaluate(() => hg.store.get('cart', 'tt').qty), 8); await x.close();
});
test('asked for a swap and took it back at once, without reception: no scolding', async () => {
  const me = 'emp-yossi', y = await b.phone('yossi'); await b.server.sql("insert into public.hagvul_docs (col, id, data) values ('assign', 'as1', jsonb_build_object('date', '2027-03-01', 'shiftId', 'm', 'empId', $1::text))", [me]); await y.sync(); await y.online(false);
  await y.app(hg => { hg.store.put('swaps', { id: 'sw1', assignId: 'as1', date: '2027-03-01', shiftId: 'm', fromEmp: hg.ctx.me().id, toEmp: null, status: 'open', note: '' }); hg.store.update('swaps', 'sw1', { status: 'cancelled' }); hg.refused = 0; hg.store.on('refused', () => { hg.refused++; }); });
  await y.online(true); await until(async () => ((await b.row('swaps', 'sw1')) || {}).status === 'cancelled', 'cancelled'); assert.equal(await y.page.evaluate(() => hg.refused), 0); await y.close();
});
test('no errors along the way', () => assert.deepEqual(b.problems.filter(p => !/full|Indexed Database/.test(p)), []));
