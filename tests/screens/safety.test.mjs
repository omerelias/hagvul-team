// Food safety, as the team uses it: marking checks, the temperature round, corrective actions, pest control,
// and the inspector's report with its list of corrections.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bakery, until, nap } from '../harness.mjs';

const H = 3600e3, ago = h => new Date(Date.now() - h * H).toISOString();
const day = (ts = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(ts); // yyyy-mm-dd at the bakery
const plus = (iso, n) => new Date(Date.parse(iso) + n * 24 * H).toISOString().slice(0, 10);
const work = day(Date.now() - 5 * H); // the work day starts at 05:00
const sunday = plus(work, -new Date(work).getUTCDay());
const log = (c, period = work) => `${period}_${c}`;

let b, dana, yossi, maya;
before(async () => {
  b = await bakery({ rows: [
    // marked more than a day ago by yossi; and one from before personal sign-in: a name without an id
    { col: 'checkLogs', id: log('chk-6', sunday), data: { period: sunday, checkId: 'chk-6', ok: true, by: 'יוסי', byId: 'emp-yossi', at: ago(30), note: '' } },
    { col: 'checkLogs', id: log('chk-7', work.slice(0, 7)), data: { period: work.slice(0, 7), checkId: 'chk-7', ok: true, by: 'יוסי', at: ago(1), note: '' } },
    { col: 'temps', id: 't-old', data: { fridgeId: 'frg-1', value: 4, by: 'יוסי', byId: 'emp-yossi', at: ago(8), action: '' } },
    { col: 'temps', id: 't-older', data: { fridgeId: 'frg-2', value: -20, by: 'מאיה', byId: 'emp-maya', at: ago(50), action: '' } },
    { col: 'pest', id: 'p-1', data: { date: plus(day(), -28), nextDate: plus(day(), 2), company: 'מדביר לדוגמה', phone: '050-0000000', findings: '', portal: false, by: 'דנה', byId: 'emp-dana' } },
  ] });
  [dana, yossi, maya] = await Promise.all(['dana', 'yossi', 'maya'].map(w => b.phone(w)));
});
after(() => b.close());

const row = (p, title) => p.page.locator('.m-safety .ck', { hasText: title });
// an area that is all done folds itself: open it to see its checks
const see = async (p, title) => { await until(async () => { if (await row(p, title).count()) return true; const d = p.page.locator('.all-done'); if (await d.count()) { await d.click(); return false; } const f = p.page.locator('.grp.all:not(:has(.ck-card)) .grp-head').first(); if (await f.count()) await f.click(); return false; }, title); return row(p, title); };
const sheet = p => p.page.locator('.modal').last();
const press = (p, name) => sheet(p).locator('button:not(.icon-btn)').and(p.page.getByRole('button', { name, exact: true })).click();
const closed = p => p.page.waitForFunction(() => !document.querySelector('.modal-back:not(.out)'));
const today = async p => { await p.go('home'); await p.go('safety'); await p.page.locator('.filt .chip', { hasText: 'הכול' }).click(); };

test('one tap marks a check; the others see who did it and are not offered to cancel', async () => {
  await today(yossi); await today(maya);
  await row(yossi, 'כל המוצרים מסומנים').click();
  const m = await until(() => b.row('checkLogs', log('chk-4')), 'the mark');
  assert.deepEqual([m.ok, m.by, m.byId], [true, 'יוסי', 'emp-yossi']);
  await maya.page.waitForSelector('.grp.all'); assert.match(await (await see(maya, 'כל המוצרים מסומנים')).locator('.by').innerText(), /יוסי/);
  await row(maya, 'כל המוצרים מסומנים').click(); // a tap that would have cancelled it
  const s = await sheet(maya).innerText();
  assert.match(s, /בוצע ע״י יוסי/); assert.match(s, /רק יוסי .*או מנהל/);
  assert.equal(await sheet(maya).getByText('מחיקת הסימון').count(), 0);
  assert.equal(await sheet(maya).getByRole('button', { name: 'שמירה', exact: true }).count(), 0);
  await press(maya, 'סגירה'); await closed(maya);
  assert.equal((await b.row('checkLogs', log('chk-4'))).by, 'יוסי');
});

test('cancelling your own mark, and undo brings back the very same one', async () => {
  const first = await b.row('checkLogs', log('chk-4'));
  await (await see(yossi, 'כל המוצרים מסומנים')).click();
  await until(async () => !(await b.row('checkLogs', log('chk-4'))), 'cancelled');
  await yossi.page.click('.toast-act:has-text("החזרה")');
  assert.deepEqual(await until(() => b.row('checkLogs', log('chk-4')), 'restored'), first);
});

test('a manager can cancel anyone\'s mark, and undo keeps the worker\'s name on it', async () => {
  await dana.sync(); await today(dana); await (await see(dana, 'כל המוצרים מסומנים')).click();
  await until(async () => !(await b.row('checkLogs', log('chk-4'))), 'cancelled');
  await dana.page.click('.toast-act:has-text("החזרה")');
  assert.equal((await until(() => b.row('checkLogs', log('chk-4')), 'restored')).by, 'יוסי');
});

test('after a day, and on old marks without an id, only a manager may cancel', async () => {
  for (const [title, why] of [['ניקוי מדפים', /עברה יממה/], ['הפשרה וניקוי יסודי', /רק מנהל/]]) {
    await row(yossi, title).click(); assert.match(await sheet(yossi).innerText(), why);
    assert.equal(await sheet(yossi).getByText('מחיקת הסימון').count(), 0);
    await sheet(yossi).locator('.modal-head .icon-btn').click(); await closed(yossi);
  }
  await row(dana, 'ניקוי מדפים').locator('.more').click(); await sheet(dana).getByText('מחיקת הסימון').click();
  await until(async () => !(await b.row('checkLogs', log('chk-6', sunday))), 'cancelled by the manager');
});

test('not ok: needs a few words, warns everyone, and anyone can write that it was fixed', async () => {
  await row(yossi, 'סבון, נייר ופח').locator('.more').click(); await press(yossi, 'לא תקין');
  assert.ok(await yossi.page.locator('.modal textarea.bad').count(), 'asked for words');
  await sheet(yossi).locator('textarea').fill('נגמר הסבון'); await press(yossi, 'לא תקין');
  await until(async () => (await b.row('checkLogs', log('chk-5')))?.ok === false, 'marked not ok');
  await maya.go('home'); await maya.page.locator('.m-safety.alert', { hasText: 'נגמר הסבון' }).click();
  await maya.page.locator('.m-safety .bad-li', { hasText: 'סבון' }).click();
  await sheet(maya).locator('textarea').fill('מולא מחדש'); await press(maya, 'תוקן');
  const l = await until(async () => { const x = await b.row('checkLogs', log('chk-5')); return x.ok && x; }, 'fixed');
  assert.equal(l.by, 'מאיה'); assert.equal(l.note, 'תוקן: מולא מחדש (היה: נגמר הסבון)');
});

test('a note on your own mark keeps its time; finishing the list is said once, quietly', async () => {
  const was = await b.row('checkLogs', log('chk-4'));
  await (await see(yossi, 'כל המוצרים מסומנים')).locator('.more').click(); await sheet(yossi).locator('textarea').fill('חוץ מהמדף העליון'); await press(yossi, 'שמירה');
  await until(async () => (await b.row('checkLogs', log('chk-4'))).note === 'חוץ מהמדף העליון', 'the note');
  assert.equal((await b.row('checkLogs', log('chk-4'))).at, was.at);
  for (const t of ['הרצפה נקייה', 'משטחי העבודה', 'כפפות וכיסויי']) { await row(yossi, t).click(); await nap(120); }
  await yossi.page.waitForSelector('.all-done'); await yossi.page.waitForSelector('.toast:has-text("כל הבדיקות של היום בוצעו")');
  await until(async () => (await b.rows('checkLogs')).filter(l => l.period === work && l.ok).length === 5, 'all five');
});

test('a temperature round from the home screen, with a reading out of range', async () => {
  await yossi.go('home');
  const w = yossi.page.locator('.m-safety.warn', { hasText: 'רישום' }).first(); await w.click();
  await sheet(yossi).locator('.pad-fr .chip', { hasText: 'מקרר הכנות' }).click();
  for (const k of ['3', '.', '5']) await sheet(yossi).getByRole('button', { name: k, exact: true }).click();
  assert.match(await sheet(yossi).locator('.pad-disp').getAttribute('class'), /ok/);
  await press(yossi, 'שמירה'); await yossi.page.waitForSelector('.pad-flash:has-text("מקרר הכנות")'); // on to the freezer, already with a minus
  for (const k of ['1', '2']) await sheet(yossi).locator('.key', { hasText: k }).first().click();
  await press(yossi, 'שמירה'); await sheet(yossi).getByText('חריגה בטמפרטורה').waitFor();
  await sheet(yossi).getByRole('button', { name: 'אחר כך' }).click(); await closed(yossi);
  const temps = await until(async () => { const r = (await b.rows('temps')).filter(t => !/^t-/.test(t.id)); return r.length === 2 && r; }, 'two readings');
  assert.deepEqual(temps.map(t => [t.fridgeId, t.value, t.by]).sort(), [['frg-1', 3.5, 'יוסי'], ['frg-2', -12, 'יוסי']]);
  // someone else writes what was done about it
  await maya.go('safety/temps'); await maya.page.locator('.m-safety .bad-li', { hasText: 'מקפיא' }).click();
  await sheet(maya).locator('.chip', { hasText: 'הוזמן טכנאי' }).click(); await press(maya, 'שמירה');
  await until(async () => (await b.rows('temps')).find(t => t.fridgeId === 'frg-2' && t.value === -12).action === 'הוזמן טכנאי', 'the action');
});

test('a wrong reading: its writer deletes it within six hours, others only see who wrote it', async () => {
  const open = async p => { await p.go('home'); await p.go('safety/temps'); await p.page.locator('.fr-head', { hasText: 'מקרר הכנות' }).click(); await sheet(p).locator('.li').nth(1).waitFor(); };
  const bins = p => sheet(p).locator('.li button[aria-label="מחיקה"]');
  await open(maya); assert.equal(await bins(maya).count(), 0); assert.match(await sheet(maya).innerText(), /יוסי[\s\S]*רק מנהל/);
  await open(dana); assert.equal(await bins(dana).count(), 2);
  await open(yossi); assert.equal(await bins(yossi).count(), 1); // not the one from 8 hours ago
  await bins(yossi).click(); await press(yossi, 'מחיקה');
  await until(async () => (await b.rows('temps')).filter(t => t.fridgeId === 'frg-1').length === 1, 'deleted'); assert.ok(await b.row('temps', 't-old'));
  for (const p of [dana, yossi, maya]) await p.go('home');
});

test('corrective actions: staff add, take and close them; only a manager deletes', async () => {
  await yossi.go('safety/actions'); await yossi.page.click('text=+ ליקוי / משימה');
  await yossi.page.fill('#f_title', 'להחליף נורה'); await press(yossi, 'שמירה');
  const a = await until(async () => (await b.rows('actions')).find(x => x.title === 'להחליף נורה'), 'the new one'); assert.equal(a.status, 'open');
  const card = p => p.page.locator('.act', { hasText: 'להחליף נורה' });
  await card(yossi).locator('.own').click(); await sheet(yossi).locator('.own-btn', { hasText: 'מאיה' }).click(); await closed(yossi);
  await until(async () => (await b.row('actions', a.id)).owner === 'emp-maya', 'the owner');
  await card(yossi).getByText('עריכה').click(); assert.equal(await sheet(yossi).getByText('מחיקה').count(), 0); await press(yossi, 'ביטול'); await closed(yossi);
  await maya.go('safety/actions'); await card(maya).getByRole('button', { name: 'בוצע', exact: true }).click(); await sheet(maya).locator('textarea').fill('הוחלפה'); await press(maya, 'בוצע');
  const done = await until(async () => { const x = await b.row('actions', a.id); return x.status === 'done' && x; }, 'closed'); assert.equal(done.doneBy, 'מאיה'); assert.equal(done.owner, 'emp-maya');
  await dana.go('safety/actions'); await dana.page.click('.done-box summary'); await dana.page.locator('.done-box .li', { hasText: 'נורה' }).getByText('החזרה').click();
  await until(async () => { const x = await b.row('actions', a.id); return x.status === 'open' && !x.doneBy && !x.doneById; }, 'reopened');
  await card(dana).getByText('עריכה').click(); await sheet(dana).getByText('מחיקה').click(); await press(dana, 'מחיקה'); await until(async () => !(await b.row('actions', a.id)), 'deleted');
  await closed(dana);
});

test('an edit saves only what was changed; one deleted meanwhile is not brought back', async () => {
  await dana.page.locator('.act', { hasText: 'ידית' }).getByText('עריכה').click(); await yossi.page.locator('.act', { hasText: 'ידית' }).getByText('עריכה').click();
  assert.equal(await sheet(yossi).locator('#f_title').count(), 0, 'the title and the date are for whoever opened it, or a manager');
  await sheet(dana).locator('#f_title').fill('להחליף ידית ומנעול'); await press(dana, 'שמירה'); await until(async () => /מנעול/.test((await b.row('actions', 'act-1')).title), 'the title');
  await yossi.sync(); await sheet(yossi).locator('textarea').fill('הוזמן חלק'); await press(yossi, 'שמירה');
  await until(async () => (await b.row('actions', 'act-1')).note === 'הוזמן חלק', 'the note'); assert.match((await b.row('actions', 'act-1')).title, /מנעול/);
  await b.server.seed([{ col: 'actions', id: 'act-x', data: { title: 'זמני', status: 'open' } }]);
  await b.server.sql("update public.hagvul_docs set rev = nextval('public.hagvul_rev') where id = 'act-x'");
  await yossi.page.locator('.act', { hasText: 'זמני' }).getByText('עריכה').click();
  await dana.sync(); await dana.app(hg => hg.store.remove('actions', 'act-x')); await dana.sync(); await yossi.sync();
  await sheet(yossi).locator('textarea').fill('מאוחר מדי'); await press(yossi, 'שמירה'); await yossi.page.waitForSelector('.toast:has-text("מישהו מחק")'); assert.equal(await b.row('actions', 'act-x'), null);
  await closed(yossi);
});

test('pest control: a visit, the upload mark, and a message with the address from the settings', async () => {
  await maya.go('safety/pest'); await maya.page.locator('.visit .portal-tg').click();
  assert.equal((await until(async () => { const v = await b.row('pest', 'p-1'); return v.portal && v; }, 'uploaded')).portalBy, 'מאיה');
  await maya.page.click('.pest-st .btn.wa'); const wa = decodeURIComponent((await maya.opened()).pop()); assert.match(wa, /\(רחוב הדוגמה 1\)/);
  await maya.page.click('text=+ רישום ביקור'); assert.equal(await maya.page.inputValue('#f_company'), 'מדביר לדוגמה'); await maya.page.fill('#f_findings', 'אין ממצאים'); await press(maya, 'שמירה');
  const v = await until(async () => (await b.rows('pest')).find(x => x.findings === 'אין ממצאים'), 'the visit'); assert.equal(v.by, 'מאיה');
  await maya.page.locator('.visit', { hasText: 'אין ממצאים' }).locator('[aria-label="עריכה"]').click(); assert.equal(await sheet(maya).getByText('מחיקת הביקור').count(), 0); await press(maya, 'ביטול'); await closed(maya);
  await dana.go('safety/pest'); await dana.page.locator('.visit', { hasText: 'אין ממצאים' }).locator('[aria-label="עריכה"]').click(); assert.equal(await sheet(dana).getByText('מחיקת הביקור').count(), 1); await press(dana, 'ביטול'); await closed(dana);
});

test('the lists of checks and fridges belong to managers', async () => {
  await yossi.go('safety'); assert.equal(await yossi.page.locator('.tab', { hasText: 'בדיקות' }).count(), 0);
  await yossi.go('safety/setup'); assert.match(await yossi.text(), /רק מנהלים/); assert.equal(await yossi.page.locator('.set-li:enabled').count(), 0);
  await yossi.go('safety/temps'); assert.equal(await yossi.page.locator('.ed').count(), 0); assert.equal(await yossi.page.getByText('+ מקרר').count(), 0);
  await dana.go('safety/setup'); await dana.page.click('text=+ בדיקה חדשה'); await dana.page.fill('#f_title', 'המשקל מכויל'); await press(dana, 'שמירה');
  const c = await until(async () => (await b.rows('checks')).find(x => x.title === 'המשקל מכויל'), 'the check'); assert.ok(c.createdAt);
  await yossi.go('safety'); await row(yossi, 'המשקל מכויל').waitFor();
  await dana.page.locator('.set-li', { hasText: 'המשקל' }).click(); await sheet(dana).getByText('מחיקת הבדיקה').click(); await press(dana, 'מחיקה'); await until(async () => !(await b.row('checks', c.id)), 'removed'); await closed(dana);
  await dana.go('safety/temps'); await dana.page.click('text=+ מקרר / מקפיא'); await dana.page.fill('#f_name', 'מקרר קטן'); await press(dana, 'שמירה');
  const f = await until(async () => (await b.rows('fridges')).find(x => x.name === 'מקרר קטן'), 'the fridge'); assert.deepEqual([f.min, f.max, f.order], [0, 5, 3]);
});

test('the inspector\'s report lists what was cancelled or changed, and nothing else', async () => {
  await maya.go('safety/report'); const rep = maya.page.locator('.rep');
  await rep.locator('.corr-t').waitFor(); const rows = await rep.locator('.corr-t tbody tr').allInnerTexts(), all = rows.join('\n');
  assert.match(await rep.innerText(), /רחוב הדוגמה 1/); assert.match(await rep.innerText(), /000000/);
  const one = re => { const r = rows.filter(x => re.test(x)); assert.equal(r.length, 1, re + '\n' + all); return r[0]; };
  assert.match(one(/ניקוי מדפים/), /דנה[\s\S]*הסימון בוטל[\s\S]*✓ בוצע · יוסי/);
  assert.match(one(/תוקן וסומן תקין/), /מאיה[\s\S]*סבון[\s\S]*✗ לא תקין · יוסי[\s\S]*נגמר הסבון/);
  assert.match(one(/ההערה שונתה/), /חוץ מהמדף העליון[\s\S]*בלי הערה/);
  assert.match(one(/הרישום נמחק/), /יוסי[\s\S]*מקרר הכנות[\s\S]*3\.5/);
  assert.equal(rows.filter(x => /הסימון בוטל · הוחזר/.test(x)).length, 2);
  assert.ok(!/הרצפה|טכנאי|מקפיא/.test(all), 'first marks, new readings and actions are not corrections'); assert.equal(rows.length, 6);
  assert.match(await rep.innerText(), /יומן התיקונים נשמר מ-/); // the seeded marks are older than the history, and it says so
  await maya.page.emulateMedia({ media: 'print' }); assert.ok(await rep.locator('.corr-t').isVisible()); assert.ok(!(await maya.page.locator('.rep-ctrl').isVisible())); await maya.page.emulateMedia({ media: 'screen' });
  // the same for one check, in its sheet
  await today(maya); await maya.page.locator('.all-done').click(); await (await see(maya, 'סבון, נייר')).locator('.more').click(); await sheet(maya).locator('.ck-hist-li', { hasText: 'תוקן' }).waitFor(); await sheet(maya).locator('.icon-btn').click(); await closed(maya);
});

test('without internet the report still opens and says what is missing; it fills in when the connection is back', async () => {
  await yossi.go('safety'); await yossi.online(false);
  await yossi.go('safety/report'); await yossi.page.locator('.rep .rh').waitFor(); await yossi.page.locator('.corr:has-text("לא נטענה")').waitFor();
  await yossi.online(true); await yossi.page.locator('.rep .corr-t').waitFor();
});

test('the print button waits for the corrections; missing facts about the bakery leave no empty words', async () => {
  await b.server.sql("update public.hagvul_docs set data = '{}', rev = nextval('public.hagvul_rev') where col = 'settings' and id = 'business'"); await dana.sync();
  await dana.app(() => { window.__prints = []; window.print = () => window.__prints.push(!!document.querySelector('.rep .corr-t')); });
  b.server.net.delay = 700; await dana.go('safety/report'); await dana.page.click('text=הדפסה / PDF');
  await until(() => dana.app(() => window.__prints.length), 'printing'); b.server.net.delay = 0; assert.deepEqual(await dana.app(() => window.__prints), [true]);
  const t = await dana.text('.rep'); assert.ok(!/רישיון יצרן|undefined|null|\(\)/.test(t)); assert.match(t, /4\. ליקויים מביקורת משרד הבריאות ופעולות/);
  await dana.go('safety/actions'); assert.ok(!/לשכה|undefined/.test(await dana.text('.act-head')));
});

test('tapped and un-tapped without reception over a report nobody here saw: the report stays, without scolding', async () => {
  await Promise.all([dana, yossi, maya].map(p => p.sync())); const free = await dana.app((hg, w) => hg.store.list('checks').filter(c => (!c.freq || c.freq === 'daily')).map(c => c.id).find(id => !hg.store.get('checkLogs', `${w}_${id}`)) || hg.store.list('checks').find(c => !c.freq || c.freq === 'daily').id, work);
  const id = log(free); await dana.app((hg, id) => { if (hg.store.get('checkLogs', id)) hg.store.remove('checkLogs', id); return hg.store.sync(); }, id); await dana.app((hg, id) => { if (hg.store.get('checkLogs', id)) hg.store.remove('checkLogs', id); return hg.store.sync(); }, id); assert.equal(await b.row('checkLogs', id), null);
  const title = await dana.app((hg, c) => hg.store.get('checks', c).title, free); await maya.sync();
  for (const p of [dana, maya]) { await p.go('safety'); await p.page.locator('.filt .chip').first().click(); await (await see(p, title)).waitFor(); await p.online(false); }
  await yossi.app((hg, [id, w, c]) => { hg.store.put('checkLogs', { id, period: w, checkId: c, ok: false, note: 'נזילה', at: new Date().toISOString() }); return hg.store.sync(); }, [id, work, free]);
  for (const p of [dana, maya]) { await p.app(hg => { hg.refused = 0; hg.store.on('refused', () => hg.refused++); }); await (await see(p, title)).click(); await nap(200); await (await see(p, title)).click(); await nap(200); await p.online(true); await p.sync(); assert.equal(await p.app(hg => hg.refused), 0); }
  let d = await b.row('checkLogs', id); assert.equal(d.ok, false); assert.equal(d.byId, 'emp-yossi'); assert.equal(d.note, 'נזילה');
  // maya knows now: fixes it without reception, cancels, puts it back -> fixed, with the report underneath
  await maya.sync(); await nap(300); await maya.online(false); await (await see(maya, title)).click(); await maya.page.locator('.modal-actions .primary').click(); await maya.page.waitForSelector('.modal-back', { state: 'detached' });
  await (await see(maya, title)).click(); await maya.page.locator('.toast', { hasText: 'הסימון בוטל' }).locator('.toast-act').click(); await nap(200); await maya.online(true); await maya.sync();
  d = await b.row('checkLogs', id); assert.equal(d.ok, true); assert.equal(d.byId, 'emp-maya'); assert.equal(d.prev.byId, 'emp-yossi');
  // the manager cancels the fix: the report is back, and the corrections say it that way
  await dana.sync(); await nap(300); await (await see(dana, title)).click(); await until(async () => { const r = await b.row('checkLogs', id); return r && r.ok === false && r.byId === 'emp-yossi'; }, 'the report');
  await dana.sync(); await nap(300); await (await see(dana, title)).click(); await dana.page.locator('.ck-hist', { hasText: 'וחזר מה שרשם/ה יוסי: לא תקין' }).waitFor(); await dana.page.keyboard.press('Escape');
});
test('no errors along the way', () => assert.deepEqual(b.problems, []));
