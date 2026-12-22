// The team board, as the people of the bakery use it: dana (manager), yossi and maya (staff), each on their own phone.
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { bakery, until, nap } from '../harness.mjs';

const hoursAgo = n => new Date(Date.now() - n * 3600e3).toISOString();
const seed = [
  { col: 'posts', id: 'sys', data: { kind: 'note', text: 'ברוכים הבאים ללוח', by: 'המאפייה', byId: 'system', at: hoursAgo(200), acks: [], pinned: false } },
  { col: 'posts', id: 'old', data: { kind: 'note', text: 'הודעה מהגרסה הישנה', by: 'יוסי', at: hoursAgo(300) } }, // before byId and acks existed
];
let b, dana, yossi, maya;
before(async () => {
  b = await bakery({ rows: seed }); [dana, yossi, maya] = await Promise.all([b.phone('dana'), b.phone('yossi'), b.phone('maya')]);
  for (const p of [dana, yossi, maya]) await p.app(hg => { window.__refused = []; hg.store.on('refused', l => window.__refused.push(...l)); setInterval(() => hg.store.sync(), 400); }); // (stands in for the live channel, so nobody waits for the next poll)
});
after(() => b.close());
beforeEach(async () => { for (const p of [dana, yossi, maya]) await p.go('board'); });

const card = (x, text) => x.page.locator('.bd-post', { hasText: text });
const kind = (x, label) => x.page.locator('.bd-kind', { hasText: label }).click();
const send = x => x.page.click('.bd-post-btn');
async function write(x, text, label = 'הודעה') { await kind(x, label); await x.page.fill('.bd-ta', text); await send(x); return onServer(text); }
const onServer = text => until(async () => (await b.rows('posts')).find(p => p.text.includes(text)), `"${text}" on the server`);
const post = id => b.row('posts', id);
async function menu(x, text) { await card(x, text).locator('.bd-more').click(); await x.page.waitForSelector('.bd-menu'); return x.page.locator('.bd-menu-item').allInnerTexts(); }
const pick = (x, label) => x.page.locator('.bd-menu-item', { hasText: label }).click();
const shut = async x => { await x.page.keyboard.press('Escape'); await x.page.waitForSelector('.modal-back', { state: 'detached' }); };
const act = (x, label) => x.page.locator('.toast-act', { hasText: label }).click();
const ok = x => x.page.locator('.modal-actions .btn').last().click();

test('a note reaches everyone; two people who mark "ראיתי" at the same moment are both counted; each takes back only their own', async () => {
  const { id } = await write(yossi, 'הגיע מגש חדש');
  await card(dana, 'הגיע מגש חדש').waitFor(); await card(maya, 'הגיע מגש חדש').waitFor();
  assert.equal(await card(yossi, 'הגיע מגש חדש').locator('.bd-ack').count(), 0, 'nobody marks their own post');
  await maya.online(false); // maya marks while she has no internet, dana marks at the same time
  await card(maya, 'הגיע מגש חדש').locator('.bd-ack').click(); await card(dana, 'הגיע מגש חדש').locator('.bd-ack').click();
  await until(async () => (await post(id)).acks.length === 1, 'the first mark'); await maya.online(true);
  await until(async () => (await post(id)).acks.length === 2, 'both marks');
  await card(yossi, 'ראו: ').filter({ hasText: 'דנה, מאיה' }).waitFor();
  await card(yossi, 'הגיע מגש חדש').locator('.bd-stack').click(); await yossi.page.waitForSelector('.bd-seen >> text=כל הצוות ראה'); await shut(yossi);
  await card(maya, 'הגיע מגש חדש').locator('.bd-ack.on').click();
  await until(async () => (await post(id)).acks.join() === 'emp-dana', 'only maya taken out');
});

test('what is offered on a post: its writer edits and deletes, a manager also pins, others neither', async () => {
  await write(yossi, 'של יוסי'); await card(maya, 'של יוסי').waitFor(); await card(dana, 'של יוסי').waitFor();
  const has = (list, re) => list.some(t => re.test(t));
  for (const [who, text, pin, edit] of [[yossi, 'של יוסי', false, true], [maya, 'של יוסי', false, false], [dana, 'של יוסי', true, true],
    [maya, 'ברוכים הבאים', false, false], [dana, 'ברוכים הבאים', true, true], [yossi, 'הגרסה הישנה', false, false]]) {
    const m = await menu(who, text); await shut(who);
    assert.deepEqual([has(m, /נעיצה|לנעוץ/), has(m, /עריכה/), has(m, /מחיקה/)], [pin, edit, edit], `${who.who} on "${text}"`);
  }
  await card(maya, 'הגרסה הישנה').locator('.bd-ack').click(); // a post from before this list existed
  await until(async () => ((await post('old')).acks || []).join() === 'emp-maya', 'a mark on an old post');
});

