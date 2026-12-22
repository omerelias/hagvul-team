// Ordering goods the way the team does it: a shared list, WhatsApp to the supplier, and checking what arrived.
// dana = manager, yossi and maya = staff. The same three phones stay open through the whole file.
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { bakery, until, nap } from '../harness.mjs';

let b, dana, yossi, maya, all;
before(async () => {
  b = await bakery({ rows: [
    { col: 'suppliers', id: 'sup-veg', data: { name: 'ירקות לדוגמה', emoji: '🥬', contact: 'רמי', phone: '050-1112233', days: [0, 1, 2, 3, 4, 5, 6], cutoff: '23:59', minOrder: '', note: '' } },
    { col: 'products', id: 'prod-basil', data: { name: 'בזיליקום', unit: 'חבילה', supplierId: null, par: null, step: 1, category: '', emoji: '🌿' } },
  ] });
  all = [dana, yossi, maya] = await Promise.all(['dana', 'yossi', 'maya'].map(w => b.phone(w)));
});
after(() => b.close());

const cart = async () => (await b.rows('cart')).filter(c => c.qty > 0);
const type = async (x, text) => { await x.page.fill('.m-orders .qa-input', text); await x.page.press('.m-orders .qa-input', 'Enter'); };
const line = (x, name) => x.page.locator('.ol', { hasText: name });
const group = (x, name) => x.page.locator('.og', { hasText: name });
const press = (x, label, inside = '.modal') => x.page.locator(`${inside} button`, { hasText: label }).last().click();
const closed = x => x.page.waitForSelector('.modal-back', { state: 'detached' });
// everything sent and everyone up to date (instead of waiting for the phones to do it by themselves)
const settled = async () => { for (let i = 0; i < 2; i++) await Promise.all(all.map(x => x.sync())); };
const send = async (x, supplier) => { await group(x, supplier).locator('.og-send').click(); await x.page.click('.snd-go'); await x.page.waitForSelector('.snd-yes'); };

beforeEach(async () => { // everyone looks at an empty list
  await settled(); await dana.app(hg => { for (const c of ['cart', 'orders']) for (const d of hg.store.list(c)) hg.store.remove(c, d.id); }); await settled();
  await Promise.all(all.map(async x => { await x.app(() => { localStorage.removeItem('hg:orders:pending'); location.hash = '#/'; }); await x.go('orders'); }));
});

test('typing what is missing puts it on everyone\'s list, with the name of who asked', async () => {
  await type(yossi, '10 קמח לבן, 2 חבילות נרות');
  await until(async () => (await cart()).length === 2, 'two lines on the server');
  const flour = await b.row('cart', 'prod-flour-white'); assert.equal(flour.qty, 10); assert.equal(flour.unit, 'שק'); assert.equal(flour.addedById, 'emp-yossi'); assert.equal(flour.supplierId, 'sup-flour');
  const candles = (await cart()).find(c => c.name === 'נרות'); assert.equal(candles.qty, 2); assert.equal(candles.unit, 'חבילה'); assert.equal(candles.productId, null);
  await settled(); await line(maya, 'קמח לבן').getByText('יוסי').waitFor(); await group(maya, 'בלי ספק').getByText('נרות').waitFor();
});

test('the same product from two phones is one line, and an undo takes back only its own part', async () => {
  await type(yossi, '5 עגבניות'); await settled(); await line(maya, 'עגבניות').waitFor();
  await type(maya, '3 עגבניות'); await settled(); assert.equal((await b.row('cart', 'prod-tomatoes')).qty, 8);
  await press(yossi, 'ביטול', '.toast'); await until(async () => (await b.row('cart', 'prod-tomatoes')).qty === 3, 'only the 5 taken back');
  // another unit is another line: 3 crates and 2 kilos are not 5 of anything
  await type(maya, '2 קילו עגבניות'); await until(async () => (await cart()).length === 2, 'a second line');
  assert.deepEqual((await cart()).map(c => [c.qty, c.unit, c.supplierId]).sort((p, q) => q[0] - p[0]), [[3, 'ארגז', 'sup-veg'], [2, 'ק״ג', 'sup-veg']]);
});

