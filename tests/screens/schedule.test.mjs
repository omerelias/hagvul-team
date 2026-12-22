// The shift schedule as the team uses it: a manager builds and publishes a week, people hand in when they can't,
// swap shifts between them, and look at their hours.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bakery, until, nap } from '../harness.mjs';

const pad = n => String(n).padStart(2, '0');
const add = (iso, n) => { const [y, m, d] = iso.split('-').map(Number), x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
// everything happens in the coming weeks, so it doesn't matter on which day or at what hour the tests run
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const [y0, m0, d0] = today.split('-').map(Number);
const W = [0, 1, 2, 3, 4, 5, 6].map(n => add(today, 7 * n - new Date(y0, m0 - 1, d0).getDay()));
const shift = (date, type, emp) => ({ col: 'assign', id: `${date}_sht-${type}_emp-${emp}`, data: { date, shiftId: 'sht-' + type, empId: 'emp-' + emp } });
const published = ws => ({ col: 'weeks', id: ws, data: { published: true, publishedAt: '2026-01-01T00:00:00.000Z', publishedBy: 'דנה', note: '' } });
const key = (date, type, emp) => `${date}_sht-${type}_emp-${emp}`;

const still = { reducedMotion: 'reduce' }; // no animations to wait for

let b, dana, yossi, maya;
before(async () => {
  b = await bakery({ rows: [
    { col: 'employees', id: 'emp-avi', data: { name: 'אבי', role: 'staff', active: true, jobs: [], phone: '050-0000000' } },
    // week 2: the swaps. week 3: copied from. week 5: cleared
    published(W[2]), ...[0, 1, 2, 3, 4].flatMap(i => [shift(add(W[2], i), 'morning', 'yossi'), shift(add(W[2], i), 'evening', 'maya')]),
    shift(add(W[3], 1), 'morning', 'avi'), shift(add(W[3], 2), 'evening', 'maya'),
    published(W[5]), shift(add(W[5], 1), 'morning', 'yossi'), shift(add(W[5], 2), 'evening', 'maya'),
  ] });
  dana = await b.phone('dana', still); yossi = await b.phone('yossi', still); maya = await b.phone('maya', still);
});
after(() => b.close());

// opens the schedule on week n (0 = this week) and day i, the way a thumb would
async function week(p, n, day) {
  await p.go('schedule');
  const back = p.page.locator('.sch-today-chip'); if (await back.count()) await back.click();
  for (let i = 0; i < n; i++) await p.page.click('.sch-arrow[aria-label="שבוע הבא"]');
  if (day != null && await p.page.locator('.wk-seg').count()) { await p.page.click('[data-view=day]'); await p.page.locator('.sch-day').nth(day).click(); }
}
const card = (p, name) => p.page.locator('.sch-shift', { has: p.page.locator('.sch-shift-name', { hasText: name }) });
const swap = (p, note) => p.page.locator('.sch-swap', { hasText: note });
const closeSheet = async p => { for (let n = await p.page.locator('.modal-back:not(.out)').count(); n; n--) await p.page.locator('.modal-back:not(.out) .modal-head .icon-btn').last().click(); await p.page.waitForSelector('.modal-back', { state: 'detached' }); };
const has = (p, text) => p.page.locator('#view', { hasText: text }).waitFor();
const toast = (p, text) => p.page.locator('.toast', { hasText: text }).first().waitFor();
const swapRow = async note => (await b.rows('swaps')).find(s => s.note === note);
async function ask(p, day, note) {
  await week(p, 2, day); await p.page.locator('.sch-shift.mine').click();
  await p.page.fill('.sch-swap-box textarea', note); await p.page.click('.sch-swap-box .btn.primary'); await closeSheet(p);
  await until(() => swapRow(note), 'the request on the server');
}

test('staff hand in when they can\'t work; the manager sees it, and fills in for someone else', async () => {
  await yossi.go('schedule/avail');
  const cells = yossi.page.locator('.sch-av-cell');
  await cells.nth(0).click();                                                    // Sunday morning: can't
  await cells.nth(4).click(); await cells.nth(4).click();                        // Monday evening: prefers
  await yossi.page.locator('.sch-av-day').nth(2).click();                        // all of Tuesday: can't
  await yossi.page.fill('.sch-av-note textarea', 'ביום רביעי רק עד שש'); await has(yossi, 'עוד לא נשלח');
  assert.equal(await yossi.page.locator('.sch-sub-who').count(), 0, 'who handed in is not a staff matter');
  await yossi.page.click('text="הגשה"');
  const row = await until(() => b.row('avail', `${W[1]}_emp-yossi`), 'the constraints');
  assert.deepEqual(row.marks, { [`${W[1]}|sht-morning`]: 'no', [`${add(W[1], 1)}|sht-evening`]: 'prefer', [`${add(W[1], 2)}|sht-morning`]: 'no', [`${add(W[1], 2)}|sht-evening`]: 'no', [`${add(W[1], 2)}|sht-night`]: 'no' });
  assert.equal(row.note, 'ביום רביעי רק עד שש'); assert.equal(row.submittedBy, 'יוסי'); await has(yossi, 'הוגש');

  await dana.go('schedule/avail'); await has(dana, 'מי ענה · 1/4');
  await dana.page.locator('.sch-sub-li', { hasText: 'אבי' }).locator('.btn.wa-o').click(); assert.match(decodeURIComponent((await dana.opened()).pop()), /wa\.me\/972500000000.*אבי/s);
  await dana.page.locator('.sch-sub-who', { hasText: 'אבי' }).click(); await has(dana, 'ממלאים בשם');
  await dana.page.locator('.sch-av-cell').nth(1).click(); await dana.page.click('text="הגשה"');
  const avi = await until(() => b.row('avail', `${W[1]}_emp-avi`), 'constraints filled in by the manager');
  assert.equal(avi.empId, 'emp-avi'); assert.equal(avi.submittedBy, 'דנה');
  await dana.page.click('text=לרשימה'); await has(dana, 'מי ענה · 2/4');
});

test('a week from empty to published: staff see nothing until then, and no wish is broken', async () => {
  await week(yossi, 1); await has(yossi, 'הסידור עוד לא פורסם');
  await week(dana, 1); await dana.page.click('text=שיבוץ אוטומטי'); await dana.page.click('.modal-actions .btn.gold'); await toast(dana, 'שיבוצים');
  const inWeek = async () => (await b.rows('assign')).filter(a => a.date >= W[1] && a.date <= add(W[1], 6));
  const list = await until(async () => { const l = await inWeek(); return l.length > 10 && !(await dana.app(hg => hg.store.pending)) && l; }, 'the assignments');
  assert.ok(!list.some(a => a.empId === 'emp-yossi' && (a.date === add(W[1], 2) || (a.date === W[1] && a.shiftId === 'sht-morning'))), 'yossi said he can\'t');
  assert.equal(new Set(list.map(a => a.date + a.empId)).size, list.length, 'one shift a day');
  await until(() => yossi.app((hg, ws) => hg.store.list('assign').some(a => a.date === ws), W[1]), 'the draft on the other phone'); await has(yossi, 'הסידור עוד לא פורסם');

  await dana.page.click('.wk-stat >> text=פרסום'); await dana.page.fill('.sch-pub textarea', 'שבוע עמוס'); await dana.page.click('[data-how=group]'); await dana.page.click('text=לשלוח כטקסט'); await dana.page.click('text="נשלח"');
  const wa = decodeURIComponent((await dana.opened()).pop()); assert.match(wa, /סידור עבודה/); assert.match(wa, /שבוע עמוס/); assert.match(wa, /יוסי/);
  assert.equal((await until(() => b.row('weeks', W[1]), 'the week')).published, true);
  await yossi.page.waitForSelector('.wk-seg'); await has(yossi, 'שבוע עמוס');
});

test('"changed since publishing" appears only after a real change, whatever the clocks say', async () => {
  await b.server.sql("update public.hagvul_docs set updated_at = now() + interval '1 hour', rev = nextval('public.hagvul_rev') where col = 'assign' and data ->> 'date' >= $1 and data ->> 'date' <= $2", [W[1], add(W[1], 6)]);
  await dana.sync(); await week(dana, 1, 3); await nap(100); assert.equal(await dana.page.locator('.wk-stat.changed').count(), 0);
  await card(dana, 'לילה').click(); await dana.page.locator('.ch-row .sch-cand', { hasNotText: 'דנה' }).first().click(); await closeSheet(dana);
  await dana.page.locator('.wk-stat.changed', { hasText: 'השתנה ל' }).waitFor();
});

test('the manager picks people by hand, and is asked before going against a wish', async () => {
  await b.server.seed([{ col: 'avail', id: `${W[4]}_emp-maya`, data: { weekStart: W[4], empId: 'emp-maya', marks: { [`${add(W[4], 1)}|sht-morning`]: 'no' }, note: '', submittedAt: '2026-01-01T00:00:00.000Z', submittedBy: 'מאיה' } }]);
  await dana.sync(); await week(dana, 4, 1); await card(dana, 'בוקר').click();
  const who = n => dana.page.locator('.sch-cand', { hasText: n }), d = add(W[4], 1);
  await who('יוסי').click(); await until(() => b.row('assign', key(d, 'morning', 'yossi')), 'yossi');
  await who('מאיה').click(); await dana.page.locator('.modal-actions .ghost').last().click(); await nap(300); assert.equal(await b.row('assign', key(d, 'morning', 'maya')), null);
  await who('מאיה').click(); await dana.page.click('.modal-actions >> text=לשבץ בכל זאת'); await until(() => b.row('assign', key(d, 'morning', 'maya')), 'maya');
  await who('יוסי').click(); await dana.page.click('.ch-big >> text=להוריד'); await until(async () => !(await b.row('assign', key(d, 'morning', 'yossi'))), 'yossi off again');
  await closeSheet(dana);
});

test('a swap from asking to approval: the shift moves to its new owner', async () => {
  const d = W[2]; await ask(yossi, 0, 'חתונה של אחותי');
  assert.deepEqual([(await swapRow('חתונה של אחותי')).status, (await swapRow('חתונה של אחותי')).fromEmp], ['open', 'emp-yossi']);
  await maya.go('schedule/swaps'); await swap(maya, 'חתונה').getByText('אני אקח').click();
  await maya.page.locator('.modal-actions .primary').click(); // she already works that evening, and is told so
  await maya.page.locator('.mn-swap', { hasText: 'מנהל צריך לאשר' }).waitFor(); await until(async () => (await swapRow('חתונה של אחותי')).toEmp === 'emp-maya', 'taken');
  assert.ok(await b.row('assign', key(d, 'morning', 'yossi')), 'nothing moves before a manager says so');
  await yossi.go('schedule/swaps'); await swap(yossi, 'חתונה').getByText('ממתין לאישור').waitFor(); assert.equal(await yossi.page.locator('text="אישור"').count(), 0);
  await dana.go('home'); await dana.page.locator('.sch-swapw .sch-swap', { hasText: 'חתונה' }).getByText('אישור', { exact: true }).click(); await dana.page.click('.modal-actions >> text=לאשר בכל זאת');
  await until(() => b.row('assign', key(d, 'morning', 'maya')), 'the new assignment'); await until(async () => (await swapRow('חתונה של אחותי')).status === 'approved', 'approved');
  assert.equal(await b.row('assign', key(d, 'morning', 'yossi')), null);
  await week(maya, 2, 0); await until(async () => (await maya.page.locator('.sch-shift.mine').count()) === 2, 'both shifts on maya\'s phone');
  await week(yossi, 2, 0); await until(async () => (await yossi.page.locator('.sch-shift.mine').count()) === 0, 'yossi is free');
});

test('two people take the same shift: the first gets it, the second is told and sees the truth', async () => {
  await ask(yossi, 1, 'תור לרופא');
  const avi = await b.phone('avi', still); await avi.go('schedule/swaps'); await maya.go('schedule/swaps');
  await swap(avi, 'תור לרופא').waitFor(); await swap(maya, 'תור לרופא').waitFor();
  await avi.online(false); await swap(avi, 'תור לרופא').getByText('אני אקח').click(); await swap(avi, 'לקחת · ממתין לאישור').waitFor();
  await swap(maya, 'תור לרופא').getByText('אני אקח').click(); await maya.page.locator('.modal-actions .primary').click();
  await until(async () => (await swapRow('תור לרופא')).toEmp === 'emp-maya', 'maya to get it');
  await avi.online(true); await toast(avi, 'מישהו אחר כבר לקח את המשמרת');
  await avi.page.locator('.mn-swap', { hasText: 'מישהו הקדים אותך' }).waitFor(); assert.equal(await avi.page.locator('.mn-swap .btn').count(), 0, 'nothing to tell yossi: it isn\'t true any more'); await closeSheet(avi);
  await until(async () => (await swap(avi, 'תור לרופא').count()) === 0, 'it to leave avi\'s screen'); await swap(maya, 'תור לרופא').getByText('ממתין לאישור').waitFor();
  assert.equal((await swapRow('תור לרופא')).toEmp, 'emp-maya');
  // maya gives it up: now avi can have it
  await maya.page.locator('.mn-swap').getByText('בעצם לא מסתדר לי').click(); await closeSheet(maya); await swap(avi, 'תור לרופא').getByText('אני אקח').click();
  await until(async () => (await swapRow('תור לרופא')).toEmp === 'emp-avi', 'avi to get it'); await avi.close();
});

test('a manager turns a swap down, closes one, or takes one', async () => {
  await dana.go('schedule/swaps'); await swap(dana, 'תור לרופא').getByText('דחייה').click();
  await until(async () => (await swapRow('תור לרופא')).status === 'open', 'open again'); await dana.page.locator('.mn-swap .btn', { hasText: 'לספר לאבי' }).waitFor(); await closeSheet(dana);
  await swap(dana, 'תור לרופא').getByText('סגירה').click(); await until(async () => (await swapRow('תור לרופא')).status === 'cancelled', 'closed'); await dana.page.locator('.mn-swap .btn', { hasText: 'לספר ליוסי' }).waitFor(); await closeSheet(dana);
  assert.ok(await b.row('assign', key(add(W[2], 1), 'morning', 'yossi')));
  await ask(yossi, 2, 'טיול'); await swap(dana, 'טיול').getByText('אני אקח').click();
  await until(() => b.row('assign', key(add(W[2], 2), 'morning', 'dana')), 'the shift at dana\'s, no approval needed'); assert.equal(await b.row('assign', key(add(W[2], 2), 'morning', 'yossi')), null);
  await until(async () => (await swapRow('טיול')).status === 'approved', 'approved'); await closeSheet(dana);
});

test('a manager who is a moment late does not move the shift', async () => {
  await ask(yossi, 4, 'מאוחר'); await swap(dana, 'מאוחר').waitFor(); await dana.online(false); await swap(dana, 'מאוחר').getByText('אני אקח').click(); const yes = dana.page.locator('.modal-actions .primary'); await yes.click({ timeout: 800 }).catch(() => {});
  await maya.go('schedule/swaps'); await swap(maya, 'מאוחר').getByText('אני אקח').click(); await maya.page.locator('.modal-actions .primary').click({ timeout: 800 }).catch(() => {}); await until(async () => (await swapRow('מאוחר')).toEmp === 'emp-maya', 'maya to get it');
  await dana.online(true); await toast(dana, 'משהו השתנה בינתיים'); await dana.sync(); await closeSheet(dana); await closeSheet(maya);
  const r = await swapRow('מאוחר'); assert.equal(r.status, 'taken'); assert.equal(r.toEmp, 'emp-maya'); const d = add(W[2], 4); assert.ok(await b.row('assign', key(d, 'morning', 'yossi'))); assert.equal(await b.row('assign', key(d, 'morning', 'dana')), null);
  await b.server.sql("update public.hagvul_docs set data = data || '{\"status\":\"cancelled\"}', rev = nextval('public.hagvul_rev') where col = 'swaps' and data ->> 'note' = 'מאוחר'"); await Promise.all([dana.sync(), maya.sync(), yossi.sync()]);
});

test('constraints that were not handed in yet survive closing the app', async () => {
  await maya.go('schedule/avail'); await maya.page.locator('.sch-av-cell:not([disabled])').last().click(); await maya.page.locator('.sch-av-note textarea').fill('עוד לא שלחתי'); await maya.page.reload(); await maya.page.waitForSelector('.sch-av-note textarea');
  assert.equal(await maya.page.locator('.sch-av-note textarea').inputValue(), 'עוד לא שלחתי'); await maya.page.getByText('עוד לא נשלח').first().waitFor(); await maya.page.locator('.card .btn.primary.big').click(); await nap(200);
  assert.equal(await maya.page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('hg2:draft:')).length), 0);
});