test('a manager pins a post and it opens the board on every phone, until it is unpinned', async () => {
  const { id } = await write(maya, 'קוד חדש לדלת'); await write(yossi, 'משהו מאוחר יותר'); await card(dana, 'קוד חדש').waitFor();
  await menu(dana, 'קוד חדש'); await pick(dana, 'לנעוץ'); await until(async () => (await post(id)).pinned === true, 'pinned');
  await until(async () => /קוד חדש/.test(await yossi.page.locator('.bd-post').first().innerText()), 'first on another phone');
  await menu(dana, 'קוד חדש'); await pick(dana, 'לבטל נעיצה'); await until(async () => (await post(id)).pinned === false, 'unpinned');
});

test('editing: the writer, or a manager (and then it says who); the writer stays the writer', async () => {
  const { id } = await write(yossi, 'פותחים מחר בשש'); await card(dana, 'פותחים מחר').waitFor();
  await menu(yossi, 'פותחים מחר'); await pick(yossi, 'עריכה'); await yossi.page.fill('#f_text', 'פותחים מחר בשבע'); await ok(yossi);
  await until(async () => (await post(id)).text === 'פותחים מחר בשבע', 'the edit'); await card(dana, 'בשבע').waitFor();
  assert.match(await card(yossi, 'בשבע').locator('.bd-edited').innerText(), /נערך$/);
  await menu(dana, 'בשבע'); await pick(dana, 'עריכה'); await dana.page.fill('#f_text', 'פותחים מחר בשמונה'); await ok(dana);
  await card(yossi, 'בשמונה').locator('text=נערך ע״י דנה').waitFor();
  const p = await post(id); assert.equal(p.byId, 'emp-yossi'); assert.equal(p.by, 'יוסי');
});

test('two people edit different parts of the same handoff: both survive. A post deleted meanwhile does not come back', async () => {
  await kind(maya, 'מסירת משמרת'); await maya.page.fill('[data-key=done]', 'בצק תופח'); await maya.page.fill('[data-key=todo]', 'לכבות אורות'); await send(maya);
  const { id } = await onServer('בצק תופח'); await card(dana, 'בצק תופח').waitFor();
  await menu(maya, 'בצק תופח'); await pick(maya, 'עריכה'); await maya.page.fill('#f_todo', 'לכבות אורות ותנור');
  await menu(dana, 'בצק תופח'); await pick(dana, 'עריכה'); await dana.page.fill('#f_done', 'בצק תופח ושני מגשים'); await ok(dana);
  await until(() => maya.app((hg, i) => /שני מגשים/.test(hg.store.get('posts', i).done), id), 'the first edit on the second phone'); await ok(maya);
  await until(async () => { const p = await post(id); return p.done === 'בצק תופח ושני מגשים' && p.todo === 'לכבות אורות ותנור' && /שני מגשים[\s\S]*ותנור/.test(p.text); }, 'both edits');
  await menu(maya, 'בצק תופח'); await pick(maya, 'עריכה'); await maya.page.fill('#f_todo', 'אחר');
  await dana.app((hg, i) => hg.store.remove('posts', i), id); await until(() => maya.app((hg, i) => !hg.store.get('posts', i), id), 'gone'); await ok(maya);
  await maya.page.waitForSelector('.toast:has-text("כבר נמחקה")'); await maya.sync(); assert.equal(await post(id), null);
});

test('deleting and "ביטול": the post comes back with its writer and marks, also when a manager deleted it', async () => {
  const { id } = await write(yossi, 'חניה תפוסה'); await card(maya, 'חניה').waitFor(); await card(dana, 'חניה').waitFor();
  await dana.online(false); await card(maya, 'חניה').locator('.bd-ack').click(); await until(async () => (await post(id)).acks.length, 'mark'); // dana's phone hasn't heard of it
  await menu(dana, 'חניה'); await pick(dana, 'מחיקה'); await ok(dana); await dana.page.waitForSelector('.toast-act'); await card(dana, 'חניה').waitFor({ state: 'detached' });
  await dana.online(true); await until(async () => !(await post(id)), 'deleted'); await card(yossi, 'חניה').waitFor({ state: 'detached' }); await dana.sync();
  await act(dana, 'ביטול'); const p = await until(() => post(id), 'back'); assert.equal(p.byId, 'emp-yossi'); assert.deepEqual(p.acks, ['emp-maya']);
  await card(yossi, 'חניה').waitFor(); await menu(yossi, 'חניה'); await pick(yossi, 'מחיקה'); await ok(yossi); await until(async () => !(await post(id)), 'deleted by its writer');
});

