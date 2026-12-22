// Who knows what about a published week: nobody whose shifts changed is forgotten, and nobody is bothered for nothing.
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
const oldMark = ids => { let x = 0; for (const c of ids.sort().join()) x = (x * 31 + c.charCodeAt(0)) >>> 0; return `${ids.length}-${x.toString(36)}`; }; // how the app wrote it before
let b, dana, rami;
before(async () => {
  b = await bakery({ rows: [person('avi', 'אבי'), person('noa', 'נועה', 'staff', ''), person('rami', 'רמי', 'manager'),
    shift(add(W[1], 1), 'morning', 'avi'), shift(add(W[1], 1), 'evening', 'noa'), shift(add(W[1], 2), 'morning', 'dana'),
    shift(add(W[2], 1), 'morning', 'avi'), { col: 'weeks', id: W[2], data: { published: true, publishedAt: '2026-01-01T08:00:00.000Z', sent: oldMark([key(add(W[2], 1), 'morning', 'avi')]), note: '' } },
    shift(add(W[3], 1), 'morning', 'avi'),
    shift(add(LAST, 1), 'morning', 'maya'), shift(add(LAST, 2), 'evening', 'avi'), { col: 'weeks', id: LAST, data: { published: true, note: '' } },
    { col: 'swaps', id: 'sw-old', data: { assignId: key(add(LAST, 1), 'morning', 'yossi'), date: add(LAST, 1), shiftId: 'sht-morning', fromEmp: 'emp-yossi', toEmp: 'emp-maya', status: 'approved', approvedAt: new Date().toISOString(), createdAt: new Date().toISOString(), note: '' } },
  ] });
  [dana, rami] = await Promise.all([b.phone('dana', { reducedMotion: 'reduce' }), b.phone('rami', { reducedMotion: 'reduce' })]);
});
after(() => b.close());
const goWeek = async (p, n) => { await p.go('schedule'); const t = p.page.locator('.sch-today-chip'); if (await t.count()) await t.click(); for (let i = 0; i < Math.abs(n); i++) await p.page.click(`.sch-arrow[aria-label="${n > 0 ? 'שבוע הבא' : 'שבוע קודם'}"]`); };
const list = async (p, n) => { await goWeek(p, n); await p.page.click('.sch-more'); await p.page.click('text=לשלוח לכל אחד את המשמרות שלו'); await p.page.waitForSelector('.sch-each'); };
const row = (p, id) => p.page.locator(`.sch-each-p[data-emp="emp-${id}"]`);
const send = async (p, id) => { await row(p, id).getByText('שליחה', { exact: true }).click(); return decodeURIComponent((await p.opened()).pop()); };
const done = async p => { await p.page.locator('.modal-actions .btn.primary').last().click(); await p.page.waitForSelector('.modal-back', { state: 'detached' }); };
const banner = p => p.page.locator('.sch-banner.warn', { hasText: 'היו שינויים' });
const settled = p => until(async () => !(await p.app(hg => hg.store.pending)), 'everything sent');
const both = async () => { await settled(dana); await settled(rami); await dana.sync(); await rami.sync(); };

