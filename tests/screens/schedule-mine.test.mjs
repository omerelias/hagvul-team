// The employee's side of the schedule: my shifts, "got it", the calendar, a swap step by step, handing in constraints,
// and the icon on the home screen.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bakery, until, nap } from '../harness.mjs';

const pad = n => String(n).padStart(2, '0');
const add = (iso, n) => { const [y, m, d] = iso.split('-').map(Number), x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const [y0, m0, d0] = today.split('-').map(Number);
const W = [0, 1, 2, 3].map(n => add(today, 7 * n - new Date(y0, m0 - 1, d0).getDay())), D = n => add(W[1], n);
const dm = iso => `${+iso.slice(8)}.${+iso.slice(5, 7)}`;
const key = (date, type, emp) => `${date}_sht-${type}_emp-${emp}`;
const shift = (date, type, emp) => ({ col: 'assign', id: key(date, type, emp), data: { date, shiftId: 'sht-' + type, empId: 'emp-' + emp } });
const emp = (id, name, phone) => ({ col: 'employees', id: 'emp-' + id, data: { name, role: 'staff', active: true, jobs: [], phone } });
const still = { reducedMotion: 'reduce' }, IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

let b, dana, yossi, maya;
before(async () => {
  b = await bakery({ rows: [emp('avi', 'אבי', '050-0000001'), emp('noa', 'נועה', '050-0000002'), emp('tal', 'טל', '050-0000004'), { col: 'employees', id: 'emp-gal', data: { name: 'גל', role: 'manager', active: true, jobs: [], phone: '050-0000003', maxShifts: 0 } },
    { col: 'weeks', id: W[1], data: { published: true, publishedAt: '2026-01-01T00:00:00.000Z', note: 'מגיעים רבע שעה לפני', 'told_emp-dana': '3sht-morning@06:00-14:00~2026-01-01T00:00:00.000Z~' } },
    shift(D(0), 'morning', 'yossi'), shift(D(0), 'morning', 'maya'), shift(D(0), 'morning', 'avi'), shift(D(2), 'night', 'yossi'), shift(D(4), 'evening', 'yossi'), shift(D(3), 'morning', 'dana'),
    shift(add(W[2], 1), 'morning', 'yossi'), // a draft: nobody but the manager may know
    { col: 'avail', id: `${W[1]}_emp-yossi`, data: { weekStart: W[1], empId: 'emp-yossi', marks: { [`${D(5)}|sht-morning`]: 'no', [`${D(1)}|sht-evening`]: 'prefer' }, note: '', submittedAt: '2026-01-01T08:00:00.000Z' } }] });
  dana = await b.phone('dana', still); yossi = await b.phone('yossi', still); maya = await b.phone('maya', still);
});
after(() => b.close());

const mine = async (p, ws = W[1]) => { await p.go('home'); await p.page.locator('.quick, #view').getByText('הסידור שלי', { exact: true }).first().click(); await p.go('schedule/week/' + ws); await p.page.waitForSelector('.sch-tab-week'); };
const row = (p, d) => p.page.locator(`.mn-row[data-date="${d}"]`);
const close = async p => { for (let n = await p.page.locator('.modal-back:not(.out)').count(); n; n--) await p.page.locator('.modal-back:not(.out) .modal-head .icon-btn').last().click(); await p.page.waitForSelector('.modal-back', { state: 'detached' }); };
const sent = async p => decodeURIComponent((await p.opened()).at(-1) || '');
const swapRow = async () => (await b.rows('swaps'))[0] || {};

test('my shifts: when, with whom, the days off, the note; a week in the making stays quiet', async () => {
  await mine(yossi);
  assert.equal(await yossi.page.locator('.mn-row').count(), 3);
  const t = (await row(yossi, D(0)).innerText()).replace(/\s+/g, ' '); assert.match(t, new RegExp(`ראשון ${dm(D(0)).replace('.', '\\.')}`)); assert.match(t, /06:00–14:00/); assert.match(t, /עם אבי ומאיה/);
  assert.match(await row(yossi, D(4)).innerText(), /בינתיים רק השם שלך/);
  assert.match(await yossi.text('.mn-card'), /ימים חופשיים: שני, רביעי, שישי ושבת/); assert.match(await yossi.text('.mn-card'), /3 משמרות · 21 שעות/);
  await yossi.page.getByText('מגיעים רבע שעה לפני').waitFor();
  await row(yossi, D(0)).locator('.mn-row-main').click(); await yossi.page.locator('.modal .li', { hasText: 'מאיה' }).waitFor(); await close(yossi);
  await mine(yossi, W[2]); await yossi.page.getByText('הסידור עוד לא פורסם').waitFor(); assert.equal(await row(yossi, add(W[2], 1)).count(), 0);
  await mine(maya, W[1]); assert.equal(await maya.page.locator('.mn-row').count(), 1);
});

test('"got it": from the home screen, thanks, and gone; a manager sees no such card for their own work', async () => {
  await yossi.go('home'); const c = yossi.page.locator('.mn-week'); assert.match(await c.innerText(), /הסידור שלך מוכן/); assert.equal(await c.locator('.mn-brief > div').count(), 3);
  assert.equal(await yossi.page.evaluate(() => !!document.querySelector('.hero').compareDocumentPosition(document.querySelector('.mn-week')) && document.querySelector('.mn-week').getBoundingClientRect().top < document.querySelector('.hero').getBoundingClientRect().bottom + 40), true, 'first thing under the greeting');
  await c.getByText('קיבלתי').click(); await yossi.page.getByText('תודה, רשמנו שקיבלת').waitFor();
  await until(async () => (await b.row('avail', `${W[1]}_emp-yossi`)).seen, 'the confirmation'); assert.equal((await b.row('avail', `${W[1]}_emp-yossi`)).marks[`${D(5)}|sht-morning`], 'no', 'the constraints stay');
  await until(async () => (await yossi.page.locator('.mn-week').count()) === 0, 'the card to go');
  await mine(yossi); await yossi.page.getByText('אישרת שקיבלת').waitFor();
  await dana.go('home'); assert.equal(await dana.page.locator('.mn-week').count(), 0);
});

test('a change after that comes back in orange with exactly what is different', async () => {
  await yossi.go('home');
  await dana.app((hg, [gone, d]) => { hg.store.remove('assign', gone); hg.store.put('assign', { id: d + '_sht-evening_emp-yossi', date: d, shiftId: 'sht-evening', empId: 'emp-yossi' }); }, [key(D(4), 'evening', 'yossi'), D(5)]);
  const c = yossi.page.locator('.mn-week.changed'); await c.waitFor({ timeout: 15000 }); await until(async () => (await c.locator('.mn-diff').count()) === 2, 'both changes');
  assert.match(await c.locator('.mn-diff.add').innerText(), /נוספה\s*שישי/s); assert.match(await c.locator('.mn-diff.rem').innerText(), /ירדה.*חמישי/s);
  await c.getByText('משהו לא מסתדר').click(); await yossi.page.waitForSelector('.mn-row'); await yossi.page.locator('.mn-week.changed').getByText('קיבלתי').click();
  await until(async () => (await yossi.page.locator('.mn-week').count()) === 0, 'the card to go');
});

test('a manager with shifts hears only about what a colleague changed', async () => {
  const put = (p, d) => p.app((hg, x) => hg.store.put('assign', { id: x + '_sht-evening_emp-dana', date: x, shiftId: 'sht-evening', empId: 'emp-dana' }), d), c = dana.page.locator('.mn-week');
  await put(dana, D(1)); await until(() => b.row('assign', key(D(1), 'evening', 'dana')), 'her own change'); await dana.go('home'); await nap(300); assert.equal(await c.count(), 0, 'she did it herself');
  const gal = await b.phone('gal', still); await put(gal, D(5)); await c.waitFor({ timeout: 15000 }); assert.match(await c.innerText(), /המשמרות שלך השתנו/); await gal.close();
  await c.getByText('קיבלתי').click(); await until(async () => (await c.count()) === 0, 'the card to go');
});

test('the calendar: a file with the right times, and the same shift always under the same name', async () => {
  await mine(yossi); await yossi.page.evaluate(() => { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); });
  await yossi.page.getByText('הוספה ליומן').first().click();
  const [file] = await Promise.all([yossi.page.waitForEvent('download'), yossi.page.getByText('כל 3 המשמרות').click()]);
  assert.equal(file.suggestedFilename(), `shifts-${D(0)}.ics`);
  const raw = readFileSync(await file.path(), 'utf8').replace(/^\uFEFF/, ''), text = raw.replace(/\r\n /g, '');
  assert.ok(raw.startsWith('BEGIN:VCALENDAR\r\n') && raw.endsWith('END:VCALENDAR\r\n')); assert.ok(!/[^\r]\n/.test(raw)); assert.ok(raw.split('\r\n').every(l => Buffer.byteLength(l) <= 75), 'folded');
  assert.equal(text.match(/BEGIN:VEVENT/g).length, 3); assert.equal(text.match(/TRIGGER:-PT1H/g).length, 3); assert.ok(text.includes(`UID:${D(0)}-sht-morning@hagvul-team`));
  const at = (d, t) => new Date(new Date(`${d}T${t}:00Z`).getTime() - zone(d)).toISOString().replace(/[-:]|\.\d+/g, '');
  const zone = d => { const x = new Date(`${d}T12:00:00Z`); return new Date(x.toLocaleString('sv', { timeZone: 'Asia/Jerusalem' }).replace(' ', 'T') + 'Z') - x; };
  assert.ok(text.includes(`DTSTART:${at(D(0), '06:00')}\r\nDTEND:${at(D(0), '14:00')}`)); assert.ok(text.includes(`DTEND:${at(D(3), '03:00')}`), 'the night ends on the next day');
  assert.match(text, /DESCRIPTION:עם אבי ומאיה/);
  await yossi.page.locator('.mn-cal-row').first().getByText('יומן גוגל').click(); const g = new URL((await yossi.opened()).at(-1)); assert.equal(g.host, 'calendar.google.com'); assert.equal(g.searchParams.get('dates'), `${at(D(0), '06:00')}/${at(D(0), '14:00')}`);
  await close(yossi);
});

