// Publishing a week: one decision, and nothing counts as told before it really went out. The picture, printing, copying.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bakery, nap, until } from '../harness.mjs';

const pad = n => String(n).padStart(2, '0');
const add = (iso, n) => { const [y, m, d] = iso.split('-').map(Number), x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const [y0, m0, d0] = today.split('-').map(Number);
const W = [0, 1, 2, 3, 4, 5].map(n => add(today, 7 * n - new Date(y0, m0 - 1, d0).getDay()));
const key = (date, type, emp) => `${date}_sht-${type}_emp-${emp}`;
const shift = (date, type, emp) => ({ col: 'assign', id: key(date, type, emp), data: { date, shiftId: 'sht-' + type, empId: 'emp-' + emp } });
const person = (id, name) => ({ col: 'employees', id: 'emp-' + id, data: { name, role: 'staff', active: true, jobs: [], phone: '050-1112233' } });
let b, dana, page;
before(async () => {
  b = await bakery({ rows: [person('avi', 'אבי כהן'), person('avi2', 'אבי לוי'), person('noa', 'נועה'), person('tal', 'טל'),
    ...[1, 2, 3].flatMap(w => [shift(add(W[w], 1), 'morning', 'avi'), shift(add(W[w], 1), 'morning', 'avi2'), shift(add(W[w], 2), 'evening', 'noa'), shift(add(W[w], 3), 'night', 'tal')]),
    { col: 'avail', id: `${W[4]}_emp-tal`, data: { weekStart: W[4], empId: 'emp-tal', marks: { [`${add(W[4], 3)}|sht-night`]: 'no' }, note: '', submittedAt: '2026-01-01T00:00:00.000Z' } },
  ] });
  dana = await b.phone('dana', { reducedMotion: 'reduce' }); page = dana.page;
  // a phone that can share files. What happens in the share sheet is up to the test: 'ok' | 'AbortError'...
  await page.evaluate(() => {
    window.__shared = []; window.__share = 'ok';
    navigator.canShare = d => !!(d.files && d.files.length) && window.__share !== 'none';
    navigator.share = async d => {
      window.__shared.push({ name: d.files[0].name, type: d.files[0].type, size: d.files[0].size, tap: navigator.userActivation.isActive, keys: Object.keys(d) });
      if (window.__share === 'wait') await new Promise(r => { window.__sent = r; });
      else if (window.__share !== 'ok') throw new DOMException('x', window.__share);
    };
  });
});
after(() => b.close());
const go = async n => { for (let i = 0; i < 4 && await page.locator('.modal-back').count(); i++) { await page.keyboard.press('Escape'); await nap(250); } await dana.go('schedule'); const t = page.locator('.sch-today-chip'); if (await t.count()) await t.click(); for (let i = 0; i < n; i++) await page.click('.sch-arrow[aria-label="שבוע הבא"]'); };
const publish = (p, ws) => p.evaluate(w => { hg.modules.schedule.openPublish(hg.ctx, w); }, ws); // (a week that is out has no such button, only the menu)
const open = async n => { await go(n); await publish(page, W[n]); await page.waitForSelector('.modal'); };
const more = async (n, text) => { await go(n); await page.click('.sch-more'); await page.click('text=' + text); };
const main = () => page.locator('.modal-actions .btn.primary');
const close = async () => { await page.locator('.modal-head .icon-btn').last().click(); await page.waitForSelector('.modal-back', { state: 'detached' }); };
const gone = () => page.waitForSelector('.modal-back', { state: 'detached' });
const shareAs = v => page.evaluate(x => { window.__share = x; }, v);
const shared = () => page.evaluate(() => window.__shared);
const picture = () => page.waitForSelector('.pub-pic.on img:not([hidden])');
const wk = n => b.row('weeks', W[n]);
const toast = t => page.locator('.toast', { hasText: t }).first().waitFor();
const settled = () => until(async () => !(await dana.app(hg => hg.store.pending)), 'everything sent');

test('what is missing leads to the shift itself, and a message half written is kept', async () => {
  await open(1); assert.match(await page.locator('.pub-stat').textContent(), /4 שיבוצים · חסרים \d+/);
  await page.fill('.pub textarea', 'מביאים סינר'); await page.click('.pub-miss');
  await page.locator('.pub-hole-day', { hasText: 'שני' }).locator('.pub-hole', { hasText: 'בוקר' }).click();
  await page.waitForSelector('.sch-picker'); assert.match(await page.locator('.modal-head').last().innerText(), /בוקר · יום שני/); await close();
  await until(async () => (await wk(1) || {}).note === 'מביאים סינר', 'the message'); assert.ok(!(await wk(1)).published);
});
test('a picture to the group: changing one\'s mind publishes nothing, sending it does', async () => {
  await open(1); assert.equal(await main().innerText(), 'המשך לשליחה'); await page.click('[data-how=group]'); assert.equal(await main().innerText(), 'שליחת התמונה'); await picture();
  await shareAs('AbortError'); await main().click(); await until(async () => (await shared()).length === 1, 'the share sheet'); await nap(200);
  assert.ok(!(await wk(1)).published); assert.equal(await page.locator('.modal').count(), 1);
  await shareAs('ok'); await main().click(); await gone(); await toast('פורסם ונשלח');
  const w = await until(async () => { const x = await wk(1); return x.published && x; }, 'published'); assert.equal(w.pub.who['emp-avi'][0], '+', 'they were really told'); assert.equal(w.note, 'מביאים סינר');
  const s = (await shared()).pop(); assert.equal(s.type, 'image/png'); assert.match(s.name, /^הסידור .+\.png$/); assert.ok(s.size > 30000); assert.equal(s.tap, true, 'straight from the tap'); assert.deepEqual(s.keys, ['files']);
});
test('after a change: who it touches, by name, and only they are the default', async () => {
  await dana.app((hg, [id, d]) => hg.store.put('assign', { id, date: d, shiftId: 'sht-evening', empId: 'emp-avi2' }), [key(add(W[1], 4), 'evening', 'avi2'), add(W[1], 4)]);
  await dana.app((hg, id) => hg.store.remove('assign', id), key(add(W[1], 2), 'evening', 'noa'));
  await open(1); assert.equal(await page.locator('.pub-news').innerText(), 'השתנה לאבי ל׳ ולנועה'); assert.match(await page.locator('.pub-opt.on').innerText(), /עדכון אישי לאבי ל׳ ולנועה/);
  await main().click(); await page.waitForSelector('.send-run'); await page.locator('.modal-back').last().waitFor(); await page.keyboard.press('Escape'); await gone();
});
test('the schedule changed while it was being sent: published, but nobody counts as told', async () => {
  await open(2); await page.click('[data-how=group]'); await picture(); await shareAs('wait'); await main().click(); await until(() => page.evaluate(() => !!window.__sent), 'the share sheet');
  await dana.app((hg, [id, d]) => hg.store.put('assign', { id, date: d, shiftId: 'sht-morning', empId: 'emp-noa' }), [key(add(W[2], 5), 'morning', 'noa'), add(W[2], 5)]);
  await page.evaluate(() => window.__sent()); await toast('השתנה בזמן השליחה'); await gone();
  const w = await until(async () => { const x = await wk(2); return x && x.published && x; }, 'published'); assert.notEqual(w.pub.who['emp-noa'][0], '+'); await shareAs('ok');
});
test('a phone that can\'t share files: the picture is saved, or the text goes; it asks before it publishes', async () => {
  await shareAs('none'); await open(3); await page.fill('.pub textarea', 'שבוע טוב'); await page.click('[data-how=group]'); await picture(); assert.equal(await main().innerText(), 'שמירת התמונה');
  await Promise.all([page.waitForEvent('download'), main().click()]);
  await page.click('.modal-actions >> text=עוד לא'); assert.ok(!(await wk(3) || {}).published); await page.waitForSelector('.pub-opts');
  await page.click('text=לשלוח כטקסט'); const t = decodeURIComponent((await dana.opened()).pop());
  assert.match(t, /בוקר: אבי כ׳, אבי ל׳/); assert.match(t, /שבוע טוב/); assert.match(t, /schedule\/week\//); assert.doesNotMatch(t, /: —|undefined/);
  assert.ok(!(await wk(3) || {}).published); assert.equal(await main().innerText(), 'נשלח'); await main().click(); await gone();
  await until(async () => ((await wk(3) || {}).pub || { who: {} }).who['emp-tal']?.[0] === '+', 'told'); await shareAs('ok');
});
test('only in the app: visible, and still nobody was told; taking it back can be undone', async () => {
  await more(3, 'ביטול הפרסום'); await until(async () => (await wk(3)).published === false, 'a draft again'); await page.locator('.toast', { hasText: 'חזר לטיוטה' }).locator('.toast-act').click(); await until(async () => (await wk(3)).published, 'back');
  await dana.app((hg, ws) => hg.store.put('assign', { id: `${ws}_sht-morning_emp-tal`, date: ws, shiftId: 'sht-morning', empId: 'emp-tal' }), W[5]);
  await open(5); await page.click('[data-how=app]'); assert.equal(await main().innerText(), 'פרסום'); await main().click(); await toast('הסידור פורסם');
  const w = await until(async () => { const x = await wk(5); return x && x.published && x; }, 'published'); assert.notEqual(w.pub.who['emp-tal'][0], '+');
});
test('an empty week is not published: copy the last one, complete it, or take it back', async () => {
  await open(4); assert.equal(await page.locator('.pub-opts [role=radio]').count(), 0); await page.locator('.pub-opt', { hasText: 'העתקה מהשבוע הקודם' }).click();
  const box = page.locator('.modal', { hasText: 'הועתקו 3' }); await box.waitFor(); assert.match(await box.innerText(), /שיבוץ אחד לא הועתק/);
  const count = async () => (await b.rows('assign')).filter(a => a.date >= W[4] && a.date <= add(W[4], 6)).length;
  await until(async () => (await count()) === 3, 'the copies'); await page.click('text=ביטול ההעתקה'); await until(async () => !(await count()), 'taken back'); await gone();
  await more(4, 'העתקה מהשבוע הקודם'); await page.click('text=השלמת החסרים'); await page.waitForSelector('.tm-auto'); await page.keyboard.press('Escape'); await gone();
});
test('a colleague\'s change repaints the sheet and leaves what is being written alone', async () => {
  await open(4); const ta = page.locator('.pub textarea'); await ta.tap(); await ta.pressSequentially('חצי מש');
  await dana.app((hg, ws) => hg.store.put('assign', { id: `${ws}_sht-night_emp-noa`, date: ws, shiftId: 'sht-night', empId: 'emp-noa' }), W[4]); await page.locator('.pub-stat', { hasText: '4 שיבוצים' }).waitFor();
  await ta.pressSequentially('פט'); assert.equal(await ta.inputValue(), 'חצי משפט'); await close();
});
test('printing: one page with only the picture, and nothing of it stays behind', async () => {
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  await more(3, 'הדפסה לתלייה'); await page.waitForFunction(() => !document.querySelector('.modal-actions .primary').disabled); await main().click(); assert.equal(await page.evaluate(() => window.__printed), 1);
  await page.waitForFunction(() => { const i = document.querySelector('.pub-print img'); return i.complete && i.naturalWidth > 2500; });
  await page.emulateMedia({ media: 'print' }); assert.deepEqual(await page.evaluate(() => [...document.body.children].filter(e => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height).map(e => e.className)), ['m-schedule']); await page.emulateMedia({ media: 'screen' });
  await close(); assert.equal(await page.locator('.pub-print').count(), 0); assert.equal(await page.evaluate(() => document.body.className.includes('pub-printing')), false);
});
test('a narrow phone: nothing wider than the screen, everything big enough for a thumb', async () => {
  await settled(); const x = await b.phone('dana', { width: 360, height: 740, reducedMotion: 'reduce', colorScheme: 'dark' }); await x.go('schedule/week/' + W[1]); await publish(x.page, W[1]); await x.page.click('.pub-miss'); await x.page.click('[data-how=group]'); await x.page.waitForSelector('.pub-pic.on');
  assert.deepEqual(await x.page.evaluate(() => { const m = document.querySelector('.modal-body'); return [m.scrollWidth <= m.clientWidth, document.documentElement.scrollWidth <= innerWidth, [...m.querySelectorAll('button')].filter(e => e.getBoundingClientRect().height < 42).map(e => e.className)]; }), [true, true, []]); await x.close();
});
test('no errors along the way', () => assert.deepEqual(b.problems, []));
