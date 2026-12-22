// Lists of people as they are really pasted, and the automatic scheduler's arithmetic. Without a screen.
process.env.TZ = 'Asia/Jerusalem';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const el = () => ({ style: { setProperty() {} }, classList: { add() {}, toggle() {}, remove() {} }, append() {}, appendChild() {}, setAttribute() {}, addEventListener() {}, dataset: {} });
globalThis.document = { addEventListener() {}, createElement: el, createTextNode: el, body: el(), documentElement: el(), querySelector: () => null, querySelectorAll: () => [] };
globalThis.window = globalThis; globalThis.addEventListener = () => {}; globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }; globalThis.location = { hash: '', origin: 'https://x', pathname: '/' }; globalThis.history = { state: null, replaceState() {}, pushState() {} };
const { parsePeople, review } = await import('../../src/js/app/team-parse.js');
const read = t => parsePeople(t).map(p => [p.name, p.phone]);

test('a pasted list, in every way people write one', () => {
  assert.deepEqual(read('אבי 050-1112233'), [['אבי', '050-1112233']]);
  assert.deepEqual(read('050-1112233 אבי כהן'), [['אבי כהן', '050-1112233']]);
  assert.deepEqual(read('+972 50-111-2233, נועה'), [['נועה', '050-1112233']]);
  assert.deepEqual(read('אבי, נועה, טל'), [['אבי', ''], ['נועה', ''], ['טל', '']]);
  assert.deepEqual(read('הצוות שלנו:\n1. אבי - 0501112233\n2) נועה: 052 444 5566\n3 טל\n• רון (054.777.8899)\n---'), [['אבי', '050-1112233'], ['נועה', '052-4445566'], ['טל', ''], ['רון', '054-7778899']]);
  assert.deepEqual(read('\u200fאבי כהן\u200f\n\u202a+972\u00a050\u2011111\u20112233\u202c\nנועה\n+972 52-444-5566'), [['אבי כהן', '050-1112233'], ['נועה', '052-4445566']], 'contacts: the number on the next line');
  assert.deepEqual(read('050-1112233\nאבי\n052-4445566\nנועה'), [['אבי', '050-1112233'], ['נועה', '052-4445566']]);
  assert.deepEqual(read('[22.12.2026, 10:31:05] דנה: אבי 050-1112233\n22.12.2026, 10:32 - דנה: נועה 052-4445566\n[22.12.2026, 10:33] טל: 050-9998877'), [['אבי', '050-1112233'], ['נועה', '052-4445566'], ['טל', '050-9998877']], 'WhatsApp messages: not the one who wrote them');
  assert.deepEqual(read('אבי 050-1112233, נועה 052-4445566'), [['אבי', '050-1112233'], ['נועה', '052-4445566']]);
  assert.deepEqual(read('050-1112233 אבי 052-4445566 נועה'), [['אבי', '050-1112233'], ['נועה', '052-4445566']]);
  assert.deepEqual(read('אבי 03-5551234 / 050-1112233'), [['אבי', '050-1112233']], 'the whole mobile of the two');
  assert.deepEqual(read('אבי 050-111223'), [['אבי', '050-111223']], 'a missing digit is kept, to be noticed');
  assert.deepEqual(read('אבי, נייד: 050-1112233'), [['אבי', '050-1112233']]);
  assert.deepEqual(read('  \n\n'), []);
});
test('what the list means for this team', () => {
  const team = [{ id: 'a', name: 'אבי', phone: '' }, { id: 'n', name: 'נועה לוי', phone: '052-4445566' }, { id: 't', name: 'טל', phone: '050-9998877' }];
  const is = t => review(parsePeople(t), team).map(r => [r.kind, r.warn, r.e && r.e.id]);
  assert.deepEqual(is('אבי כהן 050-1112233'), [['fill', '', 'a']]);
  assert.deepEqual(is('אבי כהן 050-1112233\nאבי לוי 050-1112244'), [['fill', '', 'a'], ['new', '', null]], 'one אבי gets one number');
  assert.deepEqual(is('נועה'), [['known', '', 'n']]);
  assert.deepEqual(is('נועה 054-0000001'), [['new', '', null]], 'another נועה, with another number');
  assert.deepEqual(is('טל 054-0000001'), [['known', 'differs', 't']], 'a number that is there is not replaced');
  assert.deepEqual(is('+972 52-444-5566'), [['known', '', 'n']]);
  assert.deepEqual(is('054-0000001'), [['nameless', '', null]]);
  assert.deepEqual(is('רון 054-000001\nרון\nגיל 050-9998877'), [['new', 'short', null], ['twice', '', null], ['new', 'taken', null]]);
});

