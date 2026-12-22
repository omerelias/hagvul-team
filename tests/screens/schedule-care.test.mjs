// The small print of telling people: drafts, questions that stay open, slips that can be taken back, and swaps nobody hears about by themselves.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bakery, nap, until } from '../harness.mjs';

const pad = n => String(n).padStart(2, '0');
const add = (iso, n) => { const [y, m, d] = iso.split('-').map(Number), x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const [y0, m0, d0] = today.split('-').map(Number);
const W = Array.from({ length: 6 }, (_, i) => add(today, 7 * i - new Date(y0, m0 - 1, d0).getDay()));
const key = (date, type, emp) => `${date}_sht-${type}_emp-${emp}`;
const shift = (date, type, emp) => ({ col: 'assign', id: key(date, type, emp), data: { date, shiftId: 'sht-' + type, empId: 'emp-' + emp } });
const person = (id, name, phone = '050-1112233') => ({ col: 'employees', id: 'emp-' + id, data: { name, role: 'staff', active: true, jobs: [], phone } });
const AT = '2026-01-01T08:00:00.000Z', M = '@06:00-14:00', E = '@14:00-22:00';
const week = (ws, who, more = {}) => ({ col: 'weeks', id: ws, data: { published: true, publishedAt: AT, note: '', pub: { at: AT, note: '', who: Object.fromEntries(Object.entries(who).map(([k, v]) => ['emp-' + k, '+' + v])) }, ...more } });
const swap = (id, date, type, from, to, status, more = {}) => ({ col: 'swaps', id, data: { assignId: key(date, type, from), date, shiftId: 'sht-' + type, fromEmp: 'emp-' + from, toEmp: to && 'emp-' + to, status, note: '', createdAt: AT, ...more } });
let b, dana, yossi, maya;
before(async () => {
  b = await bakery({ rows: [person('avi', 'אבי'), person('noa', 'נועה', '052-4445566'),
    shift(add(W[1], 1), 'morning', 'avi'), week(W[1], { avi: '1sht-morning' + M }, { published: false }), // was out, back to a draft, nothing changed
    shift(add(W[2], 1), 'morning', 'avi'),
    shift(add(W[3], 1), 'morning', 'yossi'), shift(add(W[3], 2), 'evening', 'maya'), shift(add(W[3], 3), 'morning', 'yossi'), shift(add(W[3], 4), 'evening', 'yossi'),
    week(W[3], { yossi: `2sht-morning${M},3sht-evening${E}`, maya: '2sht-evening' + E }),
    swap('sw-taken', add(W[3], 1), 'morning', 'yossi', 'maya', 'taken'), swap('sw-open', add(W[3], 2), 'evening', 'maya', null, 'open'),
    swap('sw-back', add(W[3], 4), 'evening', 'yossi', 'maya', 'approved', { newAssignId: key(add(W[3], 4), 'evening', 'maya'), approvedBy: 'דנה', approvedAt: AT }), // and then a manager moved it back
  ] });
  [dana, yossi, maya] = await Promise.all(['dana', 'yossi', 'maya'].map(x => b.phone(x, { reducedMotion: 'reduce' })));
});
after(() => b.close());
const shut = async p => { while (await p.page.locator('.modal-back:not(.out)').count()) { await p.page.keyboard.press('Escape'); await nap(250); } };
const publish = async ws => { await shut(dana); await dana.go('schedule/week/' + ws); await dana.app((hg, w) => { hg.modules.schedule.openPublish(hg.ctx, w); }, ws); await dana.page.waitForSelector('.sch-pub'); };
const main = p => p.page.locator('.modal-actions .btn').last();
const open = async (p, n) => { await p.go('schedule/swaps'); await p.page.locator('.sch-swap', { hasText: `${Number(add(W[3], n).slice(8))}.${Number(add(W[3], n).slice(5, 7))}` }).getByText('מה עכשיו?').click(); };
const say = p => p.opened().then(l => decodeURIComponent(l.pop()));

test('back from being a draft with nothing changed: publishing publishes, and says so', async () => {
  await publish(W[1]); await main(dana).click(); await dana.page.locator('.toast', { hasText: 'כולם כבר יודעים' }).waitFor(); await until(async () => (await b.row('weeks', W[1])).published === true, 'published');
  assert.equal(await dana.page.locator('.modal-back:not(.out)').count(), 0);
});
test('"is it in the group?" is still asked after the phone closed the app; the answer publishes', async () => {
  await publish(W[2]); await dana.page.click('[data-how=group]'); await dana.page.getByText('לשלוח כטקסט במקום תמונה').click(); await dana.page.getByText('זה כבר בקבוצה?').waitFor();
  await dana.page.reload(); await dana.page.waitForSelector('.wk-stat'); assert.ok(!(await b.row('weeks', W[2]) || {}).published); await publish(W[2]); await dana.page.getByText('זה כבר בקבוצה?').waitFor();
  await main(dana).click(); await until(async () => ((await b.row('weeks', W[2])) || {}).published, 'published'); assert.equal((await b.row('weeks', W[2])).pub.who['emp-avi'][0], '+');
  await publish(W[2]); assert.equal(await dana.page.getByText('זה כבר בקבוצה?').count(), 0); await shut(dana);
});
test('"sent" by mistake for someone who has no shifts any more can be taken back', async () => {
  await dana.app((hg, i) => hg.store.remove('assign', i), key(add(W[2], 1), 'morning', 'avi')); await dana.app((hg, w) => { hg.modules.schedule.openPersonal(hg.ctx, w); }, W[2]);
  await dana.page.locator('.send-card[data-emp="emp-avi"] .send-go').click(); assert.match(await say(dana), /ירד: \*שני/); await dana.page.click('.send-yes', { timeout: 4000 });
  await dana.page.locator('.toast', { hasText: 'סומן שנשלח לאבי' }).locator('.toast-act').click(); await dana.page.locator('.send-card[data-emp="emp-avi"] .send-go').waitFor(); await shut(dana);
});
test('called off after somebody took it: the way to tell them is right there', async () => {
  await open(yossi, 1); await yossi.page.getByText('לבטל את הבקשה').click(); await yossi.page.getByText('לספר למאיה').click(); assert.match(await say(yossi), /המשמרת נשארת אצלי/); await until(async () => (await b.row('swaps', 'sw-taken')).status === 'cancelled', 'called off'); await shut(yossi);
});
test('approved: she counts as told only after "yes, sent"; whoever gives back can tell', async () => {
  const told = async () => (await b.row('weeks', W[3]))['told_emp-maya'] || '';
  await b.server.seed([swap('sw-2', add(W[3], 3), 'morning', 'yossi', 'maya', 'taken')]); await Promise.all([dana.sync(), maya.sync()]); await dana.go('schedule/swaps');
  await dana.page.locator('.sch-swap .btn', { hasText: 'אישור' }).first().click(); await dana.page.locator('.modal .btn', { hasText: 'לספר למאיה' }).click(); await dana.page.getByText('נשלח למאיה?').waitFor(); await dana.sync(); assert.equal(await told(), '');
  await dana.page.locator('.mn-sent .btn', { hasText: 'כן' }).click(); await until(told, 'told'); assert.equal(await dana.page.locator('.mn-sent').count(), 0); await shut(dana);
  await b.server.seed([shift(add(W[3], 5), 'morning', 'yossi'), swap('sw-3', add(W[3], 5), 'morning', 'yossi', 'maya', 'taken')]); await maya.sync(); await open(maya, 5); await maya.page.getByText('בעצם לא מסתדר לי').click(); await maya.page.getByText('לספר ליוסי').click(); assert.match(await say(maya), /בסוף לא מסתדר לי לקחת/); await shut(maya);
});
test('a swap that was undone later does not claim the shift moved', async () => {
  await yossi.go('home'); await yossi.page.locator('.mn-swaps', { hasText: 'המשמרת שוב שלך' }).waitFor(); await maya.go('home'); await maya.page.locator('.mn-swaps', { hasText: 'המשמרת כבר לא אצלך' }).waitFor();
});
test('a week that went back to a draft: its requests are out of sight, and whoever knew their shifts reads why', async () => {
  await maya.app((hg, w) => { hg.store.put('avail', { id: w + '_emp-maya', weekStart: w, empId: 'emp-maya', note: '' }); }, W[3]);
  await dana.app((hg, w) => hg.store.update('weeks', w, { published: false }), W[3]); await dana.sync(); await Promise.all([maya.sync(), yossi.sync()]);
  await maya.go('schedule/week/' + W[3]); await maya.page.getByText('הסידור חזר לעריכה').waitFor(); await yossi.go('schedule/swaps'); await nap(200); assert.equal(await yossi.page.locator('.sch-swap:not(.compact)').count(), 0);
});
test('no errors along the way', () => assert.deepEqual(b.problems, []));
