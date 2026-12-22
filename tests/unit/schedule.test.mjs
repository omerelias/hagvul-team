// The schedule's own rules, without a screen: hours by day and by date, and who knows what.
process.env.TZ = 'Asia/Jerusalem';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const el = () => ({ style: { setProperty() {} }, classList: { add() {}, toggle() {}, remove() {} }, append() {}, appendChild() {}, setAttribute() {}, addEventListener() {}, dataset: {} });
globalThis.document = { addEventListener() {}, createElement: el, createTextNode: el, body: el(), documentElement: el(), querySelector: () => null, querySelectorAll: () => [] };
globalThis.window = globalThis; globalThis.addEventListener = () => {}; globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }; globalThis.location = { hash: '', origin: 'https://x', pathname: '/' }; globalThis.history = { state: null, replaceState() {}, pushState() {} };
const time = await import('../../src/js/modules/schedule/time.js');
const kinds = await import('../../src/js/modules/schedule/kinds.js');
const knows = await import('../../src/js/modules/schedule/knows.js');
const ui = await import('../../src/js/ui/index.js');

// the clock: Wednesday 6 January 2027, 10:00
const RealDate = Date; let NOW = 0;
globalThis.Date = class extends RealDate { constructor(...a) { a.length ? super(...a) : super(NOW); } static now() { return NOW; } };
const clock = s => { NOW = new RealDate(s).getTime(); };
const W = '2027-01-03', day = n => ui.addDays(W, n);
let ctx, rows;
beforeEach(() => {
  clock('2027-01-06T10:00:00');
  rows = { shiftTypes: {}, assign: {}, weeks: {}, avail: {}, employees: { dana: { name: 'דנה', role: 'manager' }, avi: { name: 'אבי' }, noa: { name: 'נועה' } } };
  const get = (c, id) => (rows[c][id] ? { ...rows[c][id], id } : null);
  const store = { get, list: c => Object.keys(rows[c]).map(id => get(c, id)), put: (c, d) => { const { id, ...x } = d; rows[c][id] = x; return get(c, id); }, update: (c, id, p) => (rows[c][id] ? (rows[c][id] = { ...rows[c][id], ...p }, get(c, id)) : null), remove: (c, id) => { delete rows[c][id]; } };
  const as = id => ({ store, me: () => get('employees', id), isManager: () => rows.employees[id].role === 'manager', employees: () => store.list('employees'), allEmployees: () => store.list('employees') });
  ctx = { ...as('dana'), as };
  store.put('shiftTypes', { id: 'm', name: 'בוקר', start: '06:00', end: '14:00' }); store.put('shiftTypes', { id: 'n', name: 'לילה', start: '22:00', end: '03:00' });
});
const put = (n, k, e) => ctx.store.put('assign', { id: `${day(n)}_${k}_${e}`, date: day(n), shiftId: k, empId: e });
const kind = id => ctx.store.get('shiftTypes', id);
const hrs = (id, date) => { const x = time.at(kind(id), date); return `${x.start}-${x.end}`; };
const state = (e, c = ctx) => { const r = knows.weekStatus(c, W).rows.find(x => x.e.id === e); return r ? r.state : 'none'; };

