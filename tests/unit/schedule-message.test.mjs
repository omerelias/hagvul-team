// The words of a personal message about the week.
process.env.TZ = 'Asia/Jerusalem';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const el = () => ({ style: { setProperty() {} }, classList: { add() {}, toggle() {}, remove() {} }, append() {}, appendChild() {}, setAttribute() {}, addEventListener() {}, dataset: {} });
globalThis.document = { addEventListener() {}, createElement: el, createTextNode: el, body: el(), documentElement: el(), querySelector: () => null, querySelectorAll: () => [] };
globalThis.window = globalThis; globalThis.addEventListener = () => {}; globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }; globalThis.location = { hash: '', origin: 'https://x', pathname: '/' }; globalThis.history = { state: null, replaceState() {}, pushState() {} };
const { personalText, words } = await import('../../src/js/modules/schedule/personal-text.js');
const knows = await import('../../src/js/modules/schedule/knows.js');
const ui = await import('../../src/js/ui/index.js');

// the clock: Wednesday 6 January 2027, 10:00
const RealDate = Date; let NOW = 0;
globalThis.Date = class extends RealDate { constructor(...a) { a.length ? super(...a) : super(NOW); } static now() { return NOW; } };
const clock = s => { NOW = new RealDate(s).getTime(); };
const W = '2027-01-03', NEXT = '2027-01-10', day = (n, ws = W) => ui.addDays(ws, n);
let ctx, rows;
beforeEach(() => {
  clock('2027-01-06T10:00:00');
  rows = { shiftTypes: { m: { name: 'בוקר', start: '06:00', end: '14:00' }, n: { name: 'לילה', start: '22:00', end: '03:00' } }, assign: {}, weeks: { [W]: { published: true }, [NEXT]: { published: true } }, avail: {}, employees: { dana: { name: 'דנה', role: 'manager' }, avi: { name: 'אבי כהן' } } };
  const get = (c, id) => (rows[c][id] ? { ...rows[c][id], id } : null);
  const store = { get, list: c => Object.keys(rows[c]).map(id => get(c, id)), put: (c, d) => { const { id, ...x } = d; rows[c][id] = x; }, update: (c, id, p) => { Object.assign(rows[c][id], p); } };
  ctx = { store, me: () => get('employees', 'dana'), isManager: () => true, employees: () => store.list('employees'), allEmployees: () => store.list('employees') };
});
const put = (date, k) => ctx.store.put('assign', { id: `${date}_${k}_avi`, date, shiftId: k, empId: 'avi' });
const row = ws => knows.weekStatus(ctx, ws).rows.find(r => r.e.id === 'avi');
const text = (ws = W, invite) => personalText(ctx, ws, row(ws), invite);

test('begins with the person, one line a shift, the total only when there is something to add up', () => {
  put(day(0, NEXT), 'm'); put(day(3, NEXT), 'n'); ctx.store.update('weeks', NEXT, { note: 'מתחילים בזמן' });
  assert.equal(text(NEXT), ['היי אבי, הסידור שלך לשבוע הבא 🥖', '🗓️ 10.1-16.1', '', '☀️ *ראשון 10.1* · בוקר 06:00-14:00', '🌙 *רביעי 13.1* · לילה 22:00-03:00', 'סה״כ 2 משמרות · 13 שעות', '', '📝 מתחילים בזמן', '', 'הסידור המלא באפליקציה:', 'https://x/#/schedule/week/2027-01-10', '', 'אפשר לאשר לי כאן 👍'].join('\n'));
  delete rows.assign[`${day(3, NEXT)}_n_avi`]; assert.doesNotMatch(text(NEXT), /סה״כ/);
});
test('days that are over are left out', () => {
  put(day(1), 'm'); put(day(3), 'm'); put(day(5), 'm'); const t = text();
  assert.match(t, /לשבוע הזה/); assert.doesNotMatch(t, /שני 4\.1/); assert.match(t, /רביעי 6\.1/); assert.match(t, /2 משמרות · 16 שעות/);
});
test('a change: first what is different, then what there is now', () => {
  put(day(4), 'm'); put(day(5), 'm'); knows.markTold(ctx, W, 'avi'); clock('2027-01-06T10:01:00');
  delete rows.assign[`${day(4)}_m_avi`]; put(day(6), 'n'); ctx.store.update('shiftTypes', 'm', { h5: '05:30-14:00' });
  const t = text(); assert.match(t, /^היי אבי, יש שינוי בסידור שלך לשבוע הזה/);
  assert.match(t, /מה השתנה:\n➕ נוסף: \*שבת 9\.1\* · לילה 22:00-03:00\n➖ ירד: \*חמישי 7\.1\* · בוקר 06:00-14:00\n🕐 השעות השתנו: \*שישי 8\.1\* · בוקר\nהיה 06:00-14:00 ← עכשיו 05:30-14:00\n\nמה שיש לך עכשיו:\n☀️ \*שישי 8\.1\* · בוקר 05:30-14:00/);
  assert.equal(words(row(W)).replace(/\u2060/g, ''), 'נוסף: שבת לילה · ירד: חמישי בוקר · השעות השתנו: שישי בוקר 05:30-14:00');
  for (const line of t.split('\n')) if (/\d\d:\d\d/.test(line)) assert.match(line.replace(/^[^\p{L}\d]+/u, ''), /^[א-ת]/, 'a line with hours opens in Hebrew, so it reads from the right on every phone');
});
test('nothing left is said clearly', () => {
  put(day(5), 'm'); knows.markTold(ctx, W, 'avi'); delete rows.assign[`${day(5)}_m_avi`];
  const t = text(); assert.match(t, /ירד: \*שישי/); assert.match(t, /כרגע אין לך משמרות בשבוע הזה/); assert.doesNotMatch(t, /מה שיש לך עכשיו/);
});
test('only the note is new; a way into the app instead of the plain link', () => {
  put(day(5), 'm'); knows.markTold(ctx, W, 'avi'); ctx.store.update('weeks', W, { note: 'סוגרים מוקדם' });
  const t = text(W, { url: 'https://x/#j=ABC', code: 'AAAAA-BBBBB' });
  assert.match(t, /יש הודעה חדשה[\s\S]*📝 סוגרים מוקדם\n\nהמשמרות נשארו אותו דבר:/); assert.equal(t.match(/סוגרים/g).length, 1);
  assert.match(t, /כניסה אישית לאפליקציה \(לא להעביר\):\nhttps:\/\/x\/#j=ABC\nאם מתבקש קוד: AAAAA-BBBBB/); assert.doesNotMatch(t, /schedule\/week/);
});