test('a draft on one phone and a newer version from another: both can be seen, nothing is written over by surprise; signing out removes it', async () => {
  const p = await b.phone('avi', { path: 'schedule/avail' }), note = p.page.locator('.sch-av-note textarea'); await note.fill('טיוטה ישנה');
  await dana.app(hg => { const ws = hg.ui.addDays(hg.ui.weekStart(), 7); hg.store.put('avail', { id: `${ws}_emp-avi`, weekStart: ws, empId: 'emp-avi', marks: {}, note: 'מה שהוגש', submittedAt: new Date().toISOString(), submittedBy: 'x' }); return hg.store.sync(); });
  await p.page.reload(); await p.page.waitForSelector('.sch-av-note textarea'); await p.sync(); await p.page.getByText('בינתיים הוגשה גרסה אחרת').waitFor(); assert.equal(await note.inputValue(), 'טיוטה ישנה');
  await p.page.getByText('להציג את מה שהוגש').click(); await until(async () => (await note.inputValue()) === 'מה שהוגש', 'the newer one'); assert.equal(await p.page.getByText('בינתיים הוגשה').count(), 0);
  await note.fill('עוד משהו'); const drafts = () => p.page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('hg2:draft:')).length); assert.equal(await drafts(), 1); await p.app(hg => hg.store.logout()); assert.equal(await drafts(), 0); await p.close();
});

