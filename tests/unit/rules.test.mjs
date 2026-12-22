// Who may do what, checked on the real schema.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../server.mjs';

let s, boss, ann, ben, n = 0;
const op = (c, i, act, rest = {}) => ({ op: `op-${String(++n).padStart(8, '0')}`, c, i, act, ...rest });
const push = async (t, ...ops) => (await s.rpc('push', { p_ops: ops }, t)).results.map(r => r.error || 'ok');
const doc = async (c, i) => (await s.sql('select data, deleted from public.hagvul_docs where col = $1 and id = $2', [c, i]))[0];
const today = new Date().toISOString().slice(0, 10);

before(async () => {
  s = await startServer();
  await s.seed([
    { col: 'employees', id: 'boss', data: { name: 'Boss', role: 'manager', active: true } },
    { col: 'employees', id: 'ann', data: { name: 'Ann', role: 'staff', active: true, jobs: [] } },
    { col: 'employees', id: 'ben', data: { name: 'Ben', role: 'staff', active: true, jobs: [] } },
    { col: 'suppliers', id: 'flour', data: { name: 'Flour', phone: '' } },
    { col: 'suppliers', id: 'milk', data: { name: 'Milk', phone: '0501' } },
    { col: 'assign', id: 'a1', data: { date: '2027-01-01', shiftId: 'm', empId: 'ann' } },
  ]);
  [boss, ann, ben] = [await s.signIn('boss'), await s.signIn('ann'), await s.signIn('ben')];
});
after(() => s.close());