test('the calendar on a phone that shares files: handed over inside the tap, closing it is not an error', async () => {
  await yossi.page.evaluate(() => { window.__shared = []; Object.defineProperty(navigator, 'canShare', { value: d => !!d.files, configurable: true }); Object.defineProperty(navigator, 'share', { value: d => { window.__shared.push({ name: d.files[0].name, type: d.files[0].type, tap: navigator.userActivation.isActive }); return Promise.reject(new DOMException('x', 'AbortError')); }, configurable: true }); });
  await yossi.page.getByText('הקובץ ירד').waitFor({ state: 'detached' });
  await yossi.page.getByText('הוספה ליומן').first().click(); await yossi.page.locator('.mn-cal-row').nth(1).getByText('הוספה', { exact: true }).click(); await nap(200);
  assert.deepEqual(await yossi.page.evaluate(() => window.__shared), [{ name: `shifts-${D(2)}.ics`, type: 'text/calendar', tap: true }]); assert.equal(await yossi.page.getByText('הקובץ ירד').count(), 0); await close(yossi);
});

test('a swap: at every step the right person to tell, and it says only what is true', async () => {
  await row(yossi, D(0)).getByText('לא מסתדר לי').click(); await yossi.page.fill('.mn-swap textarea', 'יש לי מבחן'); await yossi.page.getByText('לבקש החלפה').click();
  const sheet = p => p.page.locator('.modal .mn-swap').last(); await sheet(yossi).getByText('מחפשים מי יחליף').waitFor();
  assert.deepEqual(await sheet(yossi).locator('.mn-ask-row b').allInnerTexts().then(a => a.sort()), ['דנה', 'טל', 'נועה'], 'only who is free that day');
  await sheet(yossi).getByText('לשלוח לקבוצה').click(); let t = await sent(yossi); assert.match(t, /06:00-14:00/); assert.match(t, /יש לי מבחן/); assert.match(t, /schedule\/swaps/); assert.ok(!/wa\.me\/\d/.test(t));
  await sheet(yossi).locator('.mn-ask-row', { hasText: 'נועה' }).getByText('לבקש').click(); assert.match(await sent(yossi), /972500000002.*היי נועה/s); await close(yossi);
  assert.match(await row(yossi, D(0)).innerText(), /מחפשים מי יחליף/);
  const noa = await b.phone('noa', still); await noa.go('schedule/swaps'); await noa.page.getByText('אני אקח').click(); await sheet(noa).getByText('לקחת את המשמרת').waitFor();
  const btns = await sheet(noa).locator('.btn').allInnerTexts(); assert.match(btns[0], /לבקש אישור/); assert.match(btns[1], /לספר ליוסי/);
  await sheet(noa).getByText('לבקש אישור').first().click(); assert.match(await sent(noa), /מחכה לאישור/); assert.ok(await b.row('assign', key(D(0), 'morning', 'yossi')), 'nothing moved yet'); await close(noa);
  await yossi.go('home'); await yossi.page.locator('.mn-swaps').getByText('נועה במקומך · מחכה לאישור').waitFor();
  await dana.go('home'); await dana.page.getByText('אישור', { exact: true }).click(); await sheet(dana).getByText('ההחלפה אושרה').waitFor(); await until(() => b.row('assign', key(D(0), 'morning', 'noa')), 'the shift to move');
  await sheet(dana).getByText('לספר לנועה').click(); assert.match(await sent(dana), /המשמרת עכשיו שלך/); await sheet(dana).getByText('לספר ליוסי').click(); assert.match(await sent(dana), /נועה במקומך/); await close(dana);
  assert.equal((await swapRow()).status, 'approved'); await noa.close();
});