test('a narrow phone: nothing wider than the screen, the open tab is in sight', async () => {
  const s = await b.phone('dana', { width: 360, height: 640 });
  for (const r of ['schedule', 'schedule/types', 'orders/history', 'safety/report', 'docs', 'board', 'settings', 'home']) {
    await s.go(r); await nap(150); const m = await s.page.evaluate(() => { const t = document.querySelector('.tab.on'), q = t && t.getBoundingClientRect(); return { w: document.documentElement.scrollWidth, l: q ? q.left : 0, r: q ? q.right : 0 }; });
    assert.ok(m.w <= 360, `${r}: ${m.w}`); assert.ok(m.l >= -1 && m.r <= 361, `${r}: tab ${m.l}..${m.r}`);
  }
  await s.close();
});

test('whoever asked can change their mind', async () => {
  await ask(yossi, 3, 'אולי'); await yossi.page.locator('.sch-shift.mine').click(); await yossi.page.click('.modal >> text=ביטול הבקשה'); await closeSheet(yossi);
  await until(async () => (await swapRow('אולי')).status === 'cancelled', 'cancelled'); assert.ok(await b.row('assign', key(add(W[2], 3), 'morning', 'yossi')));
});

test('what staff can\'t do is not offered', async () => {
  await week(yossi, 2, 1);
  assert.equal(await yossi.page.locator('.wk-stat, .sch-more, .wk-hole, .sch-need').count(), 0); assert.doesNotMatch(await yossi.text('.tabs'), /משמרות/);
  await card(yossi, 'ערב').click(); await yossi.page.locator('.modal .li', { hasText: 'מאיה' }).waitFor(); // someone else's shift: who is there, nothing to press
  assert.equal(await yossi.page.locator('.sch-cand, .sch-swap-box').count(), 0); await closeSheet(yossi);
  await yossi.go('schedule/types'); await yossi.page.waitForSelector('.sch-tab-week'); assert.equal(await yossi.page.locator('.sch-type').count(), 0); // the address by hand
  await yossi.go('home'); assert.equal(await yossi.page.locator('.sch-mgrw').count(), 0);
});