test('nobody reaches the tables or the inner functions directly', async () => {
  for (const q of ['select * from public.hagvul_docs', 'select * from public.hagvul_history', 'select * from public.hagvul_sessions', 'select * from public.hagvul_codes', 'select * from public.hagvul_config',
    "insert into public.hagvul_docs (col, id) values ('x','y')", "select public.hagvul_issue_code('boss','x')", 'select public.hagvul_me()', "select nextval('public.hagvul_rev')", 'delete from public.hagvul_history where true']) {
    await assert.rejects(s.asPhone({ 'x-team-token': boss }, tx => tx.query(q)), /permission denied/, q);
  }
});
test('no token, a wrong token: nothing', async () => {
  for (const t of ['', 'nope']) for (const [f, a] of [['pull', {}], ['push', { p_ops: [op('cart', 'x', 'new')] }], ['invite', { p_emp: 'boss' }], ['devices', {}], ['revoke', { p_emp: 'boss' }], ['changes', { p_cols: ['temps'] }]])
    assert.deepEqual(await s.rpc(f, a, t), { error: 'signed_out' }, f);
});
test('codes: case and dashes do not matter, wrong ones slow down, expired ones fail', async () => {
  const c = await s.code('ann');
  assert.ok((await s.rpc('login', { p_code: `${c.slice(0, 4)}-${c.slice(4)}`.toLowerCase() })).token);
  await s.sql("update public.hagvul_codes set expires_at = now() - interval '1 minute' where emp_id = 'ann'");
  assert.equal((await s.rpc('login', { p_code: c })).error, 'bad_code');
  for (let i = 0; i < 14; i++) await s.rpc('login', { p_code: 'WRONG' + i });
  assert.equal((await s.rpc('login', { p_code: await s.code('ann') })).error, 'slow_down');
  await s.sql('delete from public.hagvul_attempts where true');
});
test('invites and devices: managers for all, others only for themselves', async () => {
  assert.equal((await s.rpc('invite', { p_emp: 'boss' }, ann)).error, 'forbidden');
  assert.ok((await s.rpc('invite', { p_emp: 'ann' }, ann)).code);
  assert.ok((await s.rpc('invite', { p_emp: 'ben' }, boss)).code);
  assert.equal((await s.rpc('invite', { p_emp: 'ghost' }, boss)).error, 'gone');
  const own = (await s.rpc('devices', {}, ann)).devices;
  assert.ok(own.every(d => d.emp === 'ann') && own.filter(d => d.current).length === 1);
  const bossSid = (await s.rpc('devices', {}, boss)).devices.find(d => d.emp === 'boss').sid;
  assert.equal((await s.rpc('revoke', { p_sid: bossSid }, ann)).n, 0);
  assert.ok((await s.rpc('pull', {}, boss)).me);
  const extra = await s.signIn('ann');
  await s.rpc('revoke', { p_emp: 'ann' }, ann);
  assert.equal((await s.rpc('pull', {}, extra)).error, 'signed_out');
  assert.ok((await s.rpc('pull', {}, ann)).me, 'the phone in hand stays in');
});
test('settings-like things are for managers', async () => {
  for (const c of ['checks', 'fridges', 'shiftTypes', 'assign', 'weeks', 'settings', 'suppliers', 'products', 'employees']) {
    assert.deepEqual(await push(ann, op(c, 'n1', 'new', { set: { name: 'x' } })), ['forbidden'], c);
    assert.deepEqual(await push(boss, op(c, 'n1', 'new', { set: { name: 'x' } })), ['ok'], c);
    assert.deepEqual(await push(ann, op(c, 'n1', 'del')), ['forbidden'], c);
    assert.deepEqual(await push(boss, op(c, 'n1', 'del')), ['ok'], c);
  }
  assert.deepEqual(await push(ann, op('nonsense', 'x', 'new', { set: {} })), ['bad_col']);
  assert.deepEqual(await push(ann, op('suppliers', 'flour', 'set', { set: { phone: '052' } }), op('suppliers', 'flour', 'set', { set: { phone: '053' } }), op('suppliers', 'milk', 'set', { set: { phone: '9' } })), ['ok', 'forbidden', 'forbidden']);
});
test('people: only your own name and phone, never your role; one manager always stays', async () => {
  assert.deepEqual(await push(ann, op('employees', 'ann', 'set', { set: { phone: '1' } }), op('employees', 'ann', 'set', { set: { role: 'manager' } }), op('employees', 'ben', 'set', { set: { phone: '1' } })), ['ok', 'forbidden', 'forbidden']);
  assert.deepEqual(await push(boss, op('employees', 'boss', 'set', { set: { role: 'staff' } }), op('employees', 'boss', 'set', { set: { active: false } }), op('employees', 'boss', 'del')), ['last_manager', 'last_manager', 'last_manager']);
});
test('someone who left is out at once, on every phone', async () => {
  await push(boss, op('employees', 'tmp', 'new', { set: { name: 'Tmp', role: 'staff', active: true } }));
  const t = await s.signIn('tmp'), code = await s.code('tmp');
  assert.ok((await s.rpc('pull', {}, t)).me);
  await push(boss, op('employees', 'tmp', 'set', { set: { active: false } }));
  assert.equal((await s.rpc('pull', {}, t)).error, 'signed_out');
  assert.equal((await s.rpc('login', { p_code: code })).error, 'bad_code');
});
test('two people, one line: different fields both survive', async () => {
  await push(ann, op('cart', 'flour', 'new', { set: { name: 'קמח', qty: 2, note: '' } }));
  await push(ann, op('cart', 'flour', 'set', { set: { qty: 10 } })); await push(ben, op('cart', 'flour', 'set', { set: { note: 'מלא' } }));
  assert.deepEqual((await doc('cart', 'flour')).data, { name: 'קמח', qty: 10, note: 'מלא' });
});
test('a deleted line is not brought back by a late edit, and the same change twice counts once', async () => {
  await push(ann, op('cart', 'salt', 'new', { set: { name: 'מלח', qty: 1 } })); await push(ben, op('cart', 'salt', 'del'));
  assert.deepEqual(await push(ann, op('cart', 'salt', 'set', { set: { qty: 5 } })), ['gone']);
  const o = op('cart', 'salt', 'new', { set: { name: 'מלח', qty: 3 } });
  await push(ann, o); const r = (await s.sql("select rev from public.hagvul_docs where id = 'salt'"))[0].rev; await push(ann, o);
  assert.equal((await s.sql("select rev from public.hagvul_docs where id = 'salt'"))[0].rev, r);
});
test('one refused or broken change does not hold up the rest', async () => {
  assert.deepEqual(await push(ann, op('cart', 'a', 'new', { set: { qty: 1 } }), { op: 'x' }, op('weeks', 'w', 'new', { set: {} }), op('cart', 'b', 'new', { set: { qty: 1 } })), ['ok', 'bad_request', 'forbidden', 'ok']);
});
test('names and times are stamped by the server', async () => {
  await push(ann, op('temps', 't1', 'new', { set: { fridgeId: 'f', value: 4, by: 'Boss', byId: 'boss', at: '2099-01-01T00:00:00Z' } }));
  const t = (await doc('temps', 't1')).data;
  assert.equal(t.by, 'Ann'); assert.equal(t.byId, 'ann'); assert.ok(Date.parse(t.at) <= Date.now() + 5000);
  await push(ann, op('orders', 'o1', 'new', { set: { supplierId: 'flour', lines: [], status: 'sent', sentBy: 'Boss', sentById: 'boss' } }));
  assert.equal((await doc('orders', 'o1')).data.sentBy, 'Ann');
  assert.deepEqual(await push(ben, op('orders', 'o1', 'set', { set: { sentBy: 'Ben' } }), op('orders', 'o1', 'set', { set: { status: 'received', receivedBy: 'Boss' } }), op('orders', 'o1', 'del')), ['forbidden', 'ok', 'forbidden']);
  assert.equal((await doc('orders', 'o1')).data.receivedBy, 'Ben');
});
test('food-safety records: yours the same day, a reading never changes, everything is in the history', async () => {
  const id = `${today}_c1`, mk = extra => op('checkLogs', id, 'new', { set: { period: today, checkId: 'c1', ok: true, note: '', ...extra } });
  assert.deepEqual(await push(ann, op('checkLogs', 'other', 'new', { set: { period: today, checkId: 'c1', ok: true } })), ['bad_id']);
  await push(ann, mk());
  assert.deepEqual(await push(ben, op('checkLogs', id, 'del'), op('checkLogs', id, 'set', { set: { note: 'x' } })), ['forbidden', 'forbidden']);
  assert.deepEqual(await push(ann, op('checkLogs', id, 'del')), ['ok']);
  const back = (await doc('checkLogs', id)).data;
  assert.deepEqual(await push(ben, op('checkLogs', id, 'new', { set: { ...back, note: 'mine now' } })), ['ok'], 'a new mark is allowed, under the name of whoever makes it');
  assert.equal((await doc('checkLogs', id)).data.by, 'Ben');
  await s.sql("update public.hagvul_docs set data = data || '{\"at\":\"2020-01-01T00:00:00Z\"}' where id = $1", [id]);
  assert.deepEqual(await push(ben, op('checkLogs', id, 'del')), ['forbidden']); assert.deepEqual(await push(boss, op('checkLogs', id, 'del')), ['ok']);
  assert.deepEqual(await push(ann, op('temps', 't1', 'set', { set: { value: 1 } }), op('temps', 't1', 'set', { set: { action: 'תוקן' } })), ['forbidden', 'ok']);
  assert.deepEqual(await push(boss, op('temps', 't1', 'set', { set: { value: 1 } })), ['forbidden'], 'not even a manager');
  const h = (await s.rpc('changes', { p_cols: ['checkLogs', 'temps'] }, ann)).changes;
  assert.ok(h.some(x => x.act === 'del' && x.emp_name === 'Boss' && x.before.by === 'Ben') && h.some(x => x.act === 'set' && x.after.action === 'תוקן'));
  assert.equal((await s.rpc('changes', { p_cols: ['employees'] }, ann)).error, 'forbidden');
});
test('undo puts back the original, with its original name', async () => {
  await push(ann, op('posts', 'p1', 'new', { set: { kind: 'note', text: 'שלום', acks: [] } })); await push(ben, op('posts', 'p1', 'set', { add: { acks: ['ben'] } }));
  const was = (await doc('posts', 'p1')).data;
  await push(boss, op('posts', 'p1', 'del')); assert.deepEqual(await push(boss, op('posts', 'p1', 'new', { set: was })), ['ok']);
  assert.deepEqual((await doc('posts', 'p1')).data, was);
});
test('the board: acks only for yourself, pinning for managers, text for its writer', async () => {
  await push(ann, op('posts', 'p2', 'new', { set: { kind: 'note', text: 'x', byId: 'boss', acks: ['boss'] } }));
  assert.deepEqual((await doc('posts', 'p2')).data.acks, []); assert.equal((await doc('posts', 'p2')).data.byId, 'ann');
  await push(boss, op('posts', 'p2', 'set', { add: { acks: ['boss'] } })); await push(ben, op('posts', 'p2', 'set', { add: { acks: ['ben'] } }));
  assert.deepEqual((await doc('posts', 'p2')).data.acks, ['boss', 'ben']);
  assert.deepEqual(await push(ben, op('posts', 'p2', 'set', { rem: { acks: ['boss'] } }), op('posts', 'p2', 'set', { set: { text: 'y' } }), op('posts', 'p2', 'set', { set: { pinned: true } }), op('posts', 'p2', 'del')), ['forbidden', 'forbidden', 'forbidden', 'forbidden']);
  assert.deepEqual(await push(ann, op('posts', 'p2', 'set', { set: { text: 'y' } }), op('posts', 'p2', 'del')), ['ok', 'ok']);
});
test('swaps: ask for your own shift, first to take it gets it', async () => {
  const ask = { assignId: 'a1', date: '2027-01-01', shiftId: 'm', fromEmp: 'ann', toEmp: null, status: 'open', note: '' };
  assert.deepEqual(await push(ben, op('swaps', 's1', 'new', { set: ask })), ['forbidden']);
  assert.deepEqual(await push(ann, op('swaps', 's1', 'new', { set: ask }), op('swaps', 's1', 'set', { set: { status: 'taken', toEmp: 'ann' } }), op('swaps', 's1', 'set', { set: { status: 'approved' } })), ['ok', 'forbidden', 'forbidden']);
  assert.deepEqual(await push(ben, op('swaps', 's1', 'set', { set: { status: 'taken', toEmp: 'ben' } })), ['ok']);
  await push(boss, op('employees', 'cat', 'new', { set: { name: 'Cat', role: 'staff', active: true } }));
  assert.deepEqual(await push(await s.signIn('cat'), op('swaps', 's1', 'set', { set: { status: 'taken', toEmp: 'cat' } })), ['taken']);
  assert.deepEqual(await push(ben, op('swaps', 's1', 'set', { set: { status: 'open', toEmp: null } })), ['ok']);
  assert.deepEqual(await push(ann, op('swaps', 's1', 'set', { set: { status: 'cancelled' } })), ['ok']);
});
test('availability is personal; documents belong to whoever added them', async () => {
  const a = { weekStart: '2027-01-03', empId: 'ann', marks: {} };
  assert.deepEqual(await push(ben, op('avail', '2027-01-03_ann', 'new', { set: a })), ['forbidden']); assert.deepEqual(await push(ann, op('avail', '2027-01-03_ann', 'new', { set: a })), ['ok']);
  await s.asPhone({ 'x-team-token': ann }, tx => tx.query("insert into storage.objects (bucket_id, name) values ('hagvul-files','2027/a.jpg')"));
  await push(ann, op('files', 'f1', 'new', { set: { title: 'דוח', pages: [{ path: '2027/a.jpg' }] } }));
  assert.deepEqual(await push(ben, op('files', 'f1', 'set', { set: { title: 'x' } }), op('files', 'f1', 'del'), op('files', 'f1', 'set', { set: { replacedBy: 'f2' } })), ['forbidden', 'forbidden', 'ok']);
  const del = t => s.asPhone({ 'x-team-token': t }, tx => tx.query("delete from storage.objects where name = '2027/a.jpg' returning 1")).then(r => r.rows.length);
  assert.equal(await del(ben), 0); assert.equal(await del('nope'), 0); assert.equal(await del(ann), 1);
  await assert.rejects(s.asPhone({}, tx => tx.query("insert into storage.objects (bucket_id, name) values ('hagvul-files','2027/b.jpg')")), /row-level security/);
});
test('pull: pages, and a fresh phone skips what it does not need', async () => {
  const seen = []; let since = 0, r; do { r = await s.rpc('pull', { p_since: since, p_limit: 7 }, boss); seen.push(...r.rows.map(x => x.r)); since = r.rev; } while (r.more);
  assert.equal(new Set(seen).size, seen.length); assert.equal(seen.length, (await s.sql('select count(*)::int n from public.hagvul_docs'))[0].n);
  const fresh = await s.rpc('pull', { p_fresh: true }, boss); assert.ok(fresh.rows.every(x => !x.x || ['checks', 'fridges', 'shiftTypes'].includes(x.c)));
});