test('an approved swap shows once until it is put aside, also after a reload', async () => {
  const c = yossi.page.locator('.mn-swaps'); await c.getByText('ההחלפה אושרה · נועה במקומך').waitFor({ timeout: 15000 }); assert.equal(await yossi.page.locator('.mn-week').count(), 0, 'not a second card about the same thing');
  await c.getByText('הבנתי').click(); await c.waitFor({ state: 'detached' }); await until(async () => !!(await b.row('avail', `${W[1]}_emp-yossi`)).seen, 'known');
  await yossi.page.reload(); await yossi.page.waitForSelector('.hero-hi'); await nap(500); assert.equal(await yossi.page.locator('.mn-swaps, .mn-week').count(), 0);
});

test('constraints of a week that is already out: said so, my shifts are marked and lead to a swap, no "!" on the tab', async () => {
  await yossi.go('schedule/avail'); await yossi.page.getByText('כבר פורסם').first().waitFor(); assert.equal(await yossi.page.locator('.mn-av-mine').count(), 2);
  assert.ok(!(await yossi.text('.tabs')).includes('!')); await yossi.page.locator('.mn-av-mine').first().click(); await yossi.page.waitForSelector('.modal .sch-swap-box, .modal .li'); await close(yossi);
});

test('constraints in a tap: like last week, or no limits at all, and what happens next', async () => {
  const next = async p => { await p.go('schedule/avail'); await p.page.click('.sch-arrow[aria-label="שבוע הבא"]'); }, id = `${W[2]}_emp-`;
  await next(yossi); await yossi.page.getByText('כמו בשבוע שעבר').click(); assert.equal(await yossi.page.locator('.sch-av-cell.no').count(), 1); await yossi.page.getByText('הגשה', { exact: true }).click();
  await yossi.page.locator('.mn-av-after', { hasText: 'קיבלנו, תודה.' }).waitFor(); const r = await until(() => b.row('avail', id + 'yossi'), 'the constraints'); assert.deepEqual(r.marks, { [`${add(W[2], 5)}|sht-morning`]: 'no', [`${add(W[2], 1)}|sht-evening`]: 'prefer' });
  await next(maya); await maya.page.getByText('אין לי מגבלות').click(); await until(async () => ((await b.row('avail', id + 'maya')) || {}).submittedAt, 'the answer');
  await maya.page.locator('.toast-act', { hasText: 'ביטול' }).click(); await until(async () => !(await b.row('avail', id + 'maya')).submittedAt, 'taken back'); await maya.page.getByText('אין לי מגבלות').click(); await until(async () => (await b.row('avail', id + 'maya')).submittedAt, 'the answer again');
});

