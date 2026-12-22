// One shift: adding, replacing someone who can't come, correcting the past, and what the person who works it sees.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bakery, nap, until } from '../harness.mjs';

const pad = n => String(n).padStart(2, '0');
const add = (iso, n) => { const [y, m, d] = iso.split('-').map(Number), x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const [y0, m0, d0] = today.split('-').map(Number);
const W = Array.from({ length: 5 }, (_, i) => add(today, 7 * i - new Date(y0, m0 - 1, d0).getDay())), PAST = add(W[0], -7);
const key = (date, type, emp) => `${date}_sht-${type}_emp-${emp}`;
const shift = (date, type, emp) => ({ col: 'assign', id: key(date, type, emp), data: { date, shiftId: 'sht-' + type, empId: 'emp-' + emp } });
const person = (id, name, o = {}) => ({ col: 'employees', id: 'emp-' + id, data: { name, role: 'staff', active: true, jobs: [], phone: '050-1112233', ...o } });
const marks = (ws, emp, m, o = {}) => ({ col: 'avail', id: `${ws}_emp-${emp}`, data: { weekStart: ws, empId: 'emp-' + emp, marks: m, ...o } });
const THU = add(W[1], 4), MON = add(W[2], 1), TUE = add(PAST, 2);
let b, dana, maya;
before(async () => {
  b = await bakery({ rows: [
    person('avi', 'אבי'), person('noa', 'נועה', { phone: '052-4445566' }), person('tal', 'טל'), person('omer', 'עומר', { maxShifts: 1 }),
    // next week, published. Thursday evening: avi and yossi. Best instead: noa (wants it), then tal; omer said no, maya works that night
    shift(THU, 'evening', 'avi'), shift(THU, 'evening', 'yossi'), shift(THU, 'night', 'maya'), shift(add(W[1], 1), 'morning', 'tal'), shift(add(W[1], 2), 'morning', 'noa'), shift(add(W[1], 3), 'morning', 'noa'),
    marks(W[1], 'noa', { [`${THU}|sht-evening`]: 'prefer' }, { note: 'עד שמונה בערב', submittedAt: '2026-01-01T00:00:00.000Z' }), marks(W[1], 'omer', { [`${THU}|sht-evening`]: 'no' }),
    { col: 'weeks', id: W[1], data: { published: true, note: 'באים עם סינר', pub: { at: '2026-01-01T00:00:00.000Z', note: '', who: { 'emp-avi': '+4sht-evening@14:00-22:00', 'emp-yossi': '+4sht-evening@14:00-22:00' } } } },
    // the week after, a draft; and the one after it, where avi asked for a swap
    shift(MON, 'morning', 'avi'), marks(W[2], 'avi', { [`${W[2]}|sht-night`]: 'prefer' }, { note: 'מבחן בשלישי', submittedAt: '2026-01-02T00:00:00.000Z' }),
    { col: 'weeks', id: W[3], data: { published: true, note: '' } }, shift(add(W[3], 1), 'morning', 'avi'), shift(add(W[3], 1), 'morning', 'maya'),
    { col: 'swaps', id: 'sw-avi', data: { assignId: key(add(W[3], 1), 'morning', 'avi'), date: add(W[3], 1), shiftId: 'sht-morning', fromEmp: 'emp-avi', toEmp: null, status: 'open', note: 'תור לרופא', createdAt: '2026-01-01T00:00:00.000Z' } },
    shift(TUE, 'morning', 'avi'), { col: 'weeks', id: PAST, data: { published: true, note: '' } },
  ] });
  [dana, maya] = await Promise.all([b.phone('dana', { reducedMotion: 'reduce' }), b.phone('maya', { reducedMotion: 'reduce', width: 360, height: 740 })]);
});
after(() => b.close());

const sheet = p => p.page.locator('.modal-back:not(.out)').last();
const close = async p => { while (await p.page.locator('.modal-back:not(.out)').count()) { await sheet(p).locator('.modal-head .icon-btn').click(); await nap(220); } };
// by the module's own function, so these tests don't depend on how the week is drawn
const open = async (p, date, kind) => {
  await close(p); await p.go('schedule/week/' + date);
  await p.page.click('[data-view=day]'); await p.page.locator('.sch-day').nth(new Date(date + 'T12:00').getDay()).click();
  await p.page.locator('.sch-shift', { has: p.page.locator('.sch-shift-name', { hasText: kind }) }).click(); await p.page.waitForSelector('.sch-picker, .sch-sheet');
};
const inside = (p, emp) => p.page.locator(`.ch-in[data-emp="emp-${emp}"]`);
const cand = (p, emp) => p.page.locator(`.ch-c[data-emp="emp-${emp}"]`);
const act = async (p, emp, what) => { await inside(p, emp).locator('.sch-cand').click(); await inside(p, emp).getByText(what, { exact: true }).click(); };
const order = (p, sel) => p.page.locator(sel).evaluateAll(l => l.map(x => x.dataset.emp.slice(4)));
const undo = async (p, text) => p.page.locator('.toast', { hasText: text }).locator('.toast-act').click();
const toast = (p, text) => p.page.locator('.toast', { hasText: text }).first().waitFor();
const at = (date, type, emp) => b.row('assign', key(date, type, emp));

test('best first, one plain reason each, their own note in sight; the rest only on demand', async () => {
  await open(dana, THU, 'ערב');
  assert.match(await dana.page.locator('.ch-count').innerText(), /2 מתוך 3[\s\S]*חסר עוד אחד/);
  assert.deepEqual((await order(dana, '.ch-row')).slice(0, 1), ['noa']); assert.equal((await order(dana, '.ch-row')).pop(), 'omer');
  const row = e => dana.page.locator(`.ch-row[data-emp="emp-${e}"]`).innerText();
  assert.match(await row('noa'), /משמרת מועדפת[\s\S]*16 שעות השבוע · 2 מתוך 6[\s\S]*עד שמונה בערב/); assert.match(await row('maya'), /כבר בלילה באותו יום/);
  assert.doesNotMatch(await row('tal'), /אילוצים/); await dana.page.click('text=עוד פרטים'); assert.match(await row('tal'), /שני בוקר[\s\S]*עוד לא הוגשו אילוצים/);
  await dana.page.locator('.ch-row[data-emp="emp-noa"]').getByText('לשאול קודם').click(); assert.match(decodeURIComponent((await dana.opened()).pop()), /972524445566.*יש מקום פנוי ביום חמישי/s);
  assert.equal(await at(THU, 'evening', 'noa'), null, 'asking assigns nobody'); assert.equal(await dana.page.locator('.sch-picker').innerText().then(t => /⚠️/.test(t)), false);
});

test('"I can\'t come": marked, replaced in one go, both are told; undo puts it all back', async () => {
  await open(dana, THU, 'ערב'); await act(dana, 'avi', 'להחליף');
  assert.deepEqual(await order(dana, '.ch-c'), ['noa', 'dana', 'tal']);
  await cand(dana, 'noa').getByText('לשאול קודם').click();
  const wa = decodeURIComponent((await dana.opened()).pop()); assert.match(wa, /972524445566/); assert.match(wa, new RegExp(`אפשר להחליף ביום חמישי ${+THU.slice(8)}\\.${+THU.slice(5, 7)}, ערב 14:00-22:00\\?`));
  assert.ok(await at(THU, 'evening', 'avi'), 'asking changes nothing');
  await dana.page.click('.ch-cant'); const av = await until(() => b.row('avail', `${W[1]}_emp-avi`), 'the mark');
  assert.deepEqual([av.marks, av.empId, av.weekStart, av.submittedAt], [{ [`${THU}|sht-evening`]: 'no' }, 'emp-avi', W[1], undefined]);
  await cand(dana, 'noa').getByText('להחליף', { exact: true }).click(); await toast(dana, 'נועה במקום אבי');
  assert.match(await sheet(dana).innerText(), /אבי[\s\S]*נועה|נועה[\s\S]*אבי/); // both can be told, right away
  await until(async () => await at(THU, 'evening', 'noa') && !(await at(THU, 'evening', 'avi')), 'one out, one in');
  await undo(dana, 'נועה במקום אבי'); await until(async () => !(await at(THU, 'evening', 'noa')) && await at(THU, 'evening', 'avi'), 'back as it was');
  assert.equal((await b.row('avail', `${W[1]}_emp-avi`)).marks[`${THU}|sht-evening`], 'no', 'the mark is a fact of its own');
});

test('the mark keeps what else is there, comes off again, and nothing offers that person', async () => {
  const id = `${W[2]}_emp-avi`, k = `${MON}|sht-morning`, old = { [`${W[2]}|sht-night`]: 'prefer' };
  await open(dana, MON, 'בוקר'); await act(dana, 'avi', 'להחליף'); await dana.page.click('.ch-cant');
  const av = await until(async () => { const x = await b.row('avail', id); return x.marks[k] && x; }, 'the mark'); assert.deepEqual([av.marks, av.note, av.submittedAt], [{ ...old, [k]: 'no' }, 'מבחן בשלישי', '2026-01-02T00:00:00.000Z']);
  await dana.page.click('.ch-cant'); await until(async () => !(await b.row('avail', id)).marks[k], 'off again'); assert.deepEqual((await b.row('avail', id)).marks, old);
  await dana.page.click('.ch-cant'); await dana.page.click('text=בלי מחליף'); await until(async () => !(await at(MON, 'morning', 'avi')), 'off the shift');
  assert.equal((await order(dana, '.ch-row')).pop(), 'avi'); assert.equal(await dana.page.locator('.modal-actions .btn.wa:visible').count(), 0, 'a draft: nobody to tell');
  await dana.page.locator('.ch-fill').click(); await until(async () => (await b.rows('assign')).filter(a => a.date === MON && a.shiftId === 'sht-morning').length === 3, 'filled'); assert.equal(await at(MON, 'morning', 'avi'), null);
});

test('taken off by hand: never offered first, one tap brings them back, and the change can be told', async () => {
  await open(dana, THU, 'ערב'); await act(dana, 'yossi', 'להוריד'); await until(async () => !(await at(THU, 'evening', 'yossi')), 'off');
  assert.notEqual((await order(dana, '.ch-row'))[0], 'yossi'); await dana.page.locator('.modal-actions').getByText('לעדכן את יוסי').waitFor();
  await undo(dana, 'הורדנו את יוסי'); await until(() => at(THU, 'evening', 'yossi'), 'back'); await until(async () => !(await dana.page.locator('.modal-actions .btn.wa:visible').count()), 'nothing to tell any more');
});

test('someone who asked for a swap: replacing them answers the request, undo opens it again', async () => {
  const d = add(W[3], 1); await open(dana, d, 'בוקר'); assert.match(await inside(dana, 'avi').innerText(), /יש בקשת החלפה/); await act(dana, 'avi', 'להחליף');
  assert.match(await sheet(dana).innerText(), /תור לרופא/); await cand(dana, 'tal').getByText('להחליף', { exact: true }).click();
  const sw = await until(async () => { const s = await b.row('swaps', 'sw-avi'); return s.status === 'approved' && s; }, 'approved'); assert.deepEqual([sw.toEmp, sw.newAssignId], ['emp-tal', key(d, 'morning', 'tal')]);
  await undo(dana, 'טל במקום אבי'); await until(async () => (await b.row('swaps', 'sw-avi')).status === 'open' && await at(d, 'morning', 'avi') && !(await at(d, 'morning', 'tal')), 'all back');
});

test('two managers replace the same person at once: one replacement, not two', async () => {
  const d = add(W[3], 1); await open(dana, d, 'בוקר'); await act(dana, 'maya', 'להחליף'); await dana.online(false);
  await cand(dana, 'tal').getByText('להחליף', { exact: true }).click(); await until(() => dana.app((hg, i) => !!hg.store.get('assign', i), key(d, 'morning', 'tal')), 'done on her phone');
  await b.server.sql("update public.hagvul_docs set deleted = true, rev = nextval('public.hagvul_rev') where col = 'assign' and id = $1", [key(d, 'morning', 'maya')]); await b.server.seed([shift(d, 'morning', 'yossi')]);
  await dana.online(true); await dana.sync(); await until(async () => !(await dana.app(hg => hg.store.pending)), 'an answer', 15000);
  assert.equal(await at(d, 'morning', 'tal'), null); assert.equal(await dana.app((hg, i) => !!hg.store.get('assign', i), key(d, 'morning', 'tal')), false);
});

test('a shift that is over: what really happened, and nothing about missing or telling', async () => {
  await open(dana, TUE, 'בוקר'); const t = await sheet(dana).innerText(); assert.match(t, /מי היה/); assert.doesNotMatch(t, /חסר|מתוך 3|לעדכן|פנויים/);
  await act(dana, 'avi', 'להחליף'); assert.equal(await sheet(dana).locator('.ch-cant, .btn:has-text("לשאול")').count(), 0);
  await cand(dana, 'omer').getByText('לרשום במקום').click(); await until(async () => await at(TUE, 'morning', 'omer') && !(await at(TUE, 'morning', 'avi')), 'corrected');
  assert.equal(await dana.page.locator('.modal-back:not(.out)').count(), 1, 'only the shift itself is open');
});

test('staff: who is with me, the note, the calendar, and asking for a swap', async () => {
  await open(maya, THU, 'לילה'); let t = await sheet(maya).innerText(); assert.match(t, /22:00–03:00[\s\S]*המשמרת שלך[\s\S]*באים עם סינר[\s\S]*מי איתך/); assert.ok(await maya.page.locator('text=הוספה ליומן').count());
  await maya.page.fill('.sch-swap-box textarea', 'יש לי'); await dana.app((hg, [i, d]) => hg.store.put('assign', { id: i, date: d, shiftId: 'sht-night', empId: 'emp-noa' }), [key(THU, 'night', 'noa'), THU]);
  await until(() => maya.app((hg, i) => !!hg.store.get('assign', i), key(THU, 'night', 'noa')), 'noa joins'); await nap(200); assert.equal(await maya.page.inputValue('.sch-swap-box textarea'), 'יש לי', 'what was typed stays');
  await maya.page.fill('.sch-swap-box textarea', 'יש לי חתונה'); await maya.page.click('text=לא מסתדר לי, לבקש החלפה'); await maya.page.locator('.modal', { hasText: 'מחפשים מי יחליף' }).waitFor(); assert.equal(await maya.page.locator('.modal-back:not(.out)').count(), 1, 'one sheet, not two');
  const sw = await until(async () => (await b.rows('swaps')).find(s => s.note === 'יש לי חתונה'), 'the request');
  await open(maya, THU, 'לילה'); await maya.page.locator('text=הבקשה שלך אצל כל הצוות').waitFor(); await maya.page.locator('.ch-mate', { hasText: 'נועה' }).getByText('ווצאפ').click(); assert.match((await maya.opened()).pop(), /972524445566/);
  await until(() => dana.app((hg, i) => !!hg.store.get('swaps', i), sw.id), 'the request on the other phone');
  await dana.app((hg, i) => hg.store.update('swaps', i, { status: 'taken', toEmp: 'emp-tal' }), sw.id); await maya.page.locator('text=נמצאה החלפה: טל').waitFor();
  await maya.page.locator('.modal >> text=ביטול הבקשה').click(); await until(async () => (await b.row('swaps', sw.id)).status === 'cancelled', 'cancelled'); await maya.page.locator('.mn-swap .btn', { hasText: 'לספר לטל' }).waitFor(); await close(maya); await open(maya, THU, 'לילה'); await maya.page.waitForSelector('.sch-swap-box textarea');
  assert.equal(await maya.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.modal-body')].every(e => e.scrollWidth <= e.clientWidth)), true);
  await close(maya);
});
test('no errors along the way', () => assert.deepEqual(b.problems, []));