test('two phones without a connection write the same thing: still one line of each', async () => {
  for (const x of [yossi, maya]) { await x.online(false); await type(x, '4 בצל'); await type(x, '1 נרות'); await line(x, 'נרות').waitFor(); }
  await yossi.online(true); await maya.online(true); await yossi.sync(); await maya.sync(); await settled();
  assert.deepEqual((await cart()).map(c => [c.name, c.qty]).sort(), [['בצל', 4], ['נרות', 1]]); assert.equal(await dana.page.locator('.ol').count(), 2);
});

test('one writes a note while the other changes the amount: both stay. Off the list and back', async () => {
  await type(yossi, '5 בצל'); await settled(); await line(maya, 'בצל').waitFor();
  await line(yossi, 'בצל').locator('.ol-name').click(); await yossi.page.fill('#f_note', 'רק יבש');
  await line(maya, 'בצל').getByLabel('עוד').click(); await until(async () => (await b.row('cart', 'prod-onions')).qty === 6, 'amount'); await settled();
  await press(yossi, 'שמירה'); await closed(yossi);
  await until(async () => (await b.row('cart', 'prod-onions')).note === 'רק יבש', 'note'); assert.equal((await b.row('cart', 'prod-onions')).qty, 6);
  await settled(); await line(maya, 'רק יבש').locator('.ol-name').click(); await press(maya, 'להוריד מהרשימה'); await until(async () => !(await b.row('cart', 'prod-onions')), 'removed');
  await press(maya, 'ביטול', '.toast'); await until(async () => (await b.row('cart', 'prod-onions') || {}).qty === 6, 'back');
});

test('staff are not offered what only a manager may change', async () => {
  await type(yossi, '5 בצל'); await settled(); await group(yossi, 'ירקות לדוגמה').waitFor(); await group(dana, 'ירקות לדוגמה').waitFor();
  const edits = x => x.page.locator('.m-orders .fab, .m-orders [aria-label^="עריכ"], .m-orders .mo-pill-btn').count();
  for (const s of ['', '/catalog', '/suppliers', '/history']) { await yossi.go('orders' + s); assert.equal(await edits(yossi), 0, 'staff ' + s); }
  for (const s of ['', '/catalog', '/suppliers']) { await dana.go('orders' + s); assert.ok(await edits(dana) > 0, 'manager ' + s); }
  await yossi.go('orders'); await dana.go('orders');
  for (const [x, n] of [[yossi, 0], [dana, 1]]) { await group(x, 'ירקות לדוגמה').locator('.og-send').click(); await x.page.waitForSelector('.snd-to'); assert.equal(await x.page.locator('.snd-to button').count(), n); await x.page.click('.modal-head .icon-btn'); await closed(x); }
});

test('staff send the order: WhatsApp opens with the message, the list empties for everyone, and it can be taken back', async () => {
  await type(yossi, '5 בצל, 2 עגבניות'); await settled(); await group(maya, 'ירקות לדוגמה').locator('.og-send').click(); await maya.page.waitForSelector('.snd-text');
  await send(yossi, 'ירקות לדוגמה');
  const url = new URL((await yossi.opened()).pop()); assert.equal(url.pathname, '/972501112233');
  const text = url.searchParams.get('text'); assert.match(text, /שלום רמי/); assert.match(text, /כאן יוסי ממאפיית הגבול \(רחוב הדוגמה 1\)/); assert.match(text, /בצל – 5 שקים/); assert.match(text, /עגבניות – 2 ארגזים/);
  await settled(); // whoever is about to send the same thing is told, before and after
  await maya.page.waitForSelector('.snd-warn:has-text("יוסי")'); await group(dana, 'ירקות לדוגמה').getByText('בשליחה עכשיו: יוסי').waitFor();
  await press(yossi, 'כן, נשלח'); await settled(); await maya.page.waitForSelector('.snd-ask:has-text("יוסי כבר שלח/ה")'); await press(maya, 'סגירה');
  const [o] = await b.rows('orders'); assert.equal(o.sentById, 'emp-yossi'); assert.equal(o.status, 'sent'); assert.deepEqual(o.lines.map(l => [l.name, l.qty]).sort(), [['בצל', 5], ['עגבניות', 2]]); assert.equal((await b.rows('cart')).length, 0);
  // and the sender can take it back
  await press(yossi, 'ביטול', '.toast'); await until(async () => (await cart()).length === 2 && !(await b.rows('orders')).length, 'undone');
});