test('a manager: who answered comes first, one name after the other, and a reminder with a personal link', async () => {
  await dana.go('schedule/avail'); await dana.page.click('.sch-arrow[aria-label="שבוע הבא"]'); await dana.page.getByText('מי ענה · 2/6').waitFor(); assert.equal(await dana.page.locator('.mn-fold[open]').count(), 0);
  await until(async () => (await dana.page.locator('.sch-sub-li', { hasText: 'טל' }).innerText()).includes('עוד בלי האפליקציה'), 'who has no phone in yet'); await nap(600);
  await dana.page.locator('.sch-sub-li', { hasText: 'טל' }).getByText('תזכורת').click(); const t = await sent(dana); assert.match(t, /#j=/); assert.match(t, new RegExp('schedule/avail/' + W[2])); assert.match(t, /לענות לי כאן בהודעה/);
  await dana.page.locator('.sch-sub-who', { hasText: 'אבי' }).click(); await dana.page.locator('.sch-av-cell:not([disabled])').first().click(); await dana.page.getByText('הגשה', { exact: true }).click();
  await until(async () => /נועה|טל/.test(await dana.text('.mn-av-top')), 'the next name'); const r = await until(() => b.row('avail', `${W[2]}_emp-avi`), 'in their name'); assert.equal(Object.values(r.marks)[0], 'no'); assert.equal(r.submittedBy, 'דנה');
  await dana.page.getByText('אין מגבלות').click(); await dana.page.getByText('אין מגבלות').click(); await dana.page.getByText('מי ענה · 5/6').waitFor();
});

test('an iPhone: a small card, not a sheet over the shifts; the steps come with the code; "not now" is remembered', async () => {
  const p = await b.phone('maya', { ...still, userAgent: IPHONE }); assert.equal(await p.page.locator('.modal').count(), 0);
  await p.page.locator('.mn-install-main').click(); assert.match(await p.text('.modal .code-big'), /^[A-Z0-9]{5}-[A-Z0-9]{5}$/); await close(p);
  await p.page.reload(); await p.page.locator('.mn-install-main').click(); await p.page.waitForSelector('.modal .code-big'); await close(p); // the first code is gone from memory: a new one
  await p.page.locator('.mn-install [aria-label="לא עכשיו"]').click(); await p.page.reload(); await p.page.waitForSelector('.hero-hi'); await nap(300); assert.equal(await p.page.locator('.mn-install').count(), 0); await p.close();
  assert.equal(await maya.page.locator('.mn-install').count(), 0);
});

test('getting in: the code out of a whole copied message, and words to send when there is none', async () => {
  const p = await b.phone('', { ...still, permissions: ['clipboard-read', 'clipboard-write'] });
  await p.page.click('.who-nocode'); assert.match(await sent(p), /^https:\/\/wa\.me\/\?text=.*קישור אישי/s);
  const say = t => p.page.evaluate(x => navigator.clipboard.writeText(x), t);
  await say('שלום, מה נשמע'); await p.page.getByText('הדבקה').click(); await p.page.waitForSelector('.who-msg:has-text("לא מצאנו קוד")');
  await say(`היי מאיה\nhttps://example.com/#j=${await b.server.code('emp-maya')}&e=emp-maya\nלהתראות`); await p.page.getByText('הדבקה').click(); await p.page.waitForSelector('.hero-hi:has-text("מאיה")'); await p.close();
});

test('360px wide: nothing wider than the screen, everything big enough for a thumb', async () => {
  const p = await b.phone('yossi', { ...still, width: 360, height: 740 }); await mine(p); await p.page.waitForSelector('.mn-row');
  for (const go of [() => mine(p), () => p.go('schedule/avail'), () => p.go('schedule/swaps'), () => p.go('home')]) {
    await go(); await nap(150);
    const r = await p.page.evaluate(() => ({ w: document.documentElement.scrollWidth, small: [...document.querySelectorAll('[class*="mn-"] button, button[class*="mn-"]')].filter(x => { const q = x.getBoundingClientRect(); return q.width && (q.height < 41.5 || q.width < 41.5); }).map(x => x.className + ' ' + x.innerText) }));
    assert.ok(r.w <= 360, `${r.w}`); assert.deepEqual(r.small, []);
  }
  await p.close();
});

test('no errors along the way', () => assert.deepEqual(b.problems, []));
