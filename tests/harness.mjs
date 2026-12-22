// A bakery for the tests: the real schema, the real app, and phones to hold.
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './server.mjs';
import { buildApp } from '../tools/build.mjs';
import { serve } from '../tools/serve.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(import.meta.url)('playwright');
export const nap = ms => new Promise(r => setTimeout(r, ms));

// People: dana (manager), yossi and maya (staff); plus everything in tools/demo.json. Extra rows: {rows:[{col,id,data}]}
export async function bakery({ rows = [] } = {}) {
  const server = await startServer();
  await server.seed([...JSON.parse(readFileSync(join(ROOT, 'tools/demo.json'), 'utf8')), ...rows]);
  const out = mkdtempSync(join(ROOT, '.test-'));
  await buildApp({ out, testApi: server.url });
  const web = await serve(out);
  const browser = await chromium.launch();
  const problems = []; // console errors and crashes, from every phone
  const phones = [];
  const base = `http://localhost:${web.port}/`;

  // a phone, signed in as `who` ('' = not signed in). One phone = one browser profile; .tab() opens another tab.
  async function phone(who = '', { path = '', width = 390, height = 844, ...opts } = {}) {
    const context = await browser.newContext({ locale: 'he-IL', timezoneId: 'Asia/Jerusalem', viewport: { width, height }, hasTouch: true, serviceWorkers: 'block', ...opts });
    context.setDefaultTimeout(8000);
    await context.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
    // WhatsApp and friends: remember what would have opened instead of opening it
    await context.addInitScript(() => { window.__opened = []; window.open = u => { window.__opened.push(String(u)); return null; }; });
    const watch = p => {
      p.on('pageerror', e => problems.push(`${who}: ${e.message}`));
      p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_|navigator.vibrate/.test(m.text())) problems.push(`${who}: ${m.text()}`); });
    };
    context.on('page', watch);
    const tab = async (p = path) => { const pg = await context.newPage(); await pg.goto(base + p); return pg; };
    const ph = {
      context, tab, who,
      // go to a screen: 'orders', 'safety/temps'...
      go: async route => { await ph.page.evaluate(r => { location.hash = '#/' + r; }, route); await nap(150); },
      // run code with the app's own objects: phone.app(hg => hg.store.list('cart'))
      app: (fn, arg) => ph.page.evaluate(`(${fn})(window.hg, ${JSON.stringify(arg) ?? 'undefined'})`),
      sync: () => ph.app(hg => hg.store.sync()),
      // cut / restore this phone's internet
      online: async on => { await context.setOffline(!on); },
      opened: () => ph.page.evaluate(() => window.__opened),
      text: sel => ph.page.locator(sel || '#view').innerText(),
      close: () => context.close(),
    };
    ph.page = await tab(who ? `#j=${await server.code('emp-' + who)}&e=emp-${who}` : path);
    if (who) { await ph.page.waitForSelector('.hero-hi'); await ph.page.waitForFunction(() => window.hg && window.hg.store.synced && Object.keys(window.hg.modules).length === 5); if (path) await ph.go(path.replace(/^#\//, '')); }
    phones.push(ph);
    return ph;
  }
  return {
    server, base, phone, problems, browser, out,
    // the document as the server has it now (null = none or deleted)
    row: async (col, id) => { const r = (await server.sql('select data, deleted from public.hagvul_docs where col = $1 and id = $2', [col, id]))[0]; return r && !r.deleted ? r.data : null; },
    rows: async col => (await server.sql('select id, data from public.hagvul_docs where col = $1 and not deleted', [col])).map(r => ({ id: r.id, ...r.data })),
    async close() { await browser.close(); web.close(); await server.close(); rmSync(out, { recursive: true, force: true }); },
  };
}
// waits until fn() is truthy
export async function until(fn, what = 'condition', ms = 6000) {
  const end = Date.now() + ms; let v;
  while (Date.now() < end) { v = await fn(); if (v) return v; await nap(60); }
  throw new Error('timed out waiting for ' + what);
}