test('the phone closed the app while WhatsApp was open: it asks when coming back', async () => {
  await type(yossi, '5 בצל'); await send(yossi, 'ירקות לדוגמה'); await settled();
  await line(maya, 'בצל').getByLabel('עוד').click(); await until(async () => (await b.row('cart', 'prod-onions')).qty === 6, 'someone needs one more'); await settled();
  await yossi.page.close(); yossi.page = await yossi.tab('#/orders');
  await yossi.page.waitForSelector('.confirm-text:has-text("היא נשלחה?")'); await press(yossi, 'כן, נשלח');
  await until(async () => (await b.rows('orders')).length === 1, 'order'); assert.equal((await b.rows('orders'))[0].lines[0].qty, 5); // what the message said
  await until(async () => (await b.row('cart', 'prod-onions') || {}).qty === 1, 'the one that was added later still has to be ordered'); await yossi.page.waitForSelector('.toast:has-text("נשאר ברשימה: בצל 1")');
});

test('two people send the same list at the same moment: the second is told and can cancel', async () => {
  await type(dana, '5 בצל'); await settled();
  await yossi.online(false); await maya.online(false);
  await send(yossi, 'ירקות לדוגמה'); await press(yossi, 'כן, נשלח'); await nap(30);
  await type(maya, '2 עגבניות'); await send(maya, 'ירקות לדוגמה'); await press(maya, 'כן, נשלח'); await closed(yossi); await closed(maya);
  await maya.online(true); await maya.sync(); await yossi.online(true); await yossi.sync(); await settled();
  assert.equal((await b.rows('orders')).length, 2);
  await maya.page.waitForSelector('.modal:has-text("גם יוסי שלח/ה")'); await nap(300); assert.equal(await yossi.page.locator('.modal').count(), 0); // only one of the two is asked
  // yossi sees it, but it isn't his to cancel. A manager may
  await yossi.go('orders/history'); await dana.go('orders/history'); assert.equal(await yossi.page.locator('.mo-twin').count(), 2); assert.equal(await yossi.page.locator('.mo-twin button').count(), 0); assert.equal(await dana.page.locator('.mo-twin button').count(), 1);
  await press(maya, 'לבטל את הכפולה');
  await until(async () => (await b.rows('orders')).length === 1, 'one order'); assert.equal((await b.rows('orders'))[0].sentById, 'emp-yossi');
  await until(async () => (await cart()).length === 1, 'the tomatoes were only in the cancelled one'); assert.equal((await cart())[0].name, 'עגבניות');
});

test('goods arrive: what is missing goes back to the list, once', async () => {
  await type(yossi, '5 בצל, 4 עגבניות, 1 תרד'); await send(yossi, 'ירקות לדוגמה'); await press(yossi, 'כן, נשלח'); await settled();
  await maya.go('orders/history'); await press(maya, 'התקבלה', '.mo-order');
  const row = n => maya.page.locator('.rcv-row', { hasText: n }); await row('בצל').getByText('חלקי').click(); await row('בצל').locator('.rcv-q').fill('3'); await row('עגבניות').getByText('חסר').click();
  await press(maya, 'שמירה'); await maya.page.waitForSelector('.modal:has-text("חסרו 2 פריטים")');
  await until(async () => (await b.rows('orders'))[0].status === 'partial', 'partial'); assert.equal((await b.rows('orders'))[0].receivedBy, 'מאיה');
  await settled(); await dana.go('orders/history'); await dana.page.locator('.mo-order', { hasText: 'יוסי' }).getByText('להוסיף חסרים').waitFor();
  await press(maya, 'להוסיף חסרים'); await until(async () => (await cart()).length === 2, 'back on the list'); await settled(); await dana.page.locator('.mo-order', { hasText: 'החסרים נוספו' }).waitFor();
  assert.equal(await dana.page.locator('.mo-order button', { hasText: 'להוסיף חסרים' }).count(), 0); assert.deepEqual((await cart()).map(c => [c.name, c.qty]).sort(), [['בצל', 2], ['עגבניות', 4]]);
});