test('clearing a week and undoing it brings back the open swap too', async () => {
  const d = add(W[5], 1);
  await b.server.seed([{ col: 'swaps', id: 'sw5', data: { assignId: key(d, 'morning', 'yossi'), date: d, shiftId: 'sht-morning', fromEmp: 'emp-yossi', toEmp: 'emp-maya', status: 'taken', note: 'מבחן', createdAt: '2026-01-01T00:00:00.000Z' } }]);
  await dana.sync(); await week(dana, 5); await dana.page.click('.sch-more'); await dana.page.click('text=ניקוי השבוע'); await dana.page.locator('.modal-actions .danger').click();
  await until(async () => (await b.row('swaps', 'sw5')).status === 'cancelled' && !(await b.row('assign', key(d, 'morning', 'yossi'))), 'the week to be empty');
  await dana.page.locator('.toast', { hasText: 'השבוע נוקה' }).locator('.toast-act').click();
  await until(async () => (await b.row('swaps', 'sw5')).status === 'taken' && await b.row('assign', key(d, 'morning', 'yossi')) && await b.row('assign', key(add(W[5], 2), 'evening', 'maya')), 'everything back');
});

test('copying last week, a note, and taking a published week back', async () => {
  await week(dana, 4); await dana.page.click('.sch-more'); await dana.page.click('text=העתקה מהשבוע הקודם'); await dana.page.locator('.modal', { hasText: 'הועתקו 2' }).waitFor(); await closeSheet(dana); await toast(dana, 'הועתקו 2');
  await until(async () => await b.row('assign', key(add(W[4], 1), 'morning', 'avi')) && await b.row('assign', key(add(W[4], 2), 'evening', 'maya')), 'the copies');
  await dana.page.click('.sch-more'); await dana.page.click('text=הודעה לצוות על השבוע'); await dana.page.fill('#f_note', 'סוגרים מוקדם'); await dana.page.locator('.modal-actions .primary').click();
  await until(async () => (await b.row('weeks', W[4]) || {}).note === 'סוגרים מוקדם', 'the note'); assert.ok(!(await b.row('weeks', W[4])).published);
  await week(maya, 5); await maya.page.waitForSelector('.wk-seg');
  await week(dana, 5); await dana.page.click('.sch-more'); await dana.page.click('text=ביטול הפרסום'); await has(maya, 'הסידור עוד לא פורסם');
});

