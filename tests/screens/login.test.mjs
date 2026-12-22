import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bakery, until } from '../harness.mjs';
let b; before(async () => { b = await bakery(); }); after(() => b.close());

test('a personal link signs the phone in, once, and the code leaves the address', async () => {
  const x = await b.phone('yossi'); assert.match(await x.text('.hero-hi'), /יוסי/); assert.ok(!/j=/.test(x.page.url()));
  await x.page.reload(); await x.page.waitForSelector('.hero-hi'); await x.close();
});
test('without a link: the code by hand, with clear errors', async () => {
  const x = await b.phone(); await x.page.fill('.code-in', 'AAAAA-BBBBB'); await x.page.click('.who-form button'); await x.page.waitForSelector('.who-msg:has-text("לא נכון")');
  const c = await b.server.code('emp-maya'); await x.page.fill('.code-in', c.toLowerCase()); await x.page.click('.who-form button'); await x.page.waitForSelector('.hero-hi:has-text("מאיה")'); await x.close();
});
test('the old shared link explains itself', async () => { const x = await b.phone('', { path: '#k=OLD' }); await x.page.waitForSelector('text=הקישור הישן'); await x.close(); });
test('no internet at the first sign-in: says so, keeps the code, works when it is back', async () => {
  b.server.net.down = true; const c = await b.server.code('emp-maya'); const x = await b.phone('', { path: `#j=${c}&e=emp-maya` });
  await x.page.waitForSelector('.who-msg:has-text("אין חיבור")'); b.server.net.down = false; await x.page.click('.who-form button'); await x.page.waitForSelector('.hero-hi:has-text("מאיה")'); await x.close();
});
test('a manager adds a worker, sends a link, and the worker gets in; removing them signs their phone out and empties it', async () => {
  const boss = await b.phone('dana'); await boss.go('settings'); await boss.page.click('.set-add'); await boss.page.fill('#f_name', 'רון'); await boss.page.fill('#f_phone', '050-1234567'); await boss.page.click('.modal-actions .primary');
  await boss.page.waitForSelector('.code-big'); await boss.page.click('.modal .btn.wa'); const wa = decodeURIComponent((await boss.opened())[0]);
  assert.match(wa, /wa\.me\/972501234567/); const link = wa.match(/#j=\S+/)[0]; await boss.page.click('.modal-head .icon-btn');
  const ron = await b.phone('', { path: link }); await ron.page.waitForSelector('.hero-hi:has-text("רון")'); await until(() => ron.app(hg => hg.store.list('products').length > 0), 'data');
  await boss.page.locator('.set-person', { hasText: 'רון' }).getByText('עריכה').click(); await boss.page.click('text=הסרה מהצוות'); await boss.page.locator('.modal-actions .danger').last().click();
  await ron.page.waitForSelector('.who-form'); assert.equal(await ron.app(hg => hg.store.list('products').length), 0);
  await ron.page.reload(); await ron.page.waitForSelector('.who-form'); await boss.close(); await ron.close();
});
test('disconnecting a lost phone', async () => {
  const one = await b.phone('yossi'), two = await b.phone('yossi'); await one.go('settings'); await one.page.click('text=המכשירים שלי'); await one.page.click('.modal >> text=ניתוק מכל המכשירים'); await one.page.locator('.modal-actions .danger').last().click();
  await two.page.waitForSelector('.who-form'); await one.sync(); assert.ok(await one.app(hg => hg.ctx.me())); await one.close(); await two.close();
});
test('changes made before being signed out are kept for the same person', async () => {
  const x = await b.phone('yossi'); await x.online(false); await x.app(hg => hg.store.put('cart', { id: 'late', name: 'שמרים', qty: 1 })); await b.server.sql("delete from public.hagvul_sessions where emp_id = 'emp-yossi'");
  await x.online(true); await x.page.waitForSelector('.who-form'); await x.page.fill('.code-in', await b.server.code('emp-yossi')); await x.page.click('.who-form button'); await until(() => b.row('cart', 'late'), 'the late change'); await x.close();
});
test('someone else signing in on the same phone does not inherit unsent changes', async () => {
  const x = await b.phone('yossi'); await x.online(false); await x.app(hg => hg.store.put('cart', { id: 'his', name: 'x', qty: 1 })); await b.server.sql("delete from public.hagvul_sessions where emp_id = 'emp-yossi'"); await x.online(true); await x.page.waitForSelector('.who-form');
  await x.page.fill('.code-in', await b.server.code('emp-maya')); await x.page.click('.who-form button'); await x.page.waitForSelector('.hero-hi:has-text("מאיה")'); await x.sync(); assert.equal(await b.row('cart', 'his'), null); await x.close();
});
test('signing out', async () => {
  const x = await b.phone('maya'); await x.go('settings'); await x.page.click('.set-me-acts >> text=יציאה'); await x.page.locator('.modal-actions .primary').last().click(); await x.page.waitForSelector('.who-form'); await x.close();
});
test('the service worker opens the app without any network', async () => {
  const x = await b.phone('dana', { serviceWorkers: 'allow' }); await x.page.goto(b.base + '?sw'); await x.page.waitForFunction(() => navigator.serviceWorker.controller); await x.online(false);
  await x.page.goto(b.base + '?sw#/orders'); await x.page.waitForFunction(() => window.hg && window.hg.modules.orders && document.querySelector('.m-orders')); await x.close();
});
test('no errors along the way', () => assert.deepEqual(b.problems, []));