test('two people mark the same delivery: the second is asked before writing over the first', async () => {
  await type(yossi, '5 בצל'); await send(yossi, 'ירקות לדוגמה'); await press(yossi, 'כן, נשלח'); await settled();
  for (const x of [maya, dana]) { await x.go('orders/history'); await press(x, 'התקבלה', '.mo-order'); }
  await maya.page.locator('.rcv-seg', { hasText: 'חסר' }).click(); await press(maya, 'שמירה'); await until(async () => (await b.rows('orders'))[0].status === 'partial', 'maya'); await settled();
  await press(dana, 'שמירה'); await dana.page.waitForSelector('.confirm-text:has-text("מאיה כבר סימן/ה")'); await press(dana, 'ביטול'); await dana.page.click('.modal-head .icon-btn'); await closed(dana);
  await dana.sync(); assert.equal((await b.rows('orders'))[0].status, 'partial');
  await press(maya, 'לא צריך'); await closed(maya);
});

test('saying who sells it: the catalog learns, also from staff', async () => {
  await type(yossi, '2 בזיליקום'); await line(yossi, 'בזיליקום').getByText('שייך לספק').click(); await press(yossi, 'ירקות לדוגמה');
  await until(async () => (await b.row('products', 'prod-basil')).supplierId === 'sup-veg' && (await b.row('cart', 'prod-basil')).supplierId === 'sup-veg', 'supplier');
  // something new: staff put it with a supplier, a manager can also save it to the catalog
  await type(yossi, '3 נרות'); await line(yossi, 'נרות').getByText('שייך לספק').click(); assert.equal(await yossi.page.locator('.mo-remember').count(), 0); await yossi.page.click('.modal-head .icon-btn'); await closed(yossi);
  await settled(); await line(dana, 'נרות').getByText('שייך לספק').click(); await press(dana, 'ספק חד״פ'); await until(async () => (await b.rows('products')).some(p => p.name === 'נרות' && p.supplierId === 'sup-pack'), 'product');
  await until(async () => (await cart()).some(c => c.name === 'נרות' && c.productId && c.qty === 3 && c.supplierId === 'sup-pack'), 'linked'); assert.equal((await cart()).length, 2);
});

test('a manager keeps the suppliers and the catalog; a number that staff filled in meanwhile survives', async () => {
  await dana.go('orders/suppliers'); await dana.page.click('.fab'); await dana.page.fill('#f_name', 'טחנה לדוגמה'); await dana.page.locator('.days-pick .chip').first().click(); await press(dana, 'הוספה');
  const sup = await until(async () => (await b.rows('suppliers')).find(s => s.name === 'טחנה לדוגמה'), 'supplier'); assert.deepEqual(sup.days, [0]);
  await dana.go('orders/catalog'); await dana.page.click('.fab'); await dana.page.fill('#f_name', 'סולת'); await dana.page.selectOption('#f_supplierId', sup.id); await press(dana, 'הוספה');
  await until(async () => (await b.rows('products')).some(p => p.name === 'סולת' && p.supplierId === sup.id), 'product');
  await settled(); await type(maya, '2 סולת'); await dana.go('orders/suppliers'); await dana.page.locator('.mo-sup', { hasText: 'טחנה' }).getByLabel('עריכה').click(); await dana.page.fill('#f_note', 'משלוח בבוקר');
  await group(maya, 'טחנה').locator('.og-send').click(); await maya.page.fill('.snd-phone', '052-7654321'); await press(maya, 'שמירה'); await maya.page.waitForSelector('.snd-to:has-text("052-7654321")');
  await until(async () => (await b.row('suppliers', sup.id)).phone, 'phone from staff'); await settled(); await press(dana, 'שמירה'); await closed(dana);
  await until(async () => (await b.row('suppliers', sup.id)).note === 'משלוח בבוקר', 'note'); assert.equal((await b.row('suppliers', sup.id)).phone, '052-7654321');
  await maya.page.click('.modal-head .icon-btn'); await closed(maya);
  // deleting a supplier leaves the goods, and can be undone
  await dana.page.locator('.mo-sup', { hasText: 'טחנה' }).getByLabel('עריכה').click(); await press(dana, 'מחיקת הספק'); await dana.page.locator('.modal-actions .danger').click(); await settled();
  await group(maya, 'בלי ספק').getByText('סולת').waitFor(); assert.equal(await b.row('suppliers', sup.id), null); await closed(dana);
  await press(dana, 'ביטול', '.toast'); await settled(); await group(maya, 'טחנה').getByText('סולת').waitFor(); assert.equal((await b.rows('products')).find(p => p.name === 'סולת').supplierId, sup.id);
});