// ---------- the scheduler ----------
const { plan } = await import('../../src/js/modules/schedule/plan.js');
const ui = await import('../../src/js/ui/index.js');
const RealDate = Date; const NOW = new RealDate('2027-01-06T10:00:00').getTime(); // a Wednesday
globalThis.Date = class extends RealDate { constructor(...a) { a.length ? super(...a) : super(NOW); } static now() { return NOW; } };
const W = '2027-01-10', day = n => ui.addDays(W, n), LETTERS = 'אבגדהוזחטיכל';
let rows, ctx;
beforeEach(() => {
  rows = { shiftTypes: {
    m: { name: 'בוקר', start: '06:00', end: '14:00', need: [3, 3, 3, 3, 3, 4, 3], order: 1 }, e: { name: 'ערב', start: '14:00', end: '22:00', need: [2, 2, 2, 3, 3, 3, 4], order: 2 },
    n: { name: 'לילה', start: '22:00', end: '03:00', need: [2, 2, 2, 3, 4, 4, 4], order: 3 } }, assign: {}, avail: {}, employees: {}, swaps: {}, weeks: {} };
  const list = c => Object.entries(rows[c]).map(([id, d]) => ({ ...d, id }));
  ctx = { store: { list, get: (c, id) => (rows[c][id] ? { ...rows[c][id], id } : null) }, employees: () => list('employees'), allEmployees: () => list('employees') };
});
const team = (n, more = {}) => { for (let i = 0; i < n; i++) rows.employees['p' + i] = { name: LETTERS[i], jobs: [], ...more }; };
const load = P => Object.fromEntries(P.load.map(l => [l.e.id, l.n]));
const NEED = 62;

test('enough people: the week is full, everyone has a free day, and nobody is filled to the top', () => {
  team(12); const P = plan(ctx, W); assert.equal(P.totalOpen, NEED); assert.equal(P.missingSlots, 0); assert.equal(P.short, null);
  const n = Object.values(load(P)); assert.ok(Math.max(...n) <= 6 && n.filter(x => x === 6).length <= 4, n.join());
  for (const id in rows.employees) assert.equal(new Set(P.adds.filter(a => a.empId === id).map(a => a.date)).size, load(P)[id], 'one shift a day');
  assert.deepEqual(plan(ctx, W).adds, P.adds, 'the same answer every time');
  team(12, { maxShifts: 7 }); assert.ok(Math.max(...Object.values(load(plan(ctx, W)))) < 7, 'seven days in a row only when there is no other way');
});
test('not enough people: one number for the whole week, instead of a reason for every shift', () => {
  team(9); const P = plan(ctx, W); assert.deepEqual(P.short, { need: 62, have: 54, people: 2 }); assert.equal(P.adds.length, 54); assert.equal(P.missingSlots, 8);
});
test('one hard shift is explained by itself', () => {
  team(12); rows.shiftTypes.m.jobs = ['אופה']; for (const i of [0, 1, 2, 3, 4, 5]) rows.employees['p' + i].jobs = ['אופה'];
  rows.avail.x = { weekStart: W, empId: 'p0', marks: { [day(1) + '|m']: 'no' } }; rows.avail.y = { weekStart: W, empId: 'p1', marks: { [day(1) + '|m']: 'no' } };
  for (const i of [2, 3]) rows.avail['z' + i] = { weekStart: W, empId: 'p' + i, marks: { [day(1) + '|m']: 'no' } };
  const P = plan(ctx, W); assert.equal(P.short, null); const x = P.missing.find(m => m.date === day(1) && m.st.id === 'm'); assert.ok(x); assert.match(x.reason, /בלי התפקיד/); assert.match(x.reason, /ביקשו לא/);
});
test('the most for this run: more, less, or not at all; the person\'s own maximum is only where it starts', () => {
  team(12); rows.employees.p0.maxShifts = 0; assert.ok(!('p0' in load(plan(ctx, W))));
  const l = load(plan(ctx, W, { caps: { p0: 2, p1: 0, p2: 1, p3: 7 } })); assert.equal(l.p0, 2); assert.ok(!('p1' in l)); assert.equal(l.p2, 1); assert.ok(l.p3 <= 7);
});
test('as last week, then filling the rest: the same people in the same places wherever it still works', () => {
  team(12); const put = (n, k, e) => { rows.assign[`${ui.addDays(W, n - 7)}_${k}_${e}`] = { date: ui.addDays(W, n - 7), shiftId: k, empId: e }; };
  for (const n of [0, 1, 2, 3]) { put(n, 'm', 'p5'); put(n, 'n', 'p6'); } put(1, 'e', 'p7'); rows.avail.x = { weekStart: W, empId: 'p7', marks: { [day(1) + '|e']: 'no' } };
  const P = plan(ctx, W, { like: true }), has = (n, k, e) => P.adds.some(a => a.date === day(n) && a.shiftId === k && a.empId === e);
  for (const n of [0, 1, 2, 3]) assert.ok(has(n, 'm', 'p5') && has(n, 'n', 'p6')); assert.ok(!has(1, 'e', 'p7'), 'not against a wish'); assert.equal(P.totalOpen, NEED); assert.equal(P.missingSlots, 0);
});
test('fast enough to follow a finger', () => { team(12); const t = performance.now(); for (let i = 0; i < 5; i++) plan(ctx, W); const ms = (performance.now() - t) / 5; assert.ok(ms < 150, `${ms}ms`); console.log(`${Math.round(ms)}ms a run`); });