test('hours: usual, on a weekday, on one date; at() of a result is right for other days too', () => {
  kinds.saveKind(ctx, 'm', { h5: '05:00-15:00' }); kinds.saveOnce(ctx, 'm', day(4), '06:00', '12:00');
  assert.deepEqual([3, 4, 5, 6].map(n => hrs('m', day(n))), ['06:00-14:00', '06:00-12:00', '05:00-15:00', '06:00-14:00']);
  assert.equal(time.at(time.at(kind('m'), day(5)), day(6)).start, '06:00');
  assert.equal(time.hoursText(kind('m'), [0, 1, 2, 5, 6].map(day)), '06:00-14:00 · שישי 05:00-15:00');
  kinds.saveOnce(ctx, 'm', day(4)); assert.equal(hrs('m', day(4)), '06:00-14:00');
});
test('new hours hold from the next shift that did not begin; what was stays, weekday hours too', () => {
  put(1, 'm', 'avi'); kinds.saveKind(ctx, 'm', { h1: '07:00-13:00' }); // Monday is over: it stays as it was
  assert.equal(hrs('m', day(1)), '06:00-14:00'); assert.equal(hrs('m', day(8)), '07:00-13:00');
  kinds.saveKind(ctx, 'm', { start: '05:00' }); assert.deepEqual([hrs('m', day(3)), hrs('m', day(4))], ['06:00-14:00', '05:00-14:00']); // today's began at 06:00
  put(3, 'n', 'avi'); kinds.saveKind(ctx, 'n', { start: '21:00' }); assert.equal(hrs('n', day(3)), '21:00-03:00'); // tonight's did not
  clock('2027-01-14T10:00:00'); kinds.saveKind(ctx, 'm', { h1: '' }); assert.deepEqual([day(1), day(8), day(15)].map(d => hrs('m', d)), ['06:00-14:00', '07:00-13:00', '05:00-14:00']);
});
test('a slip corrected at once does not stick to today', () => {
  put(3, 'n', 'avi'); put(1, 'n', 'avi'); kinds.saveKind(ctx, 'n', { start: '09:00' }); assert.equal(hrs('n', day(3)), '09:00-03:00');
  kinds.saveKind(ctx, 'n', { start: '22:00' }); assert.equal(hrs('n', day(3)), '22:00-03:00'); assert.equal(hrs('n', day(1)), '22:00-03:00');
});
test('hours from a later date, then something else meanwhile', () => {
  kinds.saveKind(ctx, 'm', { start: '05:00' }, { from: day(7) }); assert.deepEqual([hrs('m', day(6)), hrs('m', day(7))], ['06:00-14:00', '05:00-14:00']);
  put(1, 'm', 'avi'); kinds.saveKind(ctx, 'm', { start: '07:00' }); assert.deepEqual([1, 4, 7].map(n => hrs('m', day(n))), ['06:00-14:00', '07:00-14:00', '07:00-14:00']);
  assert.equal(kinds.affected(ctx, 'm', { start: '08:00' }).length, 0); put(5, 'm', 'noa'); assert.deepEqual(kinds.affected(ctx, 'm', { start: '08:00' }).map(x => x.next.start), ['08:00']);
});
test('new, told, changed (with what exactly), told again, back again', () => {
  put(4, 'm', 'avi'); knows.markPublished(ctx, W); assert.equal(state('avi'), 'new'); assert.equal(state('noa'), 'none');
  clock('2027-01-06T10:01:00'); knows.markTold(ctx, W, 'avi'); assert.equal(state('avi'), 'told');
  put(5, 'n', 'avi'); ctx.store.remove('assign', `${day(4)}_m_avi`); clock('2027-01-06T10:02:00');
  const d = knows.weekStatus(ctx, W).rows[0].diff; assert.deepEqual([d.added.map(x => x.date), d.gone.map(x => x.st.name), state('avi')], [[day(5)], ['בוקר'], 'changed']);
  knows.markTold(ctx, W, 'avi'); assert.equal(state('avi'), 'told');
  clock('2027-01-06T10:03:00'); put(4, 'm', 'avi'); ctx.store.remove('assign', `${day(5)}_n_avi`); assert.equal(state('avi'), 'changed', 'what the group or an older message said does not count');
});
test('the group knows everything; whoever is taken off later has to hear', () => {
  put(4, 'm', 'avi'); put(5, 'm', 'noa'); knows.markPublished(ctx, W, { group: true, note: 'היי' }); assert.deepEqual([state('avi'), state('noa')], ['group', 'group']);
  ctx.store.remove('assign', `${day(5)}_m_noa`); assert.equal(state('noa'), 'changed'); assert.equal(knows.weekStatus(ctx, W).changed.length, 1);
  clock('2027-01-06T11:00:00'); knows.markPublished(ctx, W); assert.equal(state('noa'), 'changed', 'saving without sending tells nobody'); assert.equal(state('avi'), 'group');
  knows.saveNote(ctx, W, 'אחרת'); assert.equal(state('avi'), 'note');
});
test('"got it" is the newest word until something changes; hours count, a new name does not; what is over is not news', () => {
  put(4, 'm', 'avi'); put(1, 'm', 'avi'); knows.markPublished(ctx, W); clock('2027-01-06T10:05:00'); knows.confirmSeen(ctx.as('avi'), W); assert.equal(state('avi'), 'seen');
  ctx.store.update('shiftTypes', 'm', { name: 'פתיחה' }); assert.equal(state('avi'), 'seen');
  ctx.store.remove('assign', `${day(1)}_m_avi`); assert.equal(state('avi'), 'seen', 'Monday is over');
  kinds.saveKind(ctx, 'm', { start: '05:30' }); const r = knows.weekStatus(ctx, W).rows[0]; assert.equal(r.state, 'changed'); assert.equal(r.diff.moved[0].was.start, '06:00');
  clock('2027-01-20T10:00:00'); assert.equal(knows.weekStatus(ctx, W).waiting.length, 0);
});
test('"not sent after all" puts back what was there', () => {
  put(4, 'm', 'avi'); knows.markPublished(ctx, W); const was = knows.toldNow(ctx, W, 'avi'); clock('2027-01-06T10:01:00'); knows.markTold(ctx, W, 'avi'); knows.restoreTold(ctx, W, 'avi', was); assert.equal(state('avi'), 'new');
});
test('hours that wait for next week keep waiting when something else changes meanwhile', () => {
  put(1, 'm', 'avi'); kinds.saveKind(ctx, 'm', { start: '07:00' }, { from: day(7) }); kinds.saveKind(ctx, 'm', { h5: '05:00-12:00' });
  assert.deepEqual([1, 4, 5, 8, 12].map(n => hrs('m', day(n))), ['06:00-14:00', '06:00-14:00', '05:00-12:00', '07:00-14:00', '05:00-12:00']);
  put(4, 'm', 'noa'); assert.equal(kinds.affected(ctx, 'm', { h5: '' }).length, 0, 'Thursday does not move');
});
test('a week the previous version published and told: still known when nothing changed, a fresh start when something did', () => {
  put(4, 'm', 'avi'); put(5, 'm', 'noa'); const old = l => { let x = 0; for (const c of l.join()) x = (x * 31 + c.charCodeAt(0)) >>> 0; return `${l.length}-${x.toString(36)}`; };
  const one = n => old([`${day(n)}|m|06:00-14:00`]), T = '2027-01-05T08:00:00.000Z';
  ctx.store.put('weeks', { id: W, published: true, note: 'היי', pub: { at: T, who: { avi: one(4), noa: one(5) } }, told_avi: `${one(4)}~${T.replace('08', '09')}~${old(['היי'])}` });
  assert.deepEqual([state('avi'), state('noa')], ['told', 'new']);
  put(6, 'm', 'avi'); assert.equal(state('avi'), 'new', 'nobody can say what changed, so not "changed"');
});
test('saving again tells nobody anything new and takes nothing away; the one who publishes knows', () => {
  put(4, 'm', 'avi'); put(4, 'm', 'dana'); knows.markPublished(ctx, W, { note: 'היי' }); assert.equal(state('dana', { ...ctx, me: () => ({ id: 'omer' }) }), 'told');
  clock('2027-01-06T10:01:00'); knows.markTold(ctx, W, 'avi'); clock('2027-01-06T10:02:00'); knows.markPublished(ctx, W); assert.equal(state('avi'), 'told');
});
test('phones with a wrong clock: the last word is still the last', () => {
  put(4, 'm', 'avi'); knows.markPublished(ctx, W); clock('2027-01-06T13:00:00'); knows.confirmSeen(ctx.as('avi'), W);
  clock('2027-01-06T10:05:00'); put(5, 'm', 'avi'); assert.equal(state('avi'), 'changed'); knows.markTold(ctx, W, 'avi'); assert.equal(state('avi'), 'told');
  put(6, 'm', 'avi'); knows.markPublished(ctx, W, { group: true }); assert.equal(state('avi'), 'told'); assert.equal(knows.weekStatus(ctx, W).waiting.length, 0);
});
test('"got it" pressed while the manager was still answering stays; constraints somebody filled in stay too', () => {
  put(4, 'm', 'avi'); ctx.store.put('avail', { id: `${W}_avi`, weekStart: W, empId: 'avi', marks: { x: 'no' } }); knows.markPublished(ctx, W);
  const said = { mark: knows.markOf(knows.weekShifts(ctx, W).avi), note: undefined, at: Date.now() + 1000 };
  clock('2027-01-06T10:03:00'); knows.confirmSeen(ctx.as('avi'), W); clock('2027-01-06T10:04:00'); knows.markTold(ctx, W, 'avi', said); assert.equal(state('avi'), 'seen');
  assert.deepEqual(ctx.store.get('avail', `${W}_avi`).marks, { x: 'no' }); const bare = ctx.store.put; let sent; ctx.store.put = (c, d) => { sent = d; return bare(c, d); };
  delete rows.avail[`${W}_avi`]; knows.confirmSeen(ctx.as('avi'), W); assert.equal('marks' in sent, false); ctx.store.put = bare;
});