test('urgent: on top of everyone\'s home until they mark it, and not on the writer\'s', async () => {
  const { id } = await write(maya, 'נזילה ליד המקרר', 'דחוף');
  await act(maya, 'גם לווצאפ'); assert.match(decodeURIComponent((await maya.opened()).at(-1)), /wa\.me[\s\S]*נזילה/);
  for (const p of [yossi, maya]) await p.go('home');
  const alert = yossi.page.locator('.urgent .bd-w-urgent', { hasText: 'נזילה' }); await alert.waitFor(); assert.equal(await maya.page.locator('.bd-w-urgent').count(), 0);
  await alert.locator('.bd-ack').click(); await alert.waitFor({ state: 'detached' }); await until(async () => (await post(id)).acks.join() === 'emp-yossi', 'the mark');
  await card(dana, 'נזילה').and(dana.page.locator('.needs-ack')).waitFor();
});

test('"נגמר" with an amount goes to the order list, and "ביטול" takes it back from both', async () => {
  const before = (await b.rows('cart')).length;
  await kind(yossi, 'נגמר'); await yossi.page.fill('.bd-item', 'קמח לב'); await yossi.page.locator('.bd-schip', { hasText: 'קמח לבן' }).click(); await yossi.page.fill('.bd-note', '3 שקים, דחוף'); await send(yossi);
  const line = await until(async () => (await b.rows('cart')).find(c => c.name === 'קמח לבן'), 'the order line');
  assert.deepEqual([line.productId, line.qty, line.unit, line.note, line.via], ['prod-flour-white', 3, 'שק', 'דחוף', 'board']);
  const p = await until(async () => (await b.rows('posts')).find(x => x.item === 'קמח לבן' && x.handled), 'handled'); assert.equal(p.handledById, 'emp-yossi');
  await act(yossi, 'ביטול'); await until(async () => (await b.rows('cart')).length === before && !(await post(p.id)).handled, 'both taken back');
  await dana.app((hg, i) => hg.store.remove('posts', i), p.id);
});

test('"נגמר" without ordering: not posted twice; a colleague sends it to the order list, once', async () => {
  await kind(yossi, 'נגמר'); await yossi.page.fill('.bd-item', 'נרות חג'); await yossi.page.click('.bd-toggle.on'); await send(yossi); const { id } = await onServer('נרות חג');
  await card(maya, 'נרות חג').waitFor(); await kind(maya, 'נגמר'); await maya.page.fill('.bd-item', 'נרות חג'); await maya.page.fill('.bd-note', '2 חבילות'); await maya.page.click('.bd-toggle.on'); await send(maya);
  await maya.page.waitForSelector('.toast:has-text("כבר ברשימת החסרים")'); await until(async () => (await post(id)).note === '2 חבילות', 'the amount added to the first post');
  assert.equal((await b.rows('posts')).filter(p => p.item === 'נרות חג').length, 1);
  await until(() => dana.app((hg, i) => hg.store.get('posts', i).note, id), 'the amount on the manager\'s phone');
  await dana.go('home'); await dana.page.locator('.bd-w-miss', { hasText: 'נרות חג' }).locator('.btn.gold').click();
  await until(async () => (await post(id)).handledById === 'emp-dana', 'handled'); const c = (await b.rows('cart')).filter(x => x.name === 'נרות חג'); assert.equal(c.length, 1); assert.equal(c[0].qty, 2);
  await card(yossi, 'נרות חג').locator('text=✓ בהזמנה · דנה').waitFor(); assert.equal(await card(yossi, 'נרות חג').locator('.btn.gold').count(), 0);
  await card(yossi, 'נרות חג').locator('.bd-undo').click(); await until(async () => (await post(id)).handled === false, 'back to the missing list');
  await card(maya, 'נרות חג').locator('text=הוספתי להזמנה').click(); await until(async () => (await post(id)).handledById === 'emp-maya', 'marked by hand'); assert.equal((await b.rows('cart')).find(x => x.name === 'נרות חג').qty, 2);
});

