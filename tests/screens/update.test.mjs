// Moving to a new version of the app, with the service worker on. (minify: false = the same app with other file names)
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bakery, until, nap } from '../harness.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import { buildApp } from '../../tools/build.mjs';
let b, minify = true; before(async () => { b = await bakery(); }); after(() => b.close());
const release = () => buildApp({ out: b.out, testApi: b.server.url, minify: (minify = !minify) });
const mine = p => p.evaluate(() => document.querySelector('script[src]').src.split('/').pop());
const latest = async p => (await p.evaluate(async () => (await fetch('sw.js', { cache: 'no-store' })).text())).match(/assets\/(app-[\w-]+\.js)/)[1];
const check = p => p.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()));
async function worker(who) {
  const x = await b.phone(who, { serviceWorkers: 'allow' }); x.loads = 0;
  await x.page.goto(b.base + '?sw'); await x.page.waitForSelector('.hero-hi'); await x.page.evaluate(() => navigator.serviceWorker.ready); await until(() => x.page.evaluate(() => !!navigator.serviceWorker.controller), 'the worker');
  x.page.on('load', () => { x.loads++; }); await x.page.mouse.click(5, 5); await nap(200); return x;
}
const offer = p => p.locator('.toast', { hasText: 'יש גרסה חדשה' });

test('a new version while the app is in use: offered, one load, then quiet', async () => {
  const x = await worker('dana'), was = await mine(x.page); await release(); await check(x.page); await offer(x.page).waitFor(); assert.equal(await mine(x.page), was); assert.equal(x.loads, 0);
  await offer(x.page).locator('.toast-act').click(); await until(async () => (await mine(x.page).catch(() => was)) !== was, 'the new version'); await x.page.waitForSelector('.hero-hi'); await nap(1500);
  assert.equal(x.loads, 1); assert.equal(await mine(x.page), await latest(x.page)); assert.equal(await offer(x.page).count(), 0); await x.close();
});
test('a sheet is open: the offer waits until it is closed, and what was typed stays', async () => {
  const x = await worker('dana'); await x.app(hg => { hg.ui.modal({ title: 'בדיקה', body: hg.ui.h('textarea', { id: 'typed' }) }); });
  const box = x.page.locator('#typed'); await box.fill('7 קמח'); await release(); await check(x.page); await nap(2500);
  assert.equal(await offer(x.page).count(), 0); assert.equal(await box.inputValue(), '7 קמח'); assert.equal(x.loads, 0);
  await x.page.evaluate(() => { document.querySelectorAll('.modal-back').forEach(m => m.remove()); }); await offer(x.page).waitFor(); await offer(x.page).locator('.toast-act').click(); await until(() => x.loads === 1, 'the load'); await x.page.waitForSelector('.hero-hi'); assert.equal(await mine(x.page), await latest(x.page)); await x.close();
});
test('another tab took the new version: this one keeps working, and its button works', async () => {
  const x = await worker('dana'); await x.app(hg => { hg.ui.modal({ title: 'בדיקה', body: hg.ui.h('textarea', { id: 'typed' }) }); }); await x.page.fill('#typed', 'חשוב'); const was = await mine(x.page);
  const chunk = await x.page.evaluate(async () => (await (await fetch('sw.js', { cache: 'force-cache' })).text()).match(/assets\/scanner-[\w-]+\.js/)[0]);
  await release(); const t2 = await x.tab('?sw'); await t2.waitForSelector('.hero-hi'); await check(t2).catch(() => {}); await until(async () => (await mine(t2).catch(() => was)) !== was || (await offer(t2).count()), 'the other tab');
  if ((await mine(t2)) === was) await offer(t2).locator('.toast-act').click(); await until(async () => (await mine(t2).catch(() => was)) !== was, 'the other tab on the new version'); await nap(1000);
  assert.equal(x.loads, 0); assert.equal(await x.page.inputValue('#typed'), 'חשוב'); assert.equal(await x.page.evaluate(async f => (await fetch(f)).status, chunk), 200, 'files of the old version are still there for the old page');
  await x.page.evaluate(() => { document.querySelectorAll('.modal-back').forEach(m => m.remove()); }); await offer(x.page).waitFor(); await offer(x.page).locator('.toast-act').click(); await until(() => x.loads === 1, 'the load'); await x.page.waitForSelector('.hero-hi'); assert.equal(await mine(x.page), await latest(x.page)); await x.close();
});
test('two releases while a page stays open: it still has its files, and a file that is nowhere on the phone is asked for', async () => {
  const x = await worker('dana'); await x.app(hg => { hg.ui.modal({ title: 'בדיקה', body: hg.ui.h('textarea', { id: 'typed' }) }); });
  const text = await x.page.evaluate(async () => (await (await fetch('sw.js', { cache: 'no-store' })).text())), chunk = text.match(/assets\/scanner-[\w-]+\.js/)[0];
  await release(); await check(x.page); await until(() => x.page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => !!r.waiting)), 'the second'); const second = (await readFile(b.out + '/sw.js', 'utf8')).match(/VERSION = "(\w+)"/)[1];
  await writeFile(b.out + '/sw.js', (await readFile(b.out + '/sw.js', 'utf8')).replace(/VERSION = "\w+"/, 'VERSION = "third00000"')); await check(x.page); await until(() => x.page.evaluate(async () => (await caches.keys()).includes('hagvul-app-third00000')), 'the third'); await nap(500);
  await x.page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.waiting.postMessage('take-over'))); await until(async () => !(await x.page.evaluate(() => caches.keys())).includes('hagvul-app-' + second), 'the unused one gone'); await nap(300);
  assert.equal(await x.page.evaluate(async f => (await fetch(f)).status, chunk), 200); await writeFile(b.out + '/assets/extra.js', '1'); assert.equal(await x.page.evaluate(async () => (await fetch('assets/extra.js')).status), 200); assert.equal(x.loads, 0); await x.close();
});
test('a sheet opened right after pressing refresh: the offer comes back', async () => {
  const x = await worker('dana'); await release(); await check(x.page); await offer(x.page).waitFor();
  await x.page.evaluate(() => { document.querySelector('.toast-act').click(); hg.ui.modal({ title: 'בדיקה', body: hg.ui.h('textarea', { id: 'typed' }) }); }); await nap(2500); assert.equal(x.loads, 0);
  await x.page.evaluate(() => { document.querySelectorAll('.modal-back').forEach(m => m.remove()); }); await offer(x.page).waitFor(); await offer(x.page).locator('.toast-act').click(); await until(() => x.loads === 1, 'the load'); await x.close();
});
test('without internet the app opens from the phone', async () => {
  const x = await worker('yossi'); await x.online(false); await x.page.reload(); await x.page.waitForSelector('.hero-hi'); assert.ok(await x.app(hg => hg.store.list('products').length)); await x.close();
});
test('no errors along the way', () => assert.deepEqual(b.problems, []));
