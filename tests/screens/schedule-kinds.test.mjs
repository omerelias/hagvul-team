// The kinds of shifts: the day as a picture, the form, and whoever was told other hours.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bakery, nap, until } from '../harness.mjs';

const pad = n => String(n).padStart(2, '0');
const add = (iso, n) => { const [y, m, d] = iso.split('-').map(Number), x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const [y0, m0, d0] = today.split('-').map(Number);
const W = [0, 1, 2].map(n => add(today, 7 * n - new Date(y0, m0 - 1, d0).getDay()));
const shift = (date, type, emp) => ({ col: 'assign', id: `${date}_sht-${type}_emp-${emp}`, data: { date, shiftId: 'sht-' + type, empId: 'emp-' + emp } });
const person = (id, name, role = 'staff') => ({ col: 'employees', id: 'emp-' + id, data: { name, role, active: true, jobs: [], phone: '050-1112233' } });
const kindOf = (id, data) => ({ col: 'shiftTypes', id: 'sht-' + id, data: { color: '#b07a2a', need: [2, 2, 2, 2, 2, 2, 0], jobs: [], ...data } });

let b, dana, rami;
before(async () => {
  b = await bakery({ rows: [person('avi', 'אבי'), person('noa', 'נועה'), person('rami', 'רמי', 'manager'),
    kindOf('morning', { name: 'בוקר', start: '06:00', end: '13:00', order: 1 }), kindOf('evening', { name: 'ערב', start: '14:00', end: '22:00', order: 2, h5: '12:00-20:00' }), kindOf('night', { name: 'לילה', start: '22:00', end: '03:00', order: 3 }),
    // next week is out: avi was told, noa only sees it in the app
    shift(add(W[1], 1), 'morning', 'avi'), shift(add(W[1], 2), 'morning', 'noa'), shift(add(W[2], 1), 'evening', 'noa'),
    { col: 'weeks', id: W[1], data: { published: true, note: '', pub: { at: '2026-01-01T00:00:00.000Z', note: '', who: { 'emp-avi': '+1sht-morning@06:00-13:00', 'emp-noa': '2sht-morning@06:00-13:00' } } } },
  ] });
  [dana, rami] = await Promise.all([b.phone('dana', { reducedMotion: 'reduce' }), b.phone('rami', { reducedMotion: 'reduce' })]);
});
after(() => b.close());

const kind = id => b.row('shiftTypes', 'sht-' + id);
const row = id => dana.page.locator(`.kinds-row[data-kind="sht-${id}"]`);
const day = n => dana.page.locator('.kinds-day-card .kinds-day').nth(n).click();
const notes = () => dana.text('.kinds-day-card .kinds-notes');
const form = async id => { await dana.go('schedule/types'); await row(id).click(); await dana.page.waitForSelector('.kinds-form'); };
const f = sel => dana.page.locator('.kinds-form ' + sel);
const press = async (label, n = 1) => { for (let i = 0; i < n; i++) await f(`[aria-label="${label}"]`).first().click(); };
const save = () => dana.page.locator('.modal-actions .primary').last().click();
const shut = () => dana.page.waitForSelector('.modal-back', { state: 'detached' });

test('the day in one picture: who is missing when, and what overlaps', async () => {
  await dana.go('schedule/types'); await day(1);
  assert.equal(await dana.page.locator('.kinds-day-card .kinds-part.gap').count(), 1); assert.match(await notes(), /13:00-14:00 בלי אף אחד/);
  // earlier is on the right, and the hours stand under their seams
  const x = await dana.page.evaluate(() => { const at = t => [...document.querySelectorAll('.kinds-day-card .kinds-tick')].find(e => e.textContent === t).getBoundingClientRect(), g = document.querySelector('.kinds-day-card .gap').getBoundingClientRect(), t = at('13:00'); return { first: at('06:00').left, last: at('03:00').left, off: Math.abs((t.left + t.right) / 2 - g.right) }; });
  assert.ok(x.first > x.last); assert.ok(x.off < 3, `13:00 is ${x.off}px from its seam`);
  await day(5); assert.equal(await dana.page.locator('.kinds-day-card .kinds-part.gap').count(), 1); assert.match(await notes(), /20:00-22:00 בלי אף אחד[\s\S]*חפיפה של שעה בין בוקר לערב/);
  await day(6); assert.match(await dana.text('.kinds-day-card'), /בשבת לא צריך אף אחד/);
});
test('a gap that is there on one day only is closed on that day; and undone', async () => {
  await day(5); await dana.page.click('text=להאריך את ערב בשישי עד 22:00'); await until(async () => (await kind('evening')).h5 === '12:00-22:00', 'friday'); assert.equal((await kind('evening')).end, '22:00');
  await dana.page.locator('.toast-act', { hasText: 'ביטול' }).click(); await until(async () => (await kind('evening')).h5 === '12:00-20:00', 'as it was');
});
test('a gap on most days is closed with one tap; whoever was told other hours can be told right there', async () => {
  await day(1); await dana.page.click('text=להאריך את בוקר עד 14:00');
  assert.match(await dana.text('.confirm-text'), /2 שיבוצים עוברים לשעות החדשות · אדם אחד כבר קיבל הודעה/); await save();
  await until(async () => (await kind('morning')).end === '14:00', 'the new end'); assert.equal((await kind('morning')).h5, '06:00-13:00', 'friday had no gap'); await dana.page.waitForSelector('.kinds-tell'); const t = await dana.text('.kinds-tell'); assert.match(t, /אבי/); assert.doesNotMatch(t, /נועה/);
  await dana.page.locator('.modal-actions .primary', { hasText: 'לעדכן' }).click(); await dana.page.waitForSelector('.send-card[data-emp="emp-avi"]'); await dana.page.locator('.modal-actions .btn').last().click(); await shut();
  await day(1); assert.match(await notes(), /אין שעות ריקות/);
});
test('the form: half an hour with a tap, other hours on friday, more people on one day, from next week', async () => {
  await form('evening'); assert.match(await row('evening').innerText(), /14:00-22:00 · שישי 12:00-20:00/);
  await press('סיום חצי שעה מאוחר יותר', 5); assert.equal(await dana.page.inputValue('#f_end'), '00:30'); assert.match(await f('.kinds-pair').first().innerText(), /10\.5\s*שעות[\s\S]*למחרת/);
  await press('סיום חצי שעה מוקדם יותר', 3); assert.equal(await dana.page.inputValue('#f_end'), '23:00'); assert.match(await dana.text('.kinds-says'), /חפיפה של שעה בין ערב ללילה/);
  await f('.kinds-day[aria-label^="יום שישי"]').first().click(); assert.match(await dana.text('.kinds-pic'), /יום שישי/); await f('.kinds-open').getByText('כמו בשאר הימים').click();
  await f('.kinds-day[aria-label^="יום חמישי"]').first().click(); await press('התחלה ביום חמישי חצי שעה מוקדם יותר', 2);
  await f('.kinds-every [aria-label="עוד"]').first().click(); await f('[aria-label^="יום רביעי, צריך"]').click(); await f('.kinds-open .kinds-every [aria-label="עוד"]').click();
  await f('.kinds-opt', ).filter({ hasText: 'מהשבוע הבא' }).click(); await save();
  const t = await until(async () => { const x = await kind('evening'); return x.end === '23:00' && x; }, 'saved');
  assert.deepEqual([t.start, t.h4, t.h5], ['14:00', '13:00-23:00', '']); assert.deepEqual(t.need, [3, 3, 3, 4, 3, 3, 0]); assert.deepEqual([t.was.at(-1).until, t.was.at(-1).end, t.was.at(-1).h[5]], [add(W[1], -1), '22:00', '12:00-20:00']);
  await shut(); assert.match(await row('evening').innerText(), /צריך 3 · ברביעי 4 · בשבת אין[\s\S]*השעות האלה מ-/);
});
test('from one shift: only that day, and taking it back later', async () => {
  const d = add(W[2], 1), hours = x => dana.app((hg, a) => { const t = hg.modules.schedule.shiftsOn(hg.ctx, a).find(k => k.shift.id === 'sht-evening').shift; return `${t.start}-${t.end}`; }, x);
  await dana.go('schedule/week/' + W[2]); await dana.page.click('[data-view=day]'); await dana.page.locator('.sch-day').nth(1).click(); await dana.page.locator('.sch-shift', { hasText: 'ערב' }).click(); await dana.page.click('.ch-edit');
  await dana.page.waitForSelector('.kinds-form'); assert.equal(await f('.kinds-opt.on').first().innerText().then(t => t.split('\n')[0]), 'רק ביום הזה'); assert.equal(await f('.kinds-rest').isVisible(), false);
  await dana.page.fill('#f_end', '18:00'); await f('.kinds-impact').getByText('שיבוץ אחד עובר לשעות החדשות').waitFor(); assert.equal(await f('.kinds-when').count(), 0); await save();
  await until(async () => (await kind('evening'))['on_' + d] === '14:00-18:00', 'that day'); assert.deepEqual([await hours(d), await hours(add(d, 1)), await hours(add(d, 7))], ['14:00-18:00', '14:00-23:00', '14:00-23:00']);
  await form('evening'); await f('.kinds-single').getByText('לבטל').click(); await save(); await until(async () => !(await kind('evening'))['on_' + d], 'taken back'); assert.equal(await hours(d), '14:00-23:00');
});
test('hours typed for one day go along when it turns out to be every week', async () => {
  await dana.go('schedule/week/' + W[2]); await dana.page.click('[data-view=day]'); await dana.page.locator('.sch-day').nth(2).click(); await dana.page.locator('.sch-shift', { hasText: 'לילה' }).click(); await dana.page.click('.ch-edit');
  await dana.page.fill('#f_start', '21:30'); await f('.kinds-opt').filter({ hasText: 'בכל שבוע' }).click(); assert.equal(await dana.page.inputValue('#f_start'), '21:30'); await save();
  const t = await until(async () => { const x = await kind('night'); return x.start === '21:30' && x; }, 'every week'); assert.ok(!Object.keys(t).some(k => k.startsWith('on_') && t[k])); await shut();
});
test('closing with changes asks, also with the phone\'s back button; nothing typed is lost', async () => {
  await form('night'); await dana.page.locator('.modal-head .icon-btn').click(); await shut(); // nothing changed: nothing to ask
  await form('night'); await f('.kinds-more summary').click(); await dana.page.fill('#f_name', 'לילה ארוך'); await dana.page.goBack();
  await dana.page.locator('.modal', { hasText: 'לא שמרת את השינויים' }).getByText('להמשיך לערוך').click(); await until(async () => await f('#f_name').count() === 1 && await dana.page.locator('.modal').count() === 1, 'the form again'); assert.equal(await dana.page.inputValue('#f_name'), 'לילה ארוך');
  await dana.page.locator('.modal-actions .ghost').click(); await dana.page.getByText('לצאת בלי לשמור').click(); await shut(); await nap(150); assert.equal((await kind('night')).name, 'לילה'); assert.match(dana.page.url(), /schedule\/types/);
});
test('a new kind from a ready idea stands in its place in the day; two of the same name are refused', async () => {
  await dana.go('schedule/types'); await dana.page.click('.kinds-new'); await save(); await dana.page.locator('.toast', { hasText: 'חסר שם' }).waitFor();
  assert.equal(await f('.kinds-ideas .chip', ).filter({ hasText: 'בוקר' }).count(), 0, 'there already'); await dana.page.fill('#f_name', 'בוקר'); await save(); await dana.page.locator('.toast', { hasText: 'כבר יש משמרת בשם בוקר' }).waitFor();
  await f('.kinds-ideas .chip').filter({ hasText: 'משלוחים' }).click(); assert.deepEqual([await dana.page.inputValue('#f_name'), await dana.page.inputValue('#f_start')], ['משלוחים', '07:00']); await save();
  const t = await until(async () => (await b.rows('shiftTypes')).find(x => x.name === 'משלוחים'), 'the new kind'); assert.deepEqual([t.start, t.end, t.emoji], ['07:00', '12:00', '🚚']);
  await until(async () => (await b.row('shiftTypes', t.id)).order === 2 && (await kind('night')).order === 4, 'the order of the day'); assert.deepEqual(await dana.page.locator('.kinds-name').allInnerTexts(), ['בוקר', 'משלוחים', 'ערב', 'לילה']);
});
test('a colleague saves something else meanwhile: both stay, and it shows in the open form', async () => {
  await form('morning'); await press('התחלה חצי שעה מוקדם יותר', 1);
  await rami.app(hg => hg.store.update('shiftTypes', 'sht-morning', { need: [5, 5, 5, 5, 5, 5, 0], end: '15:00' })); await until(async () => await dana.page.inputValue('#f_end') === '15:00', 'their end in my form');
  assert.match(await f('.kinds-every').first().innerText(), /5/); assert.equal(await dana.page.inputValue('#f_start'), '05:30'); await save();
  const t = await until(async () => { const x = await kind('morning'); return x.start === '05:30' && x; }, 'mine'); assert.deepEqual([t.end, t.need[0]], ['15:00', 5]); if (await dana.page.locator('.kinds-tell').count()) await dana.page.getByText('אחר כך').click(); await shut();
});
test('a kind that a colleague deleted meanwhile does not come back', async () => {
  await dana.app(hg => hg.store.put('shiftTypes', { id: 'sht-extra', name: 'תגבור', start: '10:00', end: '14:00', color: '#8a3b52', need: [1, 1, 1, 1, 1, 1, 1], jobs: [] })); await row('extra').waitFor(); await dana.sync(); await rami.sync();
  await form('extra'); await rami.app(hg => hg.store.remove('shiftTypes', 'sht-extra')); await until(() => dana.app(hg => !hg.store.get('shiftTypes', 'sht-extra')), 'gone here too');
  await press('סיום חצי שעה מאוחר יותר'); await save(); await dana.page.locator('.toast', { hasText: 'נמחקה בינתיים' }).waitFor(); await shut(); assert.equal(await kind('extra'), null);
});
test('is the team big enough, and the way to add people', async () => {
  const t = await dana.text('.kinds-team'), total = (await b.rows('shiftTypes')).reduce((s, x) => s + x.need.reduce((a, n) => a + n, 0), 0); assert.match(t, new RegExp(`הסידור צריך ${total} משמרות בשבוע, בערך ${Math.ceil(total / 6)} אנשים\\. בצוות יש 6\\.`));
  await dana.page.click('.kinds-team .btn'); await dana.page.waitForSelector('.modal'); await dana.page.locator('.modal-head .icon-btn').click(); await shut();
});
test('a narrow phone: nothing wider than the screen, everything big enough for a finger', async () => {
  const p = await b.phone('dana', { width: 360, height: 740, reducedMotion: 'reduce', colorScheme: 'dark' }); await p.go('schedule/types'); await p.page.waitForSelector('.kinds-row');
  const small = root => p.page.evaluate(r => [...document.querySelectorAll(r + ' button, ' + r + ' summary, ' + r + ' input')].filter(e => e.offsetParent).map(e => [e.textContent || e.id, e.offsetWidth, e.offsetHeight]).filter(([, w, h]) => h < 42 || w < 38), root);
  assert.ok(await p.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); assert.deepEqual(await small('.sch-tab-types'), []);
  await p.page.locator('.kinds-row').first().click(); await p.page.click('.kinds-more summary'); await p.page.locator('.kinds-form .kinds-day').nth(4).click(); await p.page.locator('.kinds-form .kinds-day').nth(11).click();
  assert.ok(await p.page.evaluate(() => { const m = document.querySelector('.modal-body'); return m.scrollWidth <= m.clientWidth; })); assert.deepEqual(await small('.kinds-form'), []); await p.close();
});
test('no errors along the way', () => assert.deepEqual(b.problems, []));
