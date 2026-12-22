// Sending everyone their own shifts: one card, one tap a person, and only "yes, sent" counts.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bakery, nap, until } from '../harness.mjs';

const pad = n => String(n).padStart(2, '0');
const add = (iso, n) => { const [y, m, d] = iso.split('-').map(Number), x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const [y0, m0, d0] = today.split('-').map(Number);
const W = [0, 1, 2, 3].map(i => add(today, 7 * i - new Date(y0, m0 - 1, d0).getDay()));
const key = (date, type, emp) => `${date}_sht-${type}_emp-${emp}`;
const shift = (date, type, emp) => ({ col: 'assign', id: key(date, type, emp), data: { date, shiftId: 'sht-' + type, empId: 'emp-' + emp } });
const person = (id, name, phone = '050-1112233', role = 'staff') => ({ col: 'employees', id: 'emp-' + id, data: { name, role, active: true, jobs: [], phone } });
let b, dana, yossi;
before(async () => {
  b = await bakery({ rows: [person('avi', 'אבי כהן'), person('noa', 'נועה', ''), person('tal', 'טל', '050-9998877'), person('rami', 'רמי', '050-4443322', 'manager'),
    shift(add(W[1], 1), 'morning', 'avi'), shift(add(W[1], 3), 'night', 'avi'), shift(add(W[1], 1), 'evening', 'noa'), shift(add(W[1], 2), 'morning', 'dana'), shift(add(W[1], 2), 'evening', 'tal'),
    { col: 'weeks', id: W[1], data: { note: 'מתחילים בזמן' } },
    shift(add(W[2], 1), 'morning', 'avi'), shift(add(W[2], 1), 'evening', 'tal'), shift(add(W[2], 2), 'evening', 'yossi'), shift(add(W[2], 3), 'evening', 'rami'), { col: 'weeks', id: W[2], data: { published: true } },
  ] });
  dana = await b.phone('dana', { reducedMotion: 'reduce' }); yossi = await b.phone('yossi', { reducedMotion: 'reduce' });
  await dana.app(hg => hg.store.update('employees', 'emp-yossi', { phone: '050-6667788' })); await dana.go('schedule');
  await dana.page.locator('.toast').first().waitFor({ state: 'detached' });
});
after(() => b.close());
const sheet = async (p, ws, only) => { while (await p.page.locator('.modal-back').count()) { await p.page.keyboard.press('Escape'); await nap(250); } await p.app((hg, [w, o]) => { hg.modules.schedule.openPersonal(hg.ctx, w, o ? { only: o } : undefined); }, [ws, only]); await p.page.waitForSelector('.send-run'); await nap(300); };
const card = id => dana.page.locator(`.send-card[data-emp="emp-${id}"]`);
const group = name => dana.page.locator('.send-g', { hasText: name });
const last = async () => decodeURIComponent((await dana.opened()).pop());
const go = async () => { await dana.page.click('.send-go'); return last(); };
const back = () => dana.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // home from WhatsApp
const yes = async () => { await back(); await dana.page.click('.send-yes'); };
const close = async (label = 'סיום') => { await dana.page.locator('.modal-actions .btn', { hasText: label }).click(); await dana.page.waitForSelector('.modal-back', { state: 'detached' }); };
const top = async sel => Math.round((await until(() => dana.page.locator(sel).boundingBox(), sel)).y);

test('a draft week, person after person: nothing counts until "yes", and the button never moves', async () => {
  await sheet(dana, W[1]); await card('avi').waitFor(); assert.match(await dana.page.locator('.send-run').innerText(), /0 מתוך 3 כבר יודעים[\s\S]*עוד טיוטה/);
  assert.match(await card('avi').innerText(), /2 משמרות · 13 שע/); assert.match(await dana.page.locator('.send-idle').innerText(), /יוסי/);
  await card('avi').getByText('עוד לא באפליקציה').waitFor(); await until(() => dana.app(hg => hg.ctx.invites.link('emp-avi')), 'the way in is ready');
  const y = await top('.send-go'), m = await go();
  assert.match(m, /wa\.me\/972501112233\?text=היי אבי, הסידור שלך לשבוע הבא/); assert.match(m, /בוקר 06:00-14:00[\s\S]*לילה 22:00-03:00[\s\S]*2 משמרות · 13 שעות[\s\S]*מתחילים בזמן/); assert.doesNotMatch(m, /נועה|דנה|טל/);
  const w = await until(async () => { const x = await b.row('weeks', W[1]); return x.published && x; }, 'published with the first message'); assert.equal(w['told_emp-avi'], undefined, 'opened is not sent');
  await dana.page.getByText('הסידור פורסם').waitFor(); await back(); await card('avi').getByText('נשלח לאבי?').waitFor(); assert.equal(await top('.send-yes'), y);
  await dana.page.locator('.send-links').getByText('עוד לא').click(); await go(); await yes(); await until(async () => (await b.row('weeks', W[1]))['told_emp-avi'], 'remembered');
  await card('tal').waitFor(); assert.equal(await top('.send-go'), y); assert.equal(await dana.page.locator('.toast').count(), 0, 'no toasts over the sheet');
});
test('a missing number is asked for on the spot, kept, and the run goes on to the end', async () => {
  const miss = group('חסר טלפון (1)'); await miss.getByText('+ טלפון').click(); await miss.locator('input').fill('052-444556'); await miss.getByText('שמירה').click(); await miss.getByText('לא נראה שלם').waitFor();
  await miss.locator('input').fill('052-4445566'); await miss.getByText('שמירה').click(); await card('noa').waitFor(); await until(async () => (await b.row('employees', 'emp-noa')).phone === '052-4445566', 'the number');
  assert.match(await go(), /wa\.me\/972524445566/); await yes(); await card('tal').waitFor(); await go(); await yes();
  await dana.page.getByText('כולם יודעים').waitFor(); assert.equal(await dana.page.locator('.modal-actions').innerText(), 'סיום');
});
test('those who know: folded, how they know, "not sent" takes it back, and again if needed', async () => {
  await dana.page.click('.send-fold'); const avi = group('כבר יודעים').locator('[data-emp="emp-avi"]'); assert.match(await avi.innerText(), /נשלחה הודעה/);
  await avi.getByText('לא נשלח').click(); await card('avi').waitFor(); await until(async () => !(await b.row('weeks', W[1]))['told_emp-avi'], 'taken back');
  await go(); await yes(); await dana.page.getByText('כולם יודעים').waitFor(); await group('כבר יודעים').locator('[data-emp="emp-tal"]').getByText('לשלוח שוב').click(); assert.match(await go(), /972509998877/); await yes(); await dana.page.getByText('כולם יודעים').waitFor(); await close();
});
test('the link in the message lets that person in, on their week; colleagues and managers get a plain one', async () => {
  await sheet(dana, W[2]); await until(() => dana.app(hg => hg.ctx.invites.link('emp-tal')), 'prepared');
  const m = await go(); const [, url] = /לא להעביר\):\n(\S+)/.exec(m); assert.match(m, /אם מתבקש קוד: \w{5}-\w{5}/);
  const avi = await b.phone('', { path: url.slice(url.indexOf('#')) }); await avi.page.waitForFunction(() => window.hg && hg.store.me && location.hash.includes('schedule/week')); assert.equal(await avi.app(hg => hg.store.me.id), 'emp-avi'); await avi.close(); await yes();
  for (const id of ['yossi', 'rami']) { await group('מחכים').locator(`[data-emp="emp-${id}"]`).click(); await card(id).waitFor(); const t = await go(); assert.doesNotMatch(t, /#j=|קוד/, id); assert.match(t, /#\/schedule\/week\//); await yes(); }
  assert.equal(await dana.app(hg => hg.ctx.invites.link('emp-rami')), null); await close('להמשיך אחר כך');
});
test('a change comes with what changed; "I already said" needs no WhatsApp', async () => {
  await dana.app((hg, [d1, d3, old]) => { hg.store.remove('assign', old); hg.store.put('assign', { id: `${d1}_sht-evening_emp-avi`, date: d1, shiftId: 'sht-evening', empId: 'emp-avi' }); hg.store.remove('assign', `${d3}_sht-evening_emp-yossi`); }, [add(W[2], 4), add(W[2], 2), key(add(W[2], 1), 'morning', 'avi')]);
  await sheet(dana, W[2]); await card('avi').getByText('נוסף: חמישי ערב · ירד: שני בוקר').waitFor(); assert.equal(await card('avi').locator('.send-day.gone').count(), 1);
  assert.match(await go(), /יש שינוי בסידור שלך[\s\S]*מה השתנה:[\s\S]*מה שיש לך עכשיו:/); await yes();
  const n = (await dana.opened()).length; await card('yossi').getByText('ירד: שלישי ערב').waitFor(); await dana.page.click('text=כבר אמרתי'); await card('tal').waitFor(); assert.equal((await dana.opened()).length, n); await close('להמשיך אחר כך');
});
test('only the people a change touched, then an offer to go on to the others', async () => {
  await dana.app((hg, id) => hg.store.remove('assign', id), key(add(W[2], 3), 'evening', 'rami')); await sheet(dana, W[2], ['emp-rami']); await card('rami').waitFor(); assert.equal(await group('מחכים').count(), 0); // nothing is left for them, so once told they are off the list
  await go(); await yes(); await dana.page.getByText('זהו, העדכון אצל רמי').waitFor(); await dana.page.getByText('להמשיך לעוד מישהו שמחכה').click(); await card('tal').waitFor(); await close('להמשיך אחר כך');
  await sheet(dana, W[2], ['emp-avi']); await card('avi').waitFor(); await close(); // asked for by name: also when they already know
});
test('a contact from WhatsApp instead of a number: without the personal link', async () => {
  await dana.app(hg => hg.store.update('employees', 'emp-tal', { phone: '' })); await sheet(dana, W[2]); await card('tal').getByText('לבחור איש קשר בווצאפ').click();
  assert.match(await last(), /wa\.me\/\?text=היי טל/); assert.doesNotMatch(await last(), /#j=|קוד/); await yes(); await dana.page.getByText('כולם יודעים').waitFor(); await close();
});
test('nobody is on the week yet: says so, with a way on', async () => {
  await sheet(dana, W[3]); await dana.page.getByText('עוד לא משובץ').waitFor(); await dana.page.locator('.send-empty').getByText('שיבוץ אוטומטי').click(); await dana.page.waitForSelector('.sch-auto'); await dana.page.locator('.modal-head .icon-btn').last().click();
});
test('a narrow phone: nothing wider than the screen, and every button is big enough', async () => {
  const x = await b.phone('dana', { width: 360, height: 740, reducedMotion: 'reduce' }); await sheet(x, W[1]); await x.page.click('.send-fold'); await nap(200);
  assert.ok(await x.page.evaluate(() => { const m = document.querySelector('.modal-body'); return m.scrollWidth <= m.clientWidth && document.documentElement.scrollWidth <= innerWidth; }));
  assert.deepEqual(await x.page.locator('.send-run button').evaluateAll(l => l.filter(e => e.offsetHeight < 42).map(e => e.innerText)), []); await x.close();
});
test('no errors along the way', () => assert.deepEqual(b.problems, []));
