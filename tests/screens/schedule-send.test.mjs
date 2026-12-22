// Everyone gets their own shifts on WhatsApp, and changing the kinds of shifts.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bakery, until } from '../harness.mjs';

const pad = n => String(n).padStart(2, '0');
const add = (iso, n) => { const [y, m, d] = iso.split('-').map(Number), x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const [y0, m0, d0] = today.split('-').map(Number);
const W = add(today, 7 - new Date(y0, m0 - 1, d0).getDay()), LAST = add(W, -14); // next week, and the one before this
const shift = (date, type, emp) => ({ col: 'assign', id: `${date}_sht-${type}_emp-${emp}`, data: { date, shiftId: 'sht-' + type, empId: 'emp-' + emp } });
let b, dana;
before(async () => {
  b = await bakery({ rows: [
    { col: 'employees', id: 'emp-avi', data: { name: 'אבי כהן', role: 'staff', active: true, jobs: [], phone: '050-1112233' } },
    { col: 'employees', id: 'emp-noa', data: { name: 'נועה', role: 'staff', active: true, jobs: [], phone: '' } },
    { col: 'employees', id: 'emp-tal', data: { name: 'טל', role: 'staff', active: true, jobs: [], phone: '050-9998877' } },
    shift(add(W, 1), 'morning', 'avi'), shift(add(W, 3), 'night', 'avi'), shift(add(W, 1), 'evening', 'noa'), shift(add(W, 2), 'morning', 'dana'),
    shift(add(LAST, 1), 'morning', 'avi'), shift(add(LAST, 2), 'morning', 'avi'), { col: 'weeks', id: LAST, data: { published: true, note: '' } },
  ] });
  dana = await b.phone('dana', { reducedMotion: 'reduce' });
});
after(() => b.close());
const nextWeek = async () => { await dana.go('schedule'); const t = dana.page.locator('.sch-today-chip'); if (await t.count()) await t.click(); await dana.page.click('.sch-arrow[aria-label="שבוע הבא"]'); };
const person = id => dana.page.locator(`.sch-each-p[data-emp="emp-${id}"]`);
const last = async () => decodeURIComponent((await dana.opened()).pop());
const week = () => b.row('weeks', W);
const done = async () => { await dana.page.locator('.modal-actions .btn.primary').last().click(); await dana.page.waitForSelector('.modal-back', { state: 'detached' }); };

test('from publishing to a message each: only their own shifts, a missing number is asked for, the list remembers', async () => {
  await nextWeek(); await dana.page.click('text=פרסום הסידור'); await dana.page.fill('.sch-pub textarea', 'מתחילים בזמן'); await dana.page.click('text=לשלוח לכל אחד את המשמרות שלו');
  await person('avi').waitFor(); assert.equal(await dana.page.locator('.sch-each-p').count(), 2, 'avi and noa; not me, and nobody without shifts');
  assert.ok(!(await until(week, 'the note')).published, 'still a draft until the first one goes out');
  await person('avi').locator('.sch-each-who').click(); assert.match(await person('avi').innerText(), /22:00-03:00/);
  await person('avi').getByText('שליחה', { exact: true }).click(); const m = await last();
  assert.match(m, /wa\.me\/972501112233/); assert.match(m, /היי אבי/); assert.match(m, /בוקר 06:00-14:00/); assert.match(m, /לילה 22:00-03:00/); assert.match(m, /2 משמרות · 13 שעות/); assert.match(m, /מתחילים בזמן/); assert.ok(!/נועה|דנה/.test(m));
  await until(async () => { const w = await week(); return w.published && w['told_emp-avi']; }, 'published and remembered'); await person('avi').getByText('✓ נשלח').waitFor();
  await person('noa').getByText('+ טלפון').click(); await person('noa').locator('input').fill('052-444556'); await person('noa').getByText('שמירה ושליחה').click(); await dana.page.locator('.toast', { hasText: 'לא נראה שלם' }).waitFor();
  await person('noa').locator('input').fill('052-4445566'); await person('noa').getByText('שמירה ושליחה').click(); assert.match(await last(), /wa\.me\/972524445566[\s\S]*משמרת אחת · 8 שעות/);
  await dana.page.waitForSelector('text=כולם קיבלו'); await until(async () => (await b.row('employees', 'emp-noa')).phone === '052-4445566', 'the number'); await done();
  await dana.page.waitForSelector('text=פורסם'); assert.equal(await dana.page.locator('.sch-banner.warn').count(), 0);
});
test('a change: whoever it touches comes first and hears that it is a change; also someone who has no shifts any more', async () => {
  await dana.app((hg, [w, d2]) => { hg.store.remove('assign', `${d2}_sht-evening_emp-noa`); hg.store.put('assign', { id: `${w}_sht-morning_emp-tal`, date: w, shiftId: 'sht-morning', empId: 'emp-tal' }); }, [W, add(W, 1)]);
  await nextWeek(); await dana.page.locator('.sch-banner.warn').waitFor(); await dana.page.click('.sch-more'); await dana.page.click('text=לשלוח לכל אחד את המשמרות שלו');
  assert.deepEqual(await dana.page.locator('.sch-each-p').evaluateAll(l => l.map(x => x.dataset.emp)), ['emp-tal', 'emp-noa', 'emp-avi']);
  await person('noa').getByText('שליחה', { exact: true }).click(); assert.match(await last(), /עדכון בסידור שלך[\s\S]*אין לך משמרות/); await person('noa').waitFor({ state: 'detached' });
  await person('tal').getByText('שליחה', { exact: true }).click(); assert.match(await last(), /עדכון בסידור שלך\*[\s\S]*היי טל/); await dana.page.waitForSelector('text=כולם קיבלו'); await done();
  await dana.page.locator('.sch-banner.warn').waitFor({ state: 'detached' });
});
const later = () => dana.page.locator('.modal-actions').getByText('אחר כך').click(); // "tell them now?"
test('new hours for a kind of shift: from here on. Past weeks keep theirs, and whoever was told hears again', async () => {
  const hours = () => dana.app((hg, d) => hg.modules.schedule.shiftsOn(hg.ctx, d).find(x => x.shift.id === 'sht-morning').shift.start, add(LAST, 1));
  await nextWeek(); await dana.page.click('.sch-more'); await dana.page.click('text=סוגי המשמרות והשעות'); const box = dana.page.locator('.sch-type', { hasText: 'בוקר' }); await box.getByText('עריכה').click();
  await dana.page.click('.kinds-more summary'); await dana.page.fill('#f_name', 'פתיחה'); await dana.page.fill('#f_start', '05:00'); await dana.page.fill('#f_end', '15:00'); await dana.page.locator('.modal-actions .primary').click(); await later();
  const t = await until(async () => { const x = await b.row('shiftTypes', 'sht-morning'); return x.start === '05:00' && x; }, 'the new hours'); assert.equal(t.name, 'פתיחה'); assert.equal(t.was.length, 1); assert.equal(t.was[0].start, '06:00'); assert.equal(await hours(), '06:00');
  await dana.page.locator('.sch-type', { hasText: 'פתיחה' }).getByText('עריכה').click(); await dana.page.fill('#f_start', '05:30'); await dana.page.locator('.modal-actions .primary').click(); await later();
  await until(async () => (await b.row('shiftTypes', 'sht-morning')).start === '05:30', 'corrected'); assert.equal((await b.row('shiftTypes', 'sht-morning')).was.length, 1); assert.equal(await hours(), '06:00');
  await dana.go('schedule/hours'); await dana.page.click('.sch-arrow[aria-label="שבוע קודם"]'); assert.match(await dana.page.locator('.sch-h-li', { hasText: 'אבי' }).innerText(), /16/, 'two shifts of eight hours, as they were');
  await nextWeek(); await dana.page.locator('.sch-banner.warn').waitFor(); await dana.page.click('.sch-more'); await dana.page.click('text=לשלוח לכל אחד את המשמרות שלו'); await person('avi').getByText('השתנה מאז').waitFor();
  await person('avi').getByText('שליחה', { exact: true }).click(); assert.match(await last(), /פתיחה 05:30-15:00/); await done();
});
test('from a shift straight to its hours', async () => {
  await nextWeek(); await dana.page.locator('.sch-shift', { hasText: 'ערב' }).first().click(); await dana.page.click('text=שעות ופרטים של ערב'); await dana.page.waitForSelector('.sch-type-form'); assert.equal(await dana.page.inputValue('#f_start'), '14:00'); await dana.page.locator('.modal-head .icon-btn').last().click();
});
test('a narrow phone: nothing wider than the screen', async () => {
  const x = await b.phone('dana', { width: 360, height: 740, reducedMotion: 'reduce' }); await x.go('schedule'); await x.page.click('.sch-arrow[aria-label="שבוע הבא"]'); await x.page.click('.sch-more'); await x.page.click('text=לשלוח לכל אחד'); await x.page.waitForSelector('.sch-each-p');
  assert.ok(await x.page.evaluate(() => { const m = document.querySelector('.modal-body'); return m.scrollWidth <= m.clientWidth && document.documentElement.scrollWidth <= innerWidth; })); await x.close();
});
test('no errors along the way', () => assert.deepEqual(b.problems, []));
