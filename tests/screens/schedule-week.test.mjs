// The week as a manager and as staff see it: the table, the people, and the one line that says what to do next.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bakery, nap, until } from '../harness.mjs';

const pad = n => String(n).padStart(2, '0');
const add = (iso, n) => { const [y, m, d] = iso.split('-').map(Number), x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const [y0, m0, d0] = today.split('-').map(Number);
const W = [-1, 0, 1, 2, 3].map(n => add(today, 7 * n - new Date(y0, m0 - 1, d0).getDay())), [LAST, , NEXT, THEN, EMPTY] = W;
const shift = (date, type, emp) => ({ col: 'assign', id: `${date}_sht-${type}_emp-${emp}`, data: { date, shiftId: 'sht-' + type, empId: 'emp-' + emp } });
const person = (id, name, x = {}) => ({ col: 'employees', id: 'emp-' + id, data: { name, role: 'staff', active: true, jobs: [], phone: '050-1112233', ...x } });
const kind = (id, name, start, end, order, x = {}) => ({ col: 'shiftTypes', id: 'sht-' + id, data: { name, start, end, order, color: '#b07a2a', need: [2, 2, 2, 2, 2, 2, 2], jobs: [], ...x } });
const still = { reducedMotion: 'reduce' };
let b, dana, maya;
before(async () => {
  b = await bakery({ rows: [
    person('avi', 'אבי', { maxShifts: 2 }), person('noa1', 'נועה לוי'), person('noa2', 'נועה כהן'), person('tal', 'טל'),
    kind('morning', 'בוקר', '06:00', '14:00', 1, { need: [2, 2, 2, 2, 2, 2, 0], h5: '05:00-13:00' }), kind('evening', 'ערב', '14:00', '22:00', 2), kind('night', 'לילה', '22:00', '03:00', 3),
    shift(NEXT, 'morning', 'noa1'), shift(NEXT, 'morning', 'noa2'), shift(NEXT, 'evening', 'maya'), shift(add(NEXT, 5), 'morning', 'avi'),
    ...[0, 1, 2].map(i => shift(add(NEXT, i), 'night', 'avi')), ...[0, 1, 2, 3, 4, 5, 6].map(i => shift(add(NEXT, i), 'evening', 'yossi')), shift(add(NEXT, 3), 'morning', 'dana'),
    shift(add(THEN, 1), 'morning', 'tal'), shift(add(LAST, 1), 'morning', 'tal'), { col: 'weeks', id: LAST, data: { published: true, note: '' } },
  ] });
  [dana, maya] = await Promise.all([b.phone('dana', still), b.phone('maya', still)]);
});
after(() => b.close());
const goWeek = async (p, n) => { await p.go('schedule'); const t = p.page.locator('.sch-today-chip'); if (await t.count()) await t.click(); for (let i = 0; i < Math.abs(n); i++) await p.page.click(`.sch-arrow[aria-label="${n > 0 ? 'שבוע הבא' : 'שבוע קודם'}"]`); };
const cell = (p, date, type) => p.page.locator(`[data-cell="${date}|sht-${type}"]`);
const words = async l => (await l.innerText()).split('\n').map(s => s.trim()).filter(Boolean);
const view = (p, id) => p.page.click(`[data-view=${id}]`);
const seg = p => p.page.locator('.wk-seg button').evaluateAll(l => l.map(x => x.textContent));
const stat = p => p.page.locator('.wk-stat');
const close = async p => { await p.page.locator('.modal-head .icon-btn').last().click(); await p.page.waitForSelector('.modal-back', { state: 'detached' }); };

test('the table: seven days down, kinds across, names, what is missing and other hours', async () => {
  await goWeek(dana, 1); assert.equal(await dana.page.locator('.wk-day').count(), 7);
  assert.match(await dana.page.locator('.wk-head').first().innerText(), /בוקר[\s\S]*06:00–14:00/);
  assert.deepEqual((await words(cell(dana, NEXT, 'morning'))).sort(), ['נועה כ׳', 'נועה ל׳']); assert.match(await cell(dana, NEXT, 'morning').getAttribute('class'), /full/);
  assert.deepEqual(await words(cell(dana, NEXT, 'night')), ['אבי', 'חסר 1']); assert.deepEqual(await words(cell(dana, add(NEXT, 1), 'morning')), ['חסרים 2']);
  assert.deepEqual(await words(cell(dana, add(NEXT, 5), 'morning')), ['05:00–13:00', 'אבי', 'חסר 1']); assert.deepEqual(await words(cell(dana, add(NEXT, 6), 'morning')), ['–']);
  const box = await dana.page.evaluate(() => ({ w: document.documentElement.scrollWidth, bottom: Math.max(...[...document.querySelectorAll('.wk-cell')].map(c => c.getBoundingClientRect().bottom)), nav: document.querySelector('.bottom-nav').getBoundingClientRect().top, small: [...document.querySelectorAll('.wk-cell,.wk-day,.wk-seg button,.wk-more,.wk-stat .btn')].filter(c => { const r = c.getBoundingClientRect(); return r.width < 42 || r.height < 42; }).length }));
  assert.equal(box.w, 390); assert.ok(box.bottom <= box.nav, `the whole week without scrolling: ${box.bottom} <= ${box.nav}`); assert.equal(box.small, 0);
});
test('a tap on a cell opens the picker, a tap on a day opens that day; swiping goes on to the next', async () => {
  await goWeek(dana, 1); await cell(dana, add(NEXT, 1), 'morning').click(); await dana.page.locator('.sch-cand', { hasText: 'טל' }).click(); await close(dana);
  await until(async () => (await words(cell(dana, add(NEXT, 1), 'morning'))).includes('טל'), 'tal in the table');
  await dana.page.locator('.wk-day').nth(5).click(); assert.equal(await dana.page.locator('.sch-day.on').getAttribute('aria-label').then(t => t.includes('שישי')), true);
  const swipe = dx => dana.page.evaluate(dx => { const el = document.querySelector('.sch-daywrap'), ev = (type, x) => { const t = new Touch({ identifier: 1, target: el, clientX: x, clientY: 400 }); el.dispatchEvent(new TouchEvent(type, { touches: type === 'touchend' ? [] : [t], changedTouches: [t], bubbles: true })); }; ev('touchstart', 150); ev('touchend', 150 + dx); }, dx);
  await swipe(120); assert.match(await dana.page.locator('.sch-day.on').getAttribute('aria-label'), /שבת/); await swipe(-120); assert.match(await dana.page.locator('.sch-day.on').getAttribute('aria-label'), /שישי/);
  await view(dana, 'grid');
});
test('by person: how much, who has too much, and their shifts one tap away', async () => {
  await goWeek(dana, 1); await view(dana, 'people'); const row = id => dana.page.locator(`.wk-person[data-emp="emp-${id}"]`);
  assert.equal(await dana.page.locator('.wk-person').count(), 7); assert.match(await row('avi').innerText(), /4 מתוך 2[\s\S]*4\n23 שע׳/); assert.match(await row('yossi').innerText(), /בלי חופש/);
  assert.equal(await row('noa1').locator('.wk-sq i').count(), 1); assert.equal(await dana.page.locator('.wk-ppl-idle').count(), 0);
  await row('avi').locator('.wk-row').click(); assert.equal(await row('avi').locator('.wk-sh').count(), 4); assert.match(await row('avi').innerText(), /שישי[\s\S]*05:00–13:00/);
  await dana.app((hg, d) => hg.store.remove('assign', `${d}_sht-evening_emp-maya`), NEXT); await until(() => dana.page.locator('.wk-ppl-idle').count(), 'maya has none now'); assert.equal(await row('avi').locator('.wk-sh').count(), 4, 'still open after a repaint');
  assert.equal(await row('dana').locator('.btn.wa').count(), await row('dana').locator('.wk-more-in').count(), 'closed, and nothing to send');
  await row('avi').getByText('לשלוח לאבי').click(); await dana.page.locator('.modal', { hasText: 'אבי' }).waitFor(); await close(dana);
  await row('avi').locator('.wk-sh').first().click(); await dana.page.waitForSelector('.sch-picker'); await close(dana);
});
test('the view is remembered, also after closing the app', async () => {
  await view(dana, 'people'); await dana.page.reload(); await dana.page.waitForSelector('.wk-ppl'); assert.deepEqual(await seg(dana), ['יום', 'שבוע', 'עובדים', 'שלי'].slice(0, (await seg(dana)).length));
  await view(dana, 'grid');
});
test('the line on top: draft, on its way, changed by name, everybody knows, over', async () => {
  await goWeek(dana, 1); assert.match(await stat(dana).innerText(), /טיוטה\s+חסרים \d+/); assert.equal(await stat(dana).locator('.wk-auto').count(), 1);
  await stat(dana).getByText('פרסום').click(); await dana.page.click('[data-how=app]'); await dana.page.locator('.modal-actions .btn.primary').click(); await dana.page.locator('.wk-stat.waiting', { hasText: 'פורסם' }).getByText('לשלוח לצוות').waitFor();
  const told = ids => dana.app((hg, [ws, ids]) => { const by = {}, order = hg.store.list('shiftTypes').reduce((o, t) => ({ ...o, [t.id]: t }), {}); for (const a of hg.store.list('assign')) if (a.date >= ws && a.date <= hg.ui.addDays(ws, 6)) (by[a.empId] ||= []).push(a); const patch = {}; for (const id of ids) patch['told_' + id] = (by[id] || []).sort((x, y) => x.date.localeCompare(y.date)).map(a => { const t = order[a.shiftId], d = hg.ui.dayOfWeek(a.date); return `${d}${a.shiftId}@${t['h' + d] || `${t.start}-${t.end}`}`; }).join(',') + '~' + new Date().toISOString() + '~'; hg.store.update('weeks', ws, patch); }, [NEXT, ids]);
  await told(['emp-avi', 'emp-noa1']); await dana.page.locator('.wk-stat.waiting', { hasText: '2 מתוך 5 יודעים' }).getByText('להמשיך לשלוח').waitFor();
  await told(['emp-noa2', 'emp-tal', 'emp-yossi']); await dana.page.locator('.wk-stat.known', { hasText: 'כולם יודעים' }).waitFor();
  await dana.app((hg, d) => { hg.store.remove('assign', `${d}_sht-morning_emp-noa1`); hg.store.put('assign', { id: `${d}_sht-morning_emp-tal`, date: d, shiftId: 'sht-morning', empId: 'emp-tal' }); }, NEXT);
  const c = dana.page.locator('.wk-stat.changed'); await c.waitFor(); assert.match(await c.innerText(), /השתנה ל(טל ולנועה ל׳|נועה ל׳ ולטל)\s+3 מתוך 5 יודעים/);
  await c.getByText('לעדכן').click(); await dana.page.locator('.modal', { hasText: 'טל' }).waitFor(); await close(dana);
  await goWeek(dana, -1); assert.equal((await stat(dana).innerText()).trim(), 'פורסם'); assert.equal(await stat(dana).locator('button').count(), 0); assert.equal(await dana.page.locator('.wk-hole').count(), 0);
  await goWeek(dana, 3); assert.match(await stat(dana).innerText(), /השבוע עוד ריק/); assert.ok(EMPTY);
});
test('staff: their own shifts first, names only, nothing about who is missing', async () => {
  await goWeek(maya, 1); await until(() => maya.page.locator('.wk-seg').count(), 'the published week'); assert.deepEqual(await seg(maya), ['שלי', 'יום', 'שבוע']); assert.equal(await maya.page.locator('.wk-v-mine').count(), 1);
  await view(maya, 'grid'); assert.deepEqual(await words(cell(maya, NEXT, 'night')), ['אבי']); assert.deepEqual(await words(cell(maya, add(NEXT, 4), 'morning')), ['–']);
  assert.doesNotMatch(await maya.text('.wk-view'), /חסר/); assert.equal(await maya.page.locator('.wk-stat, .wk-hole, .wk-cell.full, .wk-more').count(), 0);
  await cell(maya, NEXT, 'night').click(); await maya.page.locator('.sch-sheet', { hasText: 'אבי' }).waitFor(); await close(maya);
  await view(maya, 'day'); assert.equal(await maya.page.locator('.sch-need, .wk-hole').count(), 0); await view(maya, 'mine');
});
test('more kinds than fit: the table moves, the days stay, the page does not', async () => {
  await b.server.seed([kind('dough', 'בצקים', '03:00', '09:00', 4), kind('shop', 'חנות', '09:00', '17:00', 5)]);
  const p = await b.phone('dana', { ...still, width: 360, height: 740 }); await goWeek(p, 1); await p.page.waitForSelector('.wk-scroll'); assert.equal(await p.page.evaluate(() => document.documentElement.scrollWidth), 360);
  const x = () => p.page.locator('.wk-day').first().evaluate(e => Math.round(e.getBoundingClientRect().right)), was = await x();
  await p.page.locator('.wk-scroll').evaluate(e => { e.scrollLeft = -90; }); await nap(100); assert.equal(await x(), was);
  await p.app((hg, d) => hg.store.put('assign', { id: `${d}_sht-shop_emp-tal`, date: d, shiftId: 'sht-shop', empId: 'emp-tal' }), add(NEXT, 2)); await nap(150); assert.equal(await p.page.locator('.wk-scroll').evaluate(e => Math.round(e.scrollLeft)), -90, 'stays where it was');
  await p.close();
});
test('no errors along the way', () => assert.deepEqual(b.problems, []));