test('kinds of shifts: a new one, its days, its place; and removing it with what was planned on it', async () => {
  await dana.go('schedule/types'); await dana.page.click('text=+ משמרת חדשה');
  await dana.page.fill('#f_name', 'בצקים'); await dana.page.fill('#f_start', '03:00'); await dana.page.fill('#f_end', '09:00'); await dana.page.locator('.kinds-form [aria-label^="יום שני, צריך"]').click(); await dana.page.locator('.kinds-open [aria-label="פחות"]').click(); await dana.page.locator('.modal-actions .primary').click();
  const t = await until(async () => (await b.rows('shiftTypes')).find(x => x.name === 'בצקים' && x.order === 1), 'the new kind, first in the day'); assert.deepEqual([t.start, t.end, t.need[1], t.need[2]], ['03:00', '09:00', 1, 2]);
  const box = dana.page.locator('.sch-type', { hasText: 'בצקים' }); await until(async () => (await b.row('shiftTypes', 'sht-night')).order === 4, 'the order of the day');
  await box.getByText('עריכה').click(); await dana.page.click('.kinds-more summary'); await dana.page.fill('#f_name', 'בצק'); await dana.page.locator('.modal-actions .primary').click();
  await until(async () => (await b.row('shiftTypes', t.id)).name === 'בצק', 'the new name'); assert.equal((await b.row('shiftTypes', t.id)).order, 1);
  await b.server.seed([{ col: 'assign', id: `${add(W[4], 3)}_${t.id}_emp-avi`, data: { date: add(W[4], 3), shiftId: t.id, empId: 'emp-avi' } }]); await dana.sync();
  await dana.page.locator('.sch-type', { hasText: 'בצק' }).getByText('עריכה').click(); await dana.page.click('.kinds-more summary'); await dana.page.click('.kinds-del'); await dana.page.click('.modal-actions .danger:not(.ghost)');
  await until(async () => !(await b.row('shiftTypes', t.id)) && !(await b.row('assign', `${add(W[4], 3)}_${t.id}_emp-avi`)), 'both gone');
});

test('hours: everyone their own, the manager the whole team and the file for the payroll', async () => {
  const to = async p => { await p.go('schedule/hours'); for (let i = 0; i < 2; i++) await p.page.click('.sch-arrow[aria-label="שבוע הבא"]'); };
  const hours = (await b.rows('assign')).filter(a => a.date >= W[2] && a.date <= add(W[2], 6) && a.empId === 'emp-yossi').length * 8;
  await to(yossi); assert.match(await yossi.text('.sch-kpis'), new RegExp(`^${hours}\\s`)); assert.equal(await yossi.page.locator('.sch-h-li').count(), 1);
  await to(dana); assert.equal(await dana.page.locator('.sch-h-li').count(), 4); assert.match(await dana.page.locator('.sch-h-li', { hasText: 'יוסי' }).innerText(), new RegExp(`${hours}\\s*שע׳`));
  const [file] = await Promise.all([dana.page.waitForEvent('download'), dana.page.click('text=CSV')]); assert.equal(file.suggestedFilename(), `hagvul-hours-${W[2]}_${add(W[2], 6)}.csv`);
});

test('no errors along the way', () => assert.deepEqual(b.problems, []));