test('published by the app as it was before: no false alarm, a real change is still noticed', async () => {
  await goWeek(dana, 2); await dana.page.waitForSelector('text=פורסם'); await nap(150); assert.equal(await banner(dana).count(), 0);
  await dana.app((hg, d) => hg.store.put('assign', { id: `${d}_sht-morning_emp-maya`, date: d, shiftId: 'sht-morning', empId: 'emp-maya' }), add(W[2], 2)); await banner(dana).waitFor();
});
test('told in the group, then taken off: is on the list, and the notice stays until told', async () => {
  await goWeek(dana, 1); await dana.page.click('text=פרסום הסידור'); await dana.page.click('[data-how=group]'); await dana.page.click('text=לשלוח כטקסט'); await dana.page.click('text=נשלח ✓'); await until(async () => (await b.row('weeks', W[1]) || {}).published, 'published');
  await dana.app((hg, id) => hg.store.remove('assign', id), key(add(W[1], 1), 'evening', 'noa')); await banner(dana).waitFor();
  await list(dana, 1); await send(dana, 'avi'); await row(dana, 'noa').getByText('ירד/ה מהסידור').waitFor(); assert.equal(await dana.page.locator('text=כולם קיבלו').count(), 0); await done(dana); assert.equal(await banner(dana).count(), 1);
});
test('a number half typed is not lost to a redraw, and a missing digit is noticed', async () => {
  await list(dana, 1); await row(dana, 'noa').getByText('+ טלפון').click(); const inp = row(dana, 'noa').locator('input'); await inp.fill('052-444556');
  await rami.app((hg, d) => hg.store.put('assign', { id: `${d}_sht-night_emp-rami`, date: d, shiftId: 'sht-night', empId: 'emp-rami' }), add(W[1], 4)); await until(() => dana.app((hg, id) => !!hg.store.get('assign', id), key(add(W[1], 4), 'night', 'rami')), 'the change arrives');
  await row(dana, 'avi').locator('.sch-each-who').click(); await nap(350); assert.equal(await inp.inputValue(), '052-444556');
  await row(dana, 'noa').getByText('שמירה ושליחה').click(); await dana.page.locator('.toast', { hasText: 'לא נראה שלם' }).waitFor(); await inp.fill('052-4445566'); await row(dana, 'noa').getByText('שמירה ושליחה').click();
  assert.match(decodeURIComponent((await dana.opened()).pop()), /972524445566[\s\S]*אין לך משמרות/); await row(dana, 'noa').waitFor({ state: 'detached' });
  await row(dana, 'avi').getByText('050-1112233').click(); await row(dana, 'avi').locator('input').fill('050-7778899'); await row(dana, 'avi').getByText('שמירה ושליחה').click(); await until(async () => (await b.row('employees', 'emp-avi')).phone === '050-7778899', 'the corrected number'); await done(dana);
});
test('two managers share the sending: when the last one is told, the notice is gone on both phones', async () => {
  await both(); await goWeek(dana, 1); await banner(dana).waitFor(); // rami's own new shift
  await dana.app((hg, d) => { for (const e of ['avi', 'maya']) hg.store.put('assign', { id: `${d}_sht-evening_emp-${e}`, date: d, shiftId: 'sht-evening', empId: 'emp-' + e }); hg.store.update('employees', 'emp-maya', { phone: '050-3334455' }); }, add(W[1], 5)); await both();
  await list(dana, 1); await send(dana, 'avi'); await done(dana); await both();
  await list(rami, 1); await row(rami, 'avi').getByText('✓ נשלח').waitFor(); await send(rami, 'maya'); await done(rami); await both();
  await goWeek(rami, 1); await goWeek(dana, 1); await nap(200); assert.deepEqual([await banner(dana).count(), await banner(rami).count()], [0, 0]);
});
test('my own shift changed: the notice goes once I have seen that nobody else is waiting', async () => {
  await list(dana, 1); if (await row(dana, 'rami').getByText('שליחה', { exact: true }).count()) await send(dana, 'rami'); await dana.page.waitForSelector('text=כולם קיבלו'); await done(dana);
  await dana.app((hg, d) => hg.store.put('assign', { id: `${d}_sht-morning_emp-dana`, date: d, shiftId: 'sht-morning', empId: 'emp-dana' }), add(W[1], 6)); await banner(dana).waitFor();
  await list(dana, 1); await dana.page.waitForSelector('text=כולם קיבלו'); await done(dana); await banner(dana).waitFor({ state: 'detached' });
});
test('a new note is worth a message; renaming a kind of shift is not', async () => {
  await dana.app(hg => hg.store.update('shiftTypes', 'sht-evening', { name: 'אחר הצהריים' })); await list(dana, 1); await dana.page.waitForSelector('text=כולם קיבלו'); await done(dana);
  await goWeek(dana, 1); await dana.page.click('text=שליחה בווצאפ'); await dana.page.fill('.sch-pub textarea', 'סוגרים מוקדם'); await dana.page.click('text=המשך לשליחה');
  await row(dana, 'avi').getByText('ההערה חדשה').waitFor(); assert.match(await send(dana, 'avi'), /סוגרים מוקדם/); await row(dana, 'avi').getByText('✓ נשלח').waitFor(); await done(dana);
});
test('taken back to a draft, changed, and one person told: the others are still waiting', async () => {
  await goWeek(dana, 1); await dana.page.click('.sch-more'); await dana.page.click('text=ביטול הפרסום'); await dana.page.waitForSelector('text=פרסום הסידור');
  await dana.app((hg, d) => { for (const e of ['avi', 'maya']) hg.store.put('assign', { id: `${d}_sht-night_emp-${e}`, date: d, shiftId: 'sht-night', empId: 'emp-' + e }); }, add(W[1], 0));
  await list(dana, 1); await send(dana, 'avi'); await row(dana, 'maya').getByText('השתנה מאז').waitFor(); await done(dana); assert.equal(await banner(dana).count(), 1);
});
test('a note written without reception does not take back what a colleague published', async () => {
  await both(); await rami.online(false);
  await goWeek(dana, 3); await dana.page.click('text=פרסום הסידור'); await dana.page.click('[data-how=app]'); await dana.page.click('.modal-actions .btn.primary'); await until(async () => (await b.row('weeks', W[3]) || {}).published, 'published');
  await goWeek(rami, 3); await rami.page.click('text=פרסום הסידור'); await rami.page.fill('.sch-pub textarea', 'מביאים סינר'); await rami.page.click('text=המשך לשליחה'); await done(rami); await rami.online(true);
  const w = await until(async () => { const x = await b.row('weeks', W[3]); return x.note === 'מביאים סינר' && x; }, 'the note', 15000); assert.equal(w.published, true);
});
test('two managers in the same form: each changes only what they touched', async () => {
  await dana.go('schedule/types'); await dana.page.locator('.sch-type', { hasText: 'בוקר' }).getByText('עריכה').click();
  await rami.app(hg => hg.store.update('shiftTypes', 'sht-morning', { need: [9, 9, 9, 9, 9, 9, 9] })); await until(() => dana.app(hg => hg.store.get('shiftTypes', 'sht-morning').need[0] === 9), 'the other change');
  await dana.page.fill('#f_start', '05:00'); await dana.page.fill('#f_end', '15:00'); await dana.page.locator('.modal-actions .primary').click();
  const t = await until(async () => { const x = await b.row('shiftTypes', 'sht-morning'); return x.start === '05:00' && x; }, 'the hours'); assert.equal(t.need[0], 9); assert.equal(t.was.length, 1);
});
test('past weeks show the hours they had: in the table, on the shift, in the swaps', async () => {
  const maya = await b.phone('maya', { reducedMotion: 'reduce' }); await goWeek(maya, -1); await maya.page.click('text=כל השבוע'); assert.match(await maya.page.locator('.sch-gst').first().innerText(), /06:00–14:00/);
  await maya.page.locator('.sch-grid tbody tr').first().locator('td').nth(1).click(); assert.match(await maya.page.locator('.sch-sheet').innerText(), /06:00–14:00[\s\S]*8 שע/); await maya.close();
  await dana.go('schedule/swaps'); await dana.page.click('.sch-hist summary'); assert.match(await dana.page.locator('.sch-swap', { hasText: 'יוסי' }).first().innerText(), /06:00–14:00/);
});
test('deleting a kind of shift changes nothing for weeks that were', async () => {
  await settled(dana);
  await dana.app(hg => hg.store.remove('shiftTypes', 'sht-evening')); await goWeek(dana, -1); await nap(200); assert.equal(await banner(dana).count(), 0);
});
test('taken off, told, and put back: that is news again', async () => {
  const id = key(add(W[4], 1), 'morning', 'avi'), put = () => dana.app((hg, [i, d]) => hg.store.put('assign', { id: i, date: d, shiftId: 'sht-morning', empId: 'emp-avi' }), [id, add(W[4], 1)]);
  await put(); await goWeek(dana, 4); await dana.page.click('text=פרסום הסידור'); await dana.page.click('[data-how=app]'); await dana.page.click('.modal-actions .btn.primary'); await until(async () => (await b.row('weeks', W[4]) || {}).published, 'published');
  await dana.app((hg, i) => hg.store.remove('assign', i), id); await list(dana, 4); assert.match(await send(dana, 'avi'), /אין לך משמרות/); await done(dana); await banner(dana).waitFor({ state: 'detached' });
  await put(); await banner(dana).waitFor(); await list(dana, 4); await row(dana, 'avi').getByText('השתנה מאז').waitFor(); await done(dana);
});
test('a slip in the hours, corrected at once, does not stick to today', async () => {
  await dana.app((hg, d) => { hg.store.put('shiftTypes', { id: 'sht-late', name: 'מאוחרת', start: '23:58', end: '03:00', color: '#4e5a8a', need: [1, 1, 1, 1, 1, 1, 1], jobs: [], order: 9 }); hg.store.put('assign', { id: `${d}_sht-late_emp-yossi`, date: d, shiftId: 'sht-late', empId: 'emp-yossi' }); }, today);
  const set = async v => { await dana.go('schedule/types'); await dana.page.locator('.sch-type', { hasText: 'מאוחרת' }).getByText('עריכה').click(); await dana.page.fill('#f_start', v); await dana.page.locator('.modal-actions .primary').click(); await until(async () => (await b.row('shiftTypes', 'sht-late')).start === v, v); await dana.page.waitForSelector('.modal-back', { state: 'detached' }); };
  await set('00:00'); await set('23:58');
  assert.equal(await dana.app((hg, d) => hg.modules.schedule.shiftsOn(hg.ctx, d).find(x => x.shift.id === 'sht-late').shift.start, today), '23:58');
});
test('no errors along the way', () => assert.deepEqual(b.problems, []));