test('a shift handoff: half a minute to write, waits on the next person\'s home, what is missing goes to the order in one tap', async () => {
  await yossi.go('home'); await yossi.page.locator('.quick-btn', { hasText: 'מסירת משמרת' }).click();
  await yossi.page.fill('[data-key=done]', 'שלושה מגשים במקרר'); await yossi.page.fill('[data-key=missing]', '2 שק קמח מחוזק, מפיות כחולות'); await send(yossi);
  const { id } = await onServer('שלושה מגשים'); await yossi.page.locator('.toast-act', { hasText: 'לרשום 2 חסרים' }).waitFor();
  await maya.go('home'); const w = maya.page.locator('.bd-w-hand', { hasText: 'שלושה מגשים' }); await w.waitFor(); await w.locator('.bd-ack').click(); await until(async () => (await post(id)).acks.join() === 'emp-maya', 'received');
  await w.locator('.btn.gold', { hasText: 'להוסיף 2 להזמנה' }).click(); await until(async () => (await post(id)).missingOrderedAt, 'ordered');
  const cart = await b.rows('cart'); assert.equal(cart.find(c => c.productId === 'prod-flour-strong').qty, 2); assert.ok(cart.find(c => c.name === 'מפיות כחולות'));
  await card(dana, 'שלושה מגשים').locator('text=ברשימת ההזמנות · מאיה').waitFor(); assert.equal(await card(dana, 'שלושה מגשים').locator('.btn.gold').count(), 0);
});

test('what a handoff says is missing can become "נגמר" posts', async () => {
  await kind(maya, 'מסירת משמרת'); await maya.page.fill('[data-key=missing]', '4 גלילי נייר אפייה זהב'); await send(maya); const { id } = await onServer('נייר אפייה זהב');
  await act(maya, 'לרשום'); const p = await until(async () => (await b.rows('posts')).find(x => x.kind === 'missing' && x.fromHandoff === id), 'the missing post');
  assert.match(p.item, /נייר אפייה/); assert.equal(p.handled, false); assert.equal(p.byId, 'emp-maya');
});

test('the strip shows who is on shift now, and a handoff written then carries the shift\'s name', async () => {
  await dana.app(hg => { // a published week with one shift that is on all day
    const day = hg.ui.todayISO(), w = hg.ui.weekStart(day); hg.store.put('shiftTypes', { id: 'allday', name: 'יום אפייה', start: '00:00', end: '23:59', color: '#8f6a24', need: [1, 1, 1, 1, 1, 1, 1], jobs: [], order: 9 });
    hg.store.put('assign', { id: `${day}_allday_emp-maya`, date: day, shiftId: 'allday', empId: 'emp-maya' }); hg.store.put('weeks', { id: w, published: true });
  });
  await yossi.page.locator('.bd-strip', { hasText: 'יום אפייה' }).filter({ hasText: 'מאיה' }).waitFor(); await maya.page.locator('.bd-strip .bd-sh-names', { hasText: 'אני' }).waitFor();
  await kind(maya, 'מסירת משמרת'); await maya.page.fill('[data-key=issues]', 'המגש העליון עקום'); await send(maya); assert.equal((await onServer('המגש העליון עקום')).shiftName, 'יום אפייה');
});

test('praise reaches the person, who says thanks', async () => {
  await kind(dana, 'כל הכבוד'); await dana.page.locator('.bd-to-btn', { hasText: 'מאיה' }).click(); await send(dana);
  const p = await until(async () => (await b.rows('posts')).find(x => x.kind === 'praise'), 'praise'); assert.equal(p.to, 'emp-maya');
  await maya.page.locator('.bd-post.k-praise .bd-ack', { hasText: 'תודה' }).click(); await until(async () => (await post(p.id)).acks.join() === 'emp-maya', 'thanks');
  await maya.page.locator('.bd-fchip', { hasText: 'שלי' }).click(); await maya.page.locator('.bd-post.k-praise').waitFor();
});

test('a half-written post waits on the phone; the board badge counts what is new', async () => {
  await kind(yossi, 'הודעה'); await yossi.page.fill('.bd-ta', 'עוד לא גמרתי'); await nap(400); await yossi.go('home');
  await write(dana, 'משהו חדש על הלוח'); await yossi.page.waitForSelector('.nav-item[data-id="board"] .nav-badge:not([hidden])');
  await yossi.go('board'); assert.equal(await yossi.page.inputValue('.bd-ta'), 'עוד לא גמרתי'); await card(yossi, 'משהו חדש').and(yossi.page.locator('.unread')).waitFor();
  await yossi.page.click('.bd-clear'); assert.equal(await yossi.page.inputValue('.bd-ta'), ''); assert.ok(await yossi.page.locator('.nav-item[data-id="board"] .nav-badge').isHidden());
});

test('nothing done here was refused by the server', async () => { for (const p of [dana, yossi, maya]) { await p.sync(); assert.equal(await p.app(hg => hg.store.pending), 0); assert.deepEqual(await p.app(() => window.__refused), []); } });
test('no errors along the way', () => assert.deepEqual(b.problems, []));
