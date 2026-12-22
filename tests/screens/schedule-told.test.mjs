// Who knows what about a week: nobody whose shifts changed is forgotten, and nobody is bothered for nothing.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bakery, nap, until } from '../harness.mjs';

const pad = n => String(n).padStart(2, '0');
const add = (iso, n) => { const [y, m, d] = iso.split('-').map(Number), x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const [y0, m0, d0] = today.split('-').map(Number);
const W = Array.from({ length: 6 }, (_, i) => add(today, 7 * i - new Date(y0, m0 - 1, d0).getDay())), LAST = add(W[0], -7);
const key = (date, type, emp) => `${date}_sht-${type}_emp-${emp}`;
const shift = (date, type, emp) => ({ col: 'assign', id: key(date, type, emp), data: { date, shiftId: 'sht-' + type, empId: 'emp-' + emp } });
const person = (id, name, role = 'staff', phone = '050-1112233') => ({ col: 'employees', id: 'emp-' + id, data: { name, role, active: true, jobs: [], phone } });
const AT = '2026-01-01T08:00:00.000Z', M = '@06:00-14:00', E = '@14:00-22:00';
// a week the whole group was told about: {avi: '1sht-morning@06:00-14:00'}
const inGroup = (ws, who) => ({ col: 'weeks', id: ws, data: { published: true, publishedAt: AT, note: '', pub: { at: AT, note: '', who: Object.fromEntries(Object.entries(who).map(([k, v]) => ['emp-' + k, '+' + v])) } } });
let b, dana, rami;
before(async () => {
  b = await bakery({ rows: [person('avi', 'אבי'), person('noa', 'נועה', 'staff', ''), person('rami', 'רמי', 'manager'), person('maya', 'מאיה', 'staff', '050-3334455'),
    shift(add(W[1], 1), 'morning', 'avi'), shift(add(W[1], 2), 'evening', 'maya'), inGroup(W[1], { avi: '1sht-morning' + M, maya: '2sht-evening' + E, noa: '1sht-evening' + E, rami: 'none' }),
    shift(add(W[2], 1), 'morning', 'avi'), inGroup(W[2], { avi: '1sht-morning' + M }),
    shift(add(W[3], 1), 'morning', 'avi'), shift(add(W[3], 1), 'evening', 'maya'),
    shift(add(W[4], 1), 'morning', 'avi'),
    shift(add(LAST, 1), 'morning', 'maya'), shift(add(LAST, 2), 'evening', 'avi'), { col: 'weeks', id: LAST, data: { published: true, note: '' } },
    { col: 'swaps', id: 'sw-old', data: { assignId: key(add(LAST, 1), 'morning', 'yossi'), date: add(LAST, 1), shiftId: 'sht-morning', fromEmp: 'emp-yossi', toEmp: 'emp-maya', status: 'approved', approvedAt: new Date().toISOString(), createdAt: new Date().toISOString(), note: '' } },
  ] });
  [dana, rami] = await Promise.all([b.phone('dana', { reducedMotion: 'reduce' }), b.phone('rami', { reducedMotion: 'reduce' })]);
});
after(() => b.close());
const shut = async p => { while (await p.page.locator('.modal-back').count()) { await p.page.keyboard.press('Escape'); await nap(250); } };
const sheet = async (p, ws) => { await shut(p); if (!/#\/schedule$/.test(p.page.url())) await p.go('schedule'); await p.app((hg, w) => { hg.modules.schedule.openPersonal(hg.ctx, w); }, ws); await p.page.waitForSelector('.send-run'); };
const card = (p, id) => p.page.locator(`.send-card[data-emp="emp-${id}"]`);
const back = p => p.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
const go = async (p, id) => { await card(p, id).locator('.send-go').click(); return decodeURIComponent((await p.opened()).pop()); };
const yes = async p => { await back(p); await p.page.click('.send-yes'); };
const send = async (p, id) => { const t = await go(p, id); await yes(p); return t; };
const allKnow = p => p.page.locator('.send-done', { hasText: 'כולם יודעים' }).waitFor();
const put = (p, date, type, emp) => p.app((hg, [d, t, e]) => hg.store.put('assign', { id: `${d}_sht-${t}_emp-${e}`, date: d, shiftId: 'sht-' + t, empId: 'emp-' + e }), [date, type, emp]);
const take = (p, id) => p.app((hg, i) => hg.store.remove('assign', i), id);
const settled = p => until(async () => !(await p.app(hg => hg.store.pending)), 'everything sent');
const both = async () => { await settled(dana); await settled(rami); await dana.sync(); await rami.sync(); };

test('the group was told: no false alarm; somebody added after that is waiting', async () => {
  await sheet(dana, W[2]); await allKnow(dana); await dana.page.click('.send-fold'); assert.match(await dana.page.locator('.send-known').innerText(), /קיבלו בקבוצה/);
  await put(dana, add(W[2], 2), 'morning', 'maya'); await card(dana, 'maya').waitFor(); // also while the sheet is open
});
test('told in the group, then taken off: has to hear, and is asked for a number', async () => {
  await sheet(dana, W[1]); await card(dana, 'noa').getByText('חסר מספר טלפון').waitFor(); await dana.page.locator('.send-day.gone').waitFor(); assert.match(await dana.page.locator('.send-bar').innerText(), /2 מתוך 3/);
});
test('a number half typed is not lost when a colleague changes something', async () => {
  const inp = card(dana, 'noa').locator('input'); await inp.fill('052-444556'); await put(rami, add(W[1], 4), 'night', 'avi'); await until(() => dana.app((hg, id) => !!hg.store.get('assign', id), key(add(W[1], 4), 'night', 'avi')), 'the change arrives');
  await nap(300); assert.equal(await inp.inputValue(), '052-444556'); assert.ok(await inp.evaluate(e => e === document.activeElement), 'the keyboard stays open');
  await inp.blur(); await card(dana, 'avi').getByText('נוסף: חמישי לילה').waitFor(); // now the change shows
  const noa = dana.page.locator('.send-miss'); await noa.getByText('+ טלפון').click(); assert.equal(await noa.locator('input').inputValue(), '052-444556');
  await noa.locator('input').fill('052-4445566'); await noa.getByText('שמירה').click(); assert.match(await send(dana, 'noa'), /972524445566[\s\S]*ירד: \*שני[\s\S]*אין לך משמרות/);
});
test('a number is corrected from the card', async () => {
  await card(dana, 'avi').getByText('לראות את ההודעה').click(); await card(dana, 'avi').getByText('לתקן את המספר').click(); await card(dana, 'avi').locator('input').fill('050-7778899'); await card(dana, 'avi').getByText('שמירה').click();
  assert.match(await send(dana, 'avi'), /972507778899/); await until(async () => (await b.row('employees', 'emp-avi')).phone === '050-7778899', 'the corrected number'); await allKnow(dana);
});
test('two managers share the sending: what one sent moves on the other phone too', async () => {
  await both(); await put(dana, add(W[1], 5), 'evening', 'avi'); await put(dana, add(W[1], 5), 'evening', 'maya'); await both();
  await sheet(dana, W[1]); await sheet(rami, W[1]); await card(rami, 'avi').waitFor(); await send(dana, 'avi'); await card(rami, 'maya').waitFor(); // rami's card goes on by itself
  await send(rami, 'maya'); await allKnow(rami); await allKnow(dana);
});
test('changed between opening WhatsApp and "yes": they know what the message said, and the new change is still waiting', async () => {
  await both(); await put(dana, add(W[1], 6), 'morning', 'maya'); await go(dana, 'maya'); await take(dana, key(add(W[1], 2), 'evening', 'maya')); await yes(dana);
  await card(dana, 'maya').getByText('ירד: שלישי ערב').waitFor(); assert.doesNotMatch(await card(dana, 'maya').innerText(), /נוסף/); assert.match(await send(dana, 'maya'), /ירד/); await allKnow(dana);
});
test('my own shift changed: whoever does the sending knows', async () => {
  await put(dana, add(W[1], 6), 'evening', 'dana'); await put(dana, add(W[1], 6), 'evening', 'avi'); await send(dana, 'avi'); await allKnow(dana); assert.match((await until(async () => (await b.row('weeks', W[1]))['told_emp-dana'], 'written')), /6sht-evening/);
});
test('a new note is worth a message; renaming a kind of shift is not', async () => {
  await dana.app(hg => hg.store.update('shiftTypes', 'sht-evening', { name: 'אחר הצהריים' })); await nap(200); await allKnow(dana);
  await dana.app((hg, ws) => hg.store.update('weeks', ws, { note: 'סוגרים מוקדם' }), W[1]); await card(dana, 'avi').getByText('ההודעה לצוות חדשה').waitFor(); assert.match(await send(dana, 'avi'), /יש הודעה חדשה[\s\S]*סוגרים מוקדם/); await card(dana, 'maya').waitFor(); await dana.page.click('text=כבר אמרתי');
});
test('taken off, told, and put back: that is news again', async () => {
  const id = key(add(W[4], 1), 'morning', 'avi'); await sheet(dana, W[4]); await send(dana, 'avi'); await allKnow(dana);
  await take(dana, id); assert.match(await send(dana, 'avi'), /אין לך משמרות/); await allKnow(dana); await put(dana, add(W[4], 1), 'morning', 'avi'); await card(dana, 'avi').getByText('נוסף: שני בוקר').waitFor();
});
test('"got it" in the app counts, and shows as such', async () => {
  await sheet(dana, W[2]); await card(dana, 'maya').waitFor();
  const maya = await b.phone('maya', { reducedMotion: 'reduce' }); await maya.app((hg, [ws, seen]) => hg.store.put('avail', { id: ws + '_emp-maya', weekStart: ws, empId: 'emp-maya', marks: {}, seen }), [W[2], `2sht-morning${M}~${new Date(Date.now() + 1000).toISOString()}~`]); await settled(maya); await maya.close(); await dana.sync();
  await allKnow(dana); if (!(await dana.page.locator('.send-known .send-p').count())) await dana.page.click('.send-fold'); assert.match(await dana.page.locator('.send-known [data-emp="emp-maya"]').innerText(), /אושר באפליקציה/);
});
test('the phone closed the app while WhatsApp was open: the question is still there', async () => {
  await sheet(dana, W[3]); await go(dana, 'avi'); await settled(dana); await dana.page.reload(); await dana.page.waitForFunction(() => window.hg && hg.store.synced && Object.keys(hg.modules).length === 5);
  await sheet(dana, W[3]); await card(dana, 'avi').getByText('נשלח לאבי?').waitFor(); await dana.page.click('.send-yes'); await card(dana, 'maya').waitFor(); assert.match(await dana.page.locator('.send-bar').innerText(), /1 מתוך 2/); await shut(dana);
});
test('without reception: the message goes with the plain link, and all is written when the line is back', async () => {
  await dana.online(false); await sheet(dana, W[3]); const t = await send(dana, 'maya'); assert.doesNotMatch(t, /#j=/); assert.match(t, /#\/schedule\/week\//); await allKnow(dana); await dana.online(true);
  await until(async () => (await b.row('weeks', W[3]))['told_emp-maya'], 'written', 15000); await shut(dana);
});
test('past weeks show the hours they had: in the swaps, and nobody is waiting', async () => {
  await dana.app(hg => { const t = hg.store.get('shiftTypes', 'sht-morning'); hg.store.update('shiftTypes', 'sht-morning', { start: '05:00', was: [{ until: hg.ui ? hg.ui.todayISO() : new Date().toISOString().slice(0, 10), start: t.start, end: t.end, h: {} }] }); });
  await sheet(dana, LAST); await dana.page.getByText('כבר מאחורינו').waitFor(); await shut(dana);
  await dana.go('schedule/swaps'); await dana.page.click('.sch-hist summary'); assert.match(await dana.page.locator('.sch-swap', { hasText: 'יוסי' }).first().innerText(), /06:00–14:00/);
});
test('no errors along the way', () => assert.deepEqual(b.problems, []));