test('counting the shelf puts exactly what is missing on the list', async () => {
  await type(maya, '1 בצל'); await settled();
  await yossi.go('orders/catalog'); await yossi.page.click('.mo-count-cta'); await press(yossi, 'ירקות לדוגמה');
  for (let left = 20; left && !(await yossi.page.locator('.cnt-sum').count()); left--) { // onions: none left (2 wanted, 1 already listed); mushrooms: 1 of 3; the rest is full
    const name = await yossi.text('.cnt-name');
    if (name === 'בצל') await press(yossi, 'נגמר לגמרי'); else if (name === 'פטריות') { await yossi.page.locator('.cnt-key', { hasText: '1' }).click(); await yossi.page.locator('.cnt-nav .primary').click(); } else await press(yossi, 'מלא');
  }
  await press(yossi, 'להוסיף לרשימה'); await until(async () => (await cart()).length === 2, 'list'); assert.equal((await b.row('cart', 'prod-onions')).qty, 2); assert.equal((await b.row('cart', 'prod-mushrooms')).qty, 2);
});

test('from the home screen: the card and the quick sheet', async () => {
  await type(maya, '1 בצל'); await settled(); await yossi.go('home'); await yossi.page.locator('.mo-w', { hasText: 'מזמינים היום' }).locator('.mo-w-row', { hasText: 'ירקות לדוגמה' }).waitFor(); await yossi.page.locator('.home-more').click({ timeout: 500 }).catch(() => {}); await yossi.page.locator('.mo-w-cart', { hasText: 'פריט אחד' }).waitFor();
  await yossi.page.locator('.quick-btn', { hasText: 'להוסיף לרשימה' }).click(); await type(yossi, '3 תרד'); await until(() => b.row('cart', 'prod-spinach'), 'spinach'); await press(yossi, 'ברשימה 2 פריטים'); await line(yossi, 'תרד').waitFor(); await closed(yossi);
});

test('added in another unit without knowing the product is there: undo and "+" touch only this line', async () => {
  const id = await dana.app(hg => hg.store.list('products')[0].id), add = (p, qty, unit) => p.app((hg, [id, qty, unit]) => { hg.modules.orders.addToCart(hg.ctx, { productId: id, qty, unit }); }, [id, qty, unit]);
  const now = async () => (await cart()).map(c => [c.qty, c.unit]).sort((x, y) => x[0] - y[0]); const toast = yossi.page.locator('.toast', { hasText: 'נוסף לרשימה' }).locator('.toast-act');
  await yossi.online(false); await add(dana, 5, 'שק'); await dana.sync(); await add(yossi, 3, 'ק״ג'); await yossi.online(true); await yossi.sync(); assert.deepEqual(await now(), [[3, 'ק״ג'], [5, 'שק']]);
  await toast.click(); await until(async () => (await now()).length === 1, 'only the first line'); assert.deepEqual(await now(), [[5, 'שק']]);
  // the same unit: the larger amount stayed, and it is dana's
  await dana.app((hg, id) => { hg.store.remove('cart', id); return hg.store.sync(); }, id); await yossi.sync(); await yossi.online(false); await add(dana, 6, 'שק'); await dana.sync(); await add(yossi, 2, 'שק'); await yossi.online(true); await yossi.sync();
  await toast.click(); await yossi.page.locator('.toast', { hasText: 'כבר הוסיף/ה' }).waitFor(); await yossi.sync(); assert.deepEqual(await now(), [[6, 'שק']]);
  // "+" while the first request is still on its way
  await settled(); await dana.app((hg, id) => { hg.store.remove('cart', id); return hg.store.sync(); }, id); await yossi.sync(); await yossi.online(false); await add(dana, 5, 'שק'); await dana.sync(); await yossi.online(true); b.server.net.delay = 700;
  await add(yossi, 3, 'ק״ג'); await nap(550); await yossi.app((hg, id) => { hg.store.update('cart', id, { qty: 4 }); }, id); await nap(200); b.server.net.delay = 0; await until(async () => yossi.app(hg => !hg.store.pending), 'sent'); assert.deepEqual(await now(), [[4, 'ק״ג'], [5, 'שק']]);
});
test('no errors along the way', () => assert.deepEqual(b.problems, []));
