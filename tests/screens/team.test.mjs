// The manager's way from an empty team to a week that was sent: the start card, adding several people at once,
// the automatic scheduler's sheet, and the one next step on the home screen.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bakery, until, nap } from '../harness.mjs';

const pad = n => String(n).padStart(2, '0');
const add = (iso, n) => { const [y, m, d] = iso.split('-').map(Number), x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const [y0, m0, d0] = today.split('-').map(Number);
const CUR = add(today, -new Date(y0, m0 - 1, d0).getDay()), W = add(CUR, 7); // this week, and the next one
const still = { reducedMotion: 'reduce' };
let b, dana;
before(async () => {
  // three managers, nobody else, no phones but one
  b = await bakery({ rows: [{ col: 'employees', id: 'emp-yossi', data: { name: 'גיל', role: 'manager', active: true, jobs: [], phone: '' } }, { col: 'employees', id: 'emp-maya', data: { name: 'שירה', role: 'manager', active: true, jobs: [], phone: '052-0000001' } }] });
  dana = await b.phone('dana', still);
});
after(() => b.close());
const p = () => dana.page;
const step = n => p().locator('.tm-step').nth(n);
const box = (row, i) => p().locator('.tm-rows .tm-row').nth(row).locator('input').nth(i);
const team = () => b.rows('employees');
const byName = async n => (await team()).find(e => e.name === n);
const cap = id => p().locator(`.tm-cap[data-emp="${id}"]`);
const gone = () => p().waitForSelector('.modal-back', { state: 'detached' });
const inWeek = async ws => (await b.rows('assign')).filter(a => a.date >= ws && a.date <= add(ws, 6));

test('the first days: four lines that tick themselves, only the next one has a filled button, and no alarms', async () => {
  await p().waitForSelector('.tm-start'); assert.match(await step(1).innerText(), /יש 3 מנהלים, 0 עובדים/); assert.match(await step(2).innerText(), /חסרים 2/);
  assert.ok(await step(0).evaluate(e => e.classList.contains('done')), 'the kinds of shifts are there'); assert.equal(await p().locator('.tm-start .btn').count(), 1); assert.equal(await p().locator('.tm-next').count(), 0);
});
test('several people in one go: typed, pasted, completed; what is wrong is pointed out while typing', async () => {
  await p().click('.tm-step.next .btn'); await p().locator('[aria-label="הטלפון של גיל"]').fill('+972 54-555-6677');
  await box(0, 0).fill('אבי'); await box(0, 0).press('Enter'); await p().keyboard.type('050-111223'); await p().keyboard.press('Enter'); await p().keyboard.type('שירה');
  await p().getByText('המספר לא נראה שלם').waitFor(); await p().getByText('כבר בצוות', { exact: true }).waitFor();
  await box(0, 1).fill('0501112233'); assert.equal(await p().locator('.tm-rows .tm-row').count(), 3, 'an empty row is always waiting');
  await p().click('text=הדבקת רשימה'); await p().fill('.tm-paste textarea', 'הצוות:\n\u200f1. נועה לוי 052-4445566\n\u202a+972\u00a050-999-8877\u202c, טל\nרון\nמיכל\nליאור\n054-0000003\nאבי 050-1112233\n053-1231231');
  assert.deepEqual(await p().locator('.tm-p').evaluateAll(l => l.map(x => x.querySelector('b').textContent + (x.classList.contains('in') ? '+' : ''))), ['נועה לוי+', 'טל+', 'רון+', 'מיכל+', 'ליאור+', 'אבי', 'בלי שם']);
  // closed by accident: nothing is lost
  await p().locator('.modal-head .icon-btn').click(); await gone(); await p().click('.tm-step.next .btn'); assert.equal(await box(0, 0).inputValue(), 'אבי');
  await p().click('.modal-actions .primary:has-text("להוסיף 6 אנשים")'); await p().waitForSelector('.tm-done:has-text("6 נוספו")'); assert.equal(await p().locator('.code-big').count(), 0, 'no link sheet for each of them');
  await until(async () => (await team()).length === 9, 'everyone on the server');
  const avi = await byName('אבי'), tal = await byName('טל'), lior = await byName('ליאור'); assert.deepEqual([avi.phone, avi.role, tal.phone, lior.phone, (await byName('גיל')).phone], ['050-1112233', 'staff', '050-9998877', '054-0000003', '054-5556677']);
  await p().click('.modal-actions .ghost'); await gone(); assert.match(await step(1).innerText(), /6 עובדים/); assert.match(await step(2).innerText(), /חסרים 3/); assert.ok(await step(2).evaluate(e => e.classList.contains('next')));
});
test('a phone that a colleague filled in meanwhile stays; a list pasted into a name field is understood', async () => {
  await p().click('.tm-step.next .btn'); await p().locator('[aria-label="הטלפון של רון"]').fill('050-0000009');
  const ron = (await byName('רון')).id; await b.server.sql("update public.hagvul_docs set data = data || '{\"phone\":\"050-7777777\"}', rev = nextval('public.hagvul_rev') where col = 'employees' and id = $1", [ron]); await dana.sync();
  assert.equal(await p().locator('[aria-label="הטלפון של רון"]').inputValue(), '050-0000009', 'what was typed is not taken away');
  await box(0, 0).evaluate(e => { const d = new DataTransfer(); d.setData('text', 'מיכל 053-7654321\nדנה 052-1111111'); e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); });
  await p().locator('.tm-p', { hasText: 'נשלים את הטלפון' }).first().waitFor(); await p().click('.modal-actions .primary'); await gone();
  await until(async () => (await byName('מיכל')).phone === '053-7654321' && (await byName('דנה')).phone === '052-1111111', 'the phones'); assert.equal((await byName('רון')).phone, '050-7777777');
  assert.ok(await step(3).evaluate(e => e.classList.contains('next')));
});
test('the settings tell the truth: who is in the app, a phone that is missing or short, the weekly maximum', async () => {
  await b.server.seed([{ col: 'employees', id: 'emp-old', data: { name: 'עידו', role: 'staff', active: true, jobs: [], phone: '', maxShifts: 0 } }]); await dana.sync(); await dana.go('settings');
  const row = n => p().locator('.set-person', { hasText: n }); await row('עידו').getByText('חסר טלפון').waitFor(); await row('עידו').getByText('עוד לא באפליקציה').waitFor(); assert.match(await row('עידו').innerText(), /לא בסידור/);
  await row('עידו').getByText('עריכה').click(); await p().getByText('ריק = עד 6').waitFor(); await p().fill('#f_phone', '050-12345'); await p().fill('#f_maxShifts', '2'); await p().locator('.set-bad', { hasText: 'לא נראה שלם' }).waitFor();
  await p().click('.modal-actions .primary'); await until(async () => (await b.row('employees', 'emp-old')).phone === '050-12345', 'saved all the same'); await row('עידו').getByText('הטלפון לא שלם').waitFor(); assert.match(await row('עידו').innerText(), /עד 2 משמרות/);
  await p().click('text=כמה אנשים בבת אחת'); await p().waitForSelector('.tm-add'); await p().locator('.modal-actions .ghost').click(); await gone();
  await dana.app(hg => hg.store.update('employees', 'emp-old', { active: false }));
});
test('the automatic scheduler: honest numbers first, a maximum for each person, notes to read, and undo', async () => {
  const noa = (await byName('נועה לוי')).id;
  await b.server.seed([{ col: 'avail', id: `${W}_${noa}`, data: { weekStart: W, empId: noa, marks: { [`${add(W, 1)}|sht-morning`]: 'no' }, note: 'ביום שני יש לי מבחן', submittedAt: '2026-01-01T00:00:00.000Z' } }]); await dana.sync();
  await dana.go('home'); await p().click('.tm-step.next .btn'); await p().click('.sch-actions .btn.gold'); await p().waitForSelector('.tm-auto');
  assert.match(await p().innerText('.tm-sum'), /אפשר להוסיף 54 שיבוצים · יישארו 8 חסרים/); assert.match(await p().innerText('.tm-short'), /צריך 62, לצוות הזה יש מקום ל-54.*2 אנשים/s); assert.match(await p().innerText('.tm-notes'), /נועה: ביום שני יש לי מבחן/);
  for (let i = 0; i < 4; i++) await cap('emp-dana').locator('button').first().click(); // a manager who works two shifts
  await cap(noa).locator('button').first().click(); await p().locator('.tm-sum', { hasText: 'להוסיף 49' }).waitFor(); assert.match(await cap('emp-dana').innerText(), /2 משמרות/);
  assert.match(await p().innerText('.tm-keep'), /נועה 5/); await p().click('.tm-keep .btn'); await until(async () => (await b.row('employees', noa)).maxShifts === 5, 'kept for the next weeks'); assert.ok(!('maxShifts' in (await b.row('employees', 'emp-dana'))));
  await p().click('.modal-actions .gold'); const l = await until(async () => { const x = await inWeek(W); return x.length === 49 && x; }, 'the assignments');
  assert.equal(l.filter(a => a.empId === 'emp-dana').length, 2); assert.equal(new Set(l.map(a => a.date + a.empId)).size, 49); assert.ok(!l.some(a => a.empId === noa && a.date === add(W, 1) && a.shiftId === 'sht-morning'));
  await p().locator('.toast-act').click(); await until(async () => !(await inWeek(W)).length, 'undone');
  await p().click('.sch-actions .btn.gold'); await p().waitForSelector('.tm-auto'); assert.equal(await cap('emp-dana').locator('.tm-stp b').innerText(), '2', 'the phone remembers the manager\'s own number'); await p().locator('.modal-actions .ghost').click(); await gone();
});
test('one shift that nobody can take explains itself when asked', async () => {
  await dana.app(hg => { for (const t of hg.store.list('shiftTypes')) hg.store.update('shiftTypes', t.id, { need: t.id === 'sht-morning' ? [1, 1, 1, 1, 1, 1, 1] : [0, 0, 0, 0, 0, 0, 0], jobs: t.id === 'sht-morning' ? ['אופה'] : [] }); const e = hg.store.list('employees').find(x => x.name === 'אבי'); hg.store.update('employees', e.id, { jobs: ['אופה'] }); });
  await p().click('.sch-actions .btn.gold'); await p().click('.tm-why'); await p().locator('.tm-why', { hasText: 'בלי התפקיד' }).waitFor(); assert.equal(await p().locator('.tm-short').count(), 0); await p().locator('.modal-actions .ghost').click(); await gone();
  await dana.app(hg => { for (const t of hg.store.list('shiftTypes')) hg.store.update('shiftTypes', t.id, { need: [1, 1, 1, 1, 1, 1, 1], jobs: [] }); });
});
test('after the first published week: one next step at a time, from constraints to sending', async () => {
  const [noa, tal] = [(await byName('נועה לוי')).id, (await byName('טל')).id], at = (ws, d, t, e) => ({ col: 'assign', id: `${add(ws, d)}_sht-${t}_${e}`, data: { date: add(ws, d), shiftId: 'sht-' + t, empId: e } });
  const full = (ws, ids) => [0, 1, 2, 3, 4, 5, 6].flatMap(d => ['morning', 'evening', 'night'].map((t, i) => at(ws, d, t, ids[i])));
  await b.server.seed([{ col: 'weeks', id: CUR, data: { published: true, publishedAt: '2026-01-01T00:00:00.000Z', note: '' } }, ...full(CUR, ['emp-dana', noa, tal])]); await dana.sync(); await dana.go('home');
  const card = p().locator('.tm-next'), go = card.locator('.btn.primary'); await card.waitFor(); assert.equal(await p().locator('.tm-start').count(), 0);
  assert.match(await card.innerText(), /שבוע הבא[\s\S]*אילוצים 1\/9/); assert.equal(await go.innerText(), 'לתזכורת'); assert.equal(await go.count(), 1);
  await card.getByText('כמו השבוע ולהשלים').click(); await p().locator('.tm-auto .sch-seg .on', { hasText: 'כמו בשבוע הקודם' }).waitFor(); await p().click('.modal-actions .gold');
  const l = await until(async () => { const x = await inWeek(W); return x.length === 21 && x; }, 'the week'); assert.ok(l.filter(a => a.empId === tal && a.shiftId === 'sht-night').length >= 5, 'the same people as this week');
  await dana.go('home'); assert.equal(await go.innerText(), 'פרסום ושליחה'); await go.click(); await p().locator('.modal').waitFor(); await p().locator('.modal-head .icon-btn').click(); await gone();
  await dana.app((hg, ws) => hg.store.put('weeks', { id: ws, published: true, publishedAt: new Date().toISOString(), note: '', pub: { at: new Date().toISOString(), note: '', who: {} } }), W);
  await dana.go('home'); await card.getByText(/עוד לא קיבלו/).waitFor(); await go.click(); await p().waitForSelector('.modal .sch-each, .modal .m-schedule'); await p().locator('.modal-head .icon-btn').click(); await gone();
  // everybody was told, then something changed for two people
  await dana.app((hg, ws) => { const D = hg.ui, all = {}; for (const a of hg.store.list('assign')) if (a.date >= ws && a.date <= D.addDays(ws, 6)) (all[a.empId] ||= []).push(a); const H = { 'sht-morning': '06:00-14:00', 'sht-evening': '14:00-22:00', 'sht-night': '22:00-03:00' };
    const who = {}; for (const id in all) who[id] = '+' + all[id].sort((x, y) => (x.date < y.date ? -1 : 1)).map(a => `${D.dayOfWeek(a.date)}${a.shiftId}@${H[a.shiftId]}`).join(','); hg.store.update('weeks', ws, { pub: { at: new Date().toISOString(), note: '', who } }); }, W);
  await card.waitFor({ state: 'detached' }); // nothing to do: no card
  const a = (await inWeek(W)).find(x => x.empId === tal); await dana.app((hg, [id, to]) => { const { _at, _by, ...x } = hg.store.get('assign', id); hg.store.remove('assign', id); hg.store.put('assign', { ...x, id: `${x.date}_${x.shiftId}_${to}`, empId: to }); }, [a.id, (await byName('אבי')).id]);
  await card.getByText(/השתנה ל(אבי|טל) ול(אבי|טל)/).waitFor(); assert.equal(await go.innerText(), 'לשלוח עדכון');
});
test('a narrow phone: nothing wider than the screen', async () => {
  const x = await b.phone('dana', { width: 360, height: 740, colorScheme: 'dark', ...still }), fits = async () => assert.ok(await x.page.evaluate(() => { const m = document.querySelector('.modal-body'); return (!m || m.scrollWidth <= m.clientWidth) && document.documentElement.scrollWidth <= innerWidth; }));
  await fits(); await x.go('settings'); await fits(); await x.page.click('text=כמה אנשים בבת אחת'); await x.page.waitForSelector('.tm-add'); await x.page.click('text=הדבקת רשימה'); await x.page.fill('.tm-paste textarea', 'שם ארוך מאוד של מישהו חדש 050-1231234'); await fits(); await x.page.locator('.modal-actions .ghost').click(); await nap(250);
  await x.go('schedule/week/' + add(W, 7)); await x.page.click('.sch-actions .btn.gold'); await x.page.waitForSelector('.tm-auto'); await fits();
  assert.deepEqual(await x.page.evaluate(() => [...document.querySelectorAll('.tm-auto button, .modal-actions .btn')].filter(e => e.offsetHeight < 42 && !e.matches('.tm-why')).map(e => e.className + e.textContent + e.offsetHeight)), [], 'big enough for a thumb'); await x.close();
});
test('no errors along the way', () => assert.deepEqual(b.problems, []));
