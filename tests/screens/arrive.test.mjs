// The first visit with bad reception: files of the app that don't arrive.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bakery, until } from '../harness.mjs';
let b; before(async () => { b = await bakery(); }); after(() => b.close());

// opens the app; `lose(url, n)` says whether this file is lost this time (n = how many times it was asked for)
async function visit(who, lose, hash = '') {
  const context = await b.browser.newContext({ locale: 'he-IL', viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }); context.setDefaultTimeout(15000);
  const asked = {}; let loads = 0; await context.route(/fonts\./, r => r.abort());
  await context.route(/\/assets\//, r => { const f = r.request().url().split('/').pop(); asked[f] = (asked[f] || 0) + 1; return lose(f, asked[f]) ? r.fulfill({ status: 403, contentType: 'text/html', body: 'no' }) : r.continue(); });
  const page = await context.newPage(); page.on('domcontentloaded', () => { loads++; });
  await page.goto(b.base + (who ? `#j=${await b.server.code('emp-' + who)}&e=emp-${who}` : hash));
  return { page, asked, loads: () => loads, close: () => context.close() };
}
const all = p => p.waitForFunction(() => window.hg && Object.keys(window.hg.modules).length === 5);

test('a screen\'s file is lost once: it comes by itself, and the personal link still signs in', async () => {
  const x = await visit('dana', (f, n) => /^(safety|docs)-/.test(f) && n === 1); await x.page.waitForSelector('.hero-hi:has-text("דנה")'); await all(x.page); assert.ok(x.loads() <= 2, 'loads ' + x.loads());
  await x.page.evaluate(() => { location.hash = '#/safety'; }); await x.page.waitForSelector('.m-safety'); await x.close();
});
test('a file the app cannot start without is lost: it starts over by itself, and the personal link is not lost', async () => {
  const x = await visit('yossi', (f, n) => /^app-/.test(f) && n === 1); await x.page.waitForSelector('.hero-hi:has-text("יוסי")'); await all(x.page); assert.equal(x.loads(), 2); await x.close();
});
test('it keeps failing: says so with a button instead of an empty page, without reloading forever', async () => {
  let off = true; const x = await visit('', f => off && /^app-/.test(f)); await x.page.waitForSelector('text=לא נטענה עד הסוף'); await new Promise(r => setTimeout(r, 2500)); assert.equal(x.loads(), 2);
  off = false; await x.page.click('text=לנסות שוב'); await x.page.waitForSelector('.who-form'); await x.close();
});
test('the stylesheet is lost: it is asked for again', async () => {
  const x = await visit('', (f, n) => /^style-/.test(f) && n < 3); await until(() => x.page.evaluate(() => [...document.styleSheets].some(s => /style-/.test(s.href || '') && s.cssRules.length > 50)), 'the styles', 9000); assert.equal(x.loads(), 1); await x.close();
});
test('one screen never arrives: the others work, it says so, and the page reloads once at most', async () => {
  const x = await visit('maya', f => /^schedule-/.test(f)); await x.page.waitForSelector('.hero-hi'); await until(() => x.loads() === 2, 'the one reload', 14000); await x.page.waitForSelector('.hero-hi');
  await x.page.evaluate(() => { location.hash = '#/orders'; }); await x.page.waitForSelector('.m-orders'); await x.page.evaluate(() => { location.hash = '#/schedule'; }); await x.page.waitForSelector('text=המסך הזה לא נטען'); assert.equal(x.loads(), 2); await x.close();
});
