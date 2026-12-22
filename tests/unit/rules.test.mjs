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
  assert.ok((await s.rpc('login', { p_code: `${c.slice(0, 5)}-${c.slice(5)}`.toLowerCase() })).token);
  await s.sql("update public.hagvul_codes set expires_at = now() - interval '1 minute' where emp_id = 'ann'");
  assert.equal((await s.rpc('login', { p_code: c })).error, 'bad_code');
  for (let i = 0; i < 39; i++) await s.rpc('login', { p_code: 'WRONG' + i });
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
  assert.deepEqual(await push(ben, op('checkLogs', id, 'del'), op('checkLogs', id, 'set', { set: { note: 'x' } })), ['forbidden', 'ok']);
  assert.equal((await doc('checkLogs', id)).data.note, 'Ben: x', 'words of someone else are added, with their name');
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
  assert.deepEqual(await push(boss, op('swaps', 's1', 'set', { set: { status: 'taken', toEmp: 'boss' } })), ['taken'], 'a manager a moment behind, too');
  assert.deepEqual(await push(ben, op('swaps', 's1', 'set', { set: { status: 'open', toEmp: null } })), ['ok']);
  assert.deepEqual(await push(ann, op('swaps', 's1', 'set', { set: { status: 'cancelled' } })), ['ok']);
});
test('availability is personal; documents belong to whoever added them', async () => {
  const a = { weekStart: '2027-01-03', empId: 'ann', marks: {} };
  assert.deepEqual(await push(ben, op('avail', '2027-01-03_ann', 'new', { set: a })), ['forbidden']); assert.deepEqual(await push(ann, op('avail', '2027-01-03_ann', 'new', { set: a })), ['ok']);
  await s.asPhone({ 'x-team-token': ann }, tx => tx.query("insert into storage.objects (bucket_id, name) values ('hagvul-files','ann/2027/a.jpg')"));
  await push(ann, op('files', 'f1', 'new', { set: { title: 'דוח', pages: [{ path: 'ann/2027/a.jpg' }] } }));
  assert.deepEqual(await push(ben, op('files', 'f1', 'set', { set: { title: 'x' } }), op('files', 'f1', 'del'), op('files', 'f1', 'set', { set: { replacedBy: 'ghost' } })), ['forbidden', 'forbidden', 'forbidden']);
  assert.deepEqual(await push(ben, op('files', 'f2', 'new', { set: { title: 'חדש', pages: [] } }), op('files', 'f1', 'set', { set: { replacedBy: 'f2' } }), op('files', 'f1', 'set', { set: { replacedBy: '' } }), op('files', 'f2', 'del'), op('files', 'f1', 'set', { set: { replacedBy: '' } })), ['ok', 'ok', 'forbidden', 'ok', 'ok']);
  const del = t => s.asPhone({ 'x-team-token': t }, tx => tx.query("delete from storage.objects where name = 'ann/2027/a.jpg' returning 1")).then(r => r.rows.length);
  assert.equal(await del(ben), 0); assert.equal(await del('nope'), 0); assert.equal(await del(ann), 1);
  await assert.rejects(s.asPhone({}, tx => tx.query("insert into storage.objects (bucket_id, name) values ('hagvul-files','ann/2027/b.jpg')")), /row-level security/);
});
test('pull: pages, and a fresh phone skips what it does not need', async () => {
  const seen = []; let since = 0, r; do { r = await s.rpc('pull', { p_since: since, p_limit: 7 }, boss); seen.push(...r.rows.map(x => x.r)); since = r.rev; } while (r.more);
  assert.equal(new Set(seen).size, seen.length); assert.equal(seen.length, (await s.sql('select count(*)::int n from public.hagvul_docs'))[0].n);
  const fresh = await s.rpc('pull', { p_fresh: true }, boss); assert.ok(fresh.rows.every(x => !x.x || ['checks', 'fridges', 'shiftTypes'].includes(x.c)));
});

// ---- attacks: someone with a valid token talking to the server without the app
const past = d => new Date(Date.now() - d * 864e5).toISOString();
const at0 = (c, i, at) => s.sql("update public.hagvul_docs set data = data || jsonb_build_object('at', $3::text) where col = $1 and id = $2", [c, i, at]);

test('attack: rewriting, claiming or back-filling food-safety marks', async () => {
  const id = `${today}_x1`, set = extra => ({ set: { period: today, checkId: 'x1', ok: false, note: 'חלודה', ...extra } });
  await push(ann, op('checkLogs', id, 'new', set())); 
  assert.deepEqual(await push(ben, op('checkLogs', id, 'set', { set: { at: new Date().toISOString() } })), ['forbidden']);
  assert.equal((await doc('checkLogs', id)).data.byId, 'ann');
  await push(ben, op('checkLogs', id, 'set', { set: { ok: true, note: 'תוקן' } })); // a real fix is signed by whoever made it, now
  const d = (await doc('checkLogs', id)).data; assert.equal(d.byId, 'ben'); assert.ok(Date.now() - Date.parse(d.at) < 60000);
  await at0('checkLogs', id, past(2));
  assert.deepEqual(await push(ben, op('checkLogs', id, 'set', { set: { note: 'אחר' } }), op('checkLogs', id, 'set', { unset: ['period'] }), op('checkLogs', id, 'set', { set: { checkId: 'zz' } }), op('checkLogs', id, 'del')), ['ok', 'bad_id', 'bad_id', 'forbidden']);
  assert.equal((await doc('checkLogs', id)).data.note, 'תוקן · Ben: אחר');
  const old = past(40).slice(0, 10);
  assert.deepEqual(await push(ben, op('checkLogs', `${old}_x1`, 'new', { set: { period: old, checkId: 'x1', ok: true, at: past(40) } }), op('checkLogs', 'junk', 'new', { set: { ok: true } })), ['too_late', 'bad_id']);
  assert.deepEqual(await push(ben, op('temps', 'bd', 'new', { set: { fridgeId: 'f', value: 3, at: past(4) } })), ['too_late']); assert.equal(await doc('temps', 'bd'), undefined);
  await push(ben, op('temps', 'inf', 'new', { set: { fridgeId: 'f', value: 3, at: '-infinity' } }), op('temps', 'late', 'new', { set: { fridgeId: 'f', value: 3, at: past(1), savedAt: 'x' } }));
  assert.ok(Date.now() - Date.parse((await doc('temps', 'inf')).data.at) < 60000);
  const late = (await doc('temps', 'late')).data; assert.equal(late.at.slice(0, 16), past(1).slice(0, 16)); assert.ok(late.savedAt, 'entered later is written on it');
});
test('two people mark the same check at once: the first keeps it, and it is no correction', async () => {
  const id = `${today}_x2`, m = op('checkLogs', id, 'new', { set: { period: today, checkId: 'x2', ok: true, note: '' } });
  assert.deepEqual([await push(ann, m), await push(ben, { ...m, op: m.op + 'b' })], [['ok'], ['ok']]); assert.equal((await doc('checkLogs', id)).data.byId, 'ann');
  const all = (await s.rpc('changes', { p_cols: ['checkLogs'], p_id: id }, ann)).changes; assert.equal(all.length, 1);
  assert.equal((await s.rpc('changes', { p_cols: ['checkLogs'], p_id: id, p_fixes: true }, ann)).changes.length, 0);
});
test('attack: signing in someone else\'s name', async () => {
  await push(boss, op('actions', 'ac1', 'new', { set: { title: 'ידית', due: '2027-01-01', status: 'open' } }), op('pest', 'pe1', 'new', { set: { date: '2026-12-01', company: 'א', portal: false } }), op('orders', 'or1', 'new', { set: { supplierId: 'flour', lines: [], status: 'sent', receivedBy: 'Boss' } }), op('posts', 'po1', 'new', { set: { kind: 'missing', text: 'א', handled: true, handledBy: 'Boss' } }));
  await push(ben, op('actions', 'ac1', 'set', { set: { doneBy: 'Boss' } }), op('pest', 'pe1', 'set', { set: { portalBy: 'Boss' } }), op('orders', 'or1', 'set', { set: { receivedBy: 'Boss' } }), op('posts', 'po1', 'set', { set: { handledBy: 'Boss' } }));
  assert.equal((await doc('actions', 'ac1')).data.doneBy ?? null, null); assert.equal((await doc('pest', 'pe1')).data.portalBy ?? null, null); assert.equal((await doc('orders', 'or1')).data.receivedBy ?? null, null); assert.equal((await doc('posts', 'po1')).data.handledBy ?? null, null);
  await push(ben, op('actions', 'ac1', 'set', { set: { status: 'done', doneAt: today, doneBy: 'Boss' } })); assert.equal((await doc('actions', 'ac1')).data.doneBy, 'Ben');
  assert.deepEqual(await push(ben, op('actions', 'ac1', 'set', { set: { title: 'x' } }), op('actions', 'ac1', 'set', { set: { due: '2030-01-01' } }), op('pest', 'pe1', 'set', { set: { date: '2025-01-01' } }), op('pest', 'pe1', 'set', { set: { portal: true } })), ['forbidden', 'forbidden', 'forbidden', 'ok']);
  assert.equal((await doc('pest', 'pe1')).data.portalBy, 'Ben');
  assert.deepEqual(await push(ben, op('employees', 'ben', 'set', { set: { name: ' bo\u200bSS ' } }), op('employees', 'ben', 'set', { set: { name: 'Benny' } }), op('employees', 'ben', 'set', { set: { name: 'Ben' } })), ['name_taken', 'ok', 'ok']);
  await push(ann, op('temps', 'ta', 'new', { set: { fridgeId: 'f', value: 9, action: 'נזרק' } })); assert.deepEqual(await push(ben, op('temps', 'ta', 'set', { set: { action: '' } }), op('temps', 'ta', 'set', { unset: ['action'] })), ['forbidden', 'forbidden']);
});
test('attack: missing fields that slip past a comparison', async () => {
  await push(ann, op('avail', '2027-01-10_ann', 'new', { set: { weekStart: '2027-01-10', empId: 'ann', marks: { a: 'no' } } }));
  assert.deepEqual(await push(ben, op('avail', '2027-01-10_ann', 'set', { set: { empId: 'ben' } }), op('avail', '2027-01-10_ann', 'set', { unset: ['weekStart'], set: { empId: 'ben' } }), op('avail', 'x', 'new', { set: { empId: 'ben' } }), { ...op('cart', 'zz', 'x'), act: undefined }), ['forbidden', 'forbidden', 'bad_id', 'bad_request']);
  assert.deepEqual(await push(ann, op('swaps', 'sx', 'new', { set: { assignId: 'a1', fromEmp: 'ann' } }), op('swaps', 'sy', 'new', { set: { assignId: 'a1', fromEmp: 'ann', status: 'open', date: '1999-01-01' } })), ['bad_value', 'ok']);
  assert.equal((await doc('swaps', 'sy')).data.date, '2027-01-01');
});
test('attack: malformed documents', async () => {
  await push(ann, op('posts', 'pm', 'new', { set: { kind: 'note', text: 'x' } }));
  assert.deepEqual(await push(ann, op('posts', 'pm', 'set', { set: { acks: 5 } }), op('posts', 'pm', 'set', { set: { acks: {} } }), op('posts', 'pm', 'set', { set: { text: { a: 1 } } }), op('posts', 'pm', 'set', { set: { pinned: 1 } }), op('cart', 'cm', 'new', { set: { name: 7, qty: 1 } }), op('cart', 'cm', 'new', { set: { name: 'x', qty: 'רב' } }), op('cart', 'cm', 'new', { set: [1] }), op('orders', 'om', 'new', { set: { lines: [null] } }), op('posts', 'pm', 'set', { add: { text: ['x'] } })),
    ['bad_value', 'bad_value', 'bad_value', 'bad_value', 'bad_value', 'bad_value', 'bad_request', 'bad_value', 'bad_request']);
});
test('attack: huge changes', async () => {
  const big = 'x'.repeat(61000); assert.deepEqual(await push(ben, op('cart', 'big', 'new', { set: { name: big } })), ['too_big']);
  assert.equal((await s.rpc('push', { p_ops: Array.from({ length: 20 }, (_, i) => op('cart', 'big' + i, 'new', { set: { name: big } })) }, ben)).error, 'bad_request');
  for (let k = 0; k < 4; k++) await push(ben, ...Array.from({ length: 16 }, (_, i) => op('cart', `fat${k}-${i}`, 'new', { set: { name: big.slice(0, 55000) } })));
  let since = 0, r, n = 0; do { r = await s.rpc('pull', { p_since: since }, ann); assert.ok(JSON.stringify(r).length < 1200000); assert.ok(r.rows.length); n += r.rows.length; since = r.rev; } while (r.more);
  assert.equal(n, (await s.sql('select count(*)::int n from public.hagvul_docs'))[0].n);
  await s.sql("delete from public.hagvul_docs where id like 'fat%'");
  await s.sql("insert into public.hagvul_history (op, emp_id, emp_name, col, id, act) select 'flood' || g, 'ben', 'Ben', 'cart', 'x', 'set' from generate_series(1, 3001) g");
  assert.equal((await s.rpc('push', { p_ops: [op('cart', 'q', 'new', { set: { name: 'x' } })] }, ben)).error, 'busy'); assert.deepEqual(await push(ann, op('cart', 'q', 'new', { set: { name: 'x' } })), ['ok']);
  await s.sql("delete from public.hagvul_history where op like 'flood%'");
});
test('attack: files of others, and pages of a deleted document', async () => {
  const up = (t, name) => s.asPhone({ 'x-team-token': t }, tx => tx.query("insert into storage.objects (bucket_id, name) values ('hagvul-files', $1)", [name]));
  const del = (t, name) => s.asPhone({ 'x-team-token': t }, tx => tx.query('delete from storage.objects where name = $1 returning 1', [name])).then(r => r.rows.length);
  await assert.rejects(up(ben, 'ann/2027/z.jpg'), /row-level/); await up(ann, 'ann/2027/z.jpg'); assert.equal(await del(ben, 'ann/2027/z.jpg'), 0);
  await push(ann, op('files', 'fz', 'new', { set: { title: 'ת', pages: [{ path: 'ann/2027/z.jpg' }] } }), op('files', 'fz', 'del'));
  assert.deepEqual(await push(ben, op('files', 'fz', 'new', { set: { title: 'x', pages: [] } })), ['forbidden']); assert.equal(await del(boss, 'ann/2027/z.jpg'), 1);
});
test('someone who left: the live channel changes its name, and staff no longer see their number', async () => {
  await push(boss, op('employees', 'tm2', 'new', { set: { name: 'Tm2', phone: '0509', role: 'staff', active: true } })); const was = (await s.rpc('pull', {}, ann)).topic;
  await push(boss, op('employees', 'tm2', 'set', { set: { active: false } })); const r = await s.rpc('pull', { p_limit: 2000 }, ann);
  assert.notEqual(r.topic, was); assert.equal(r.rows.find(x => x.i === 'tm2').d.phone, undefined); assert.equal((await s.rpc('pull', { p_limit: 2000 }, boss)).rows.find(x => x.i === 'tm2').d.phone, '0509');
});
test('the same product added by two phones that did not know of each other: one line, the larger amount, nothing lost', async () => {
  await push(ann, op('cart', 'sum', 'new', { set: { name: 'סוכר', unit: 'ק״ג', qty: 10, note: 'חום', addedBy: 'Ann' } })); await push(ben, op('cart', 'sum', 'new', { set: { name: 'סוכר', unit: 'ק״ג', qty: 5, note: '', addedBy: 'Ben' } }));
  const d = (await doc('cart', 'sum')).data; assert.equal(d.qty, 10); assert.equal(d.note, 'חום'); assert.equal(d.addedBy, 'Ann');
});
// ---- what a second review found
test('an OK from a phone that did not know of a problem does not make the problem go away', async () => {
  const id = `${today}_y1`, mk = (ok, note, at) => op('checkLogs', id, 'new', { set: { period: today, checkId: 'y1', ok, note, at } });
  await push(ben, mk(false, 'נזילה', past(0.04)));
  assert.deepEqual(await push(ann, mk(true, '', past(0.1))), ['ok']); let d = (await doc('checkLogs', id)).data; assert.equal(d.ok, false); assert.equal(d.by, 'Ben'); assert.equal(d.note, 'נזילה');
  assert.deepEqual(await push(ann, mk(false, 'גם רטוב', past(0.01))), ['ok']); d = (await doc('checkLogs', id)).data; assert.equal(d.note, 'נזילה · Ann: גם רטוב'); assert.equal(d.byId, 'ben');
  assert.deepEqual(await push(ann, op('checkLogs', id, 'set', { set: { by: 'Ann', byId: 'ann', at: past(0), note: 'נזילה · Ann: גם רטוב, החמיר' } }), op('checkLogs', id, 'set', { set: { note: '' } })), ['ok', 'forbidden']);
  d = (await doc('checkLogs', id)).data; assert.equal(d.note, 'נזילה · Ann: גם רטוב · Ann: החמיר'); assert.equal(d.byId, 'ben');
  // whoever fixed it may take the fix back; the report underneath is not theirs to delete
  assert.deepEqual(await push(ann, op('checkLogs', id, 'set', { set: { ok: true, note: 'תוקן' } }), op('checkLogs', id, 'del')), ['ok', 'ok']);
  d = await doc('checkLogs', id); assert.equal(d.deleted, false); assert.equal(d.data.ok, false); assert.equal(d.data.byId, 'ben'); assert.equal(d.data.prev, undefined);
  assert.deepEqual(await push(ann, op('checkLogs', id, 'del')), ['forbidden']); assert.deepEqual(await push(boss, op('checkLogs', id, 'del')), ['ok']); assert.equal((await doc('checkLogs', id)).deleted, true);
  assert.deepEqual(await push(ann, op('checkLogs', `${today}_y2`, 'new', { set: { period: today, checkId: 'y2', ok: true, note: '', prev: { ok: false, by: 'Boss' } } })), ['bad_value']);
});
test('entered by mistake without reception and taken back: it is taken back here too', async () => {
  assert.deepEqual(await push(ann, op('temps', 'w1', 'new', { set: { fridgeId: 'f', value: 40, at: past(0.4) } }), op('temps', 'w1', 'del')), ['ok', 'ok']); assert.equal((await doc('temps', 'w1')).deleted, true);
  const day = past(1).slice(0, 10), id = `${day}_y3`;
  assert.deepEqual(await push(ann, op('checkLogs', id, 'new', { set: { period: day, checkId: 'y3', ok: true, note: '', at: past(1.1) } }), op('checkLogs', id, 'del')), ['ok', 'ok']); assert.equal((await doc('checkLogs', id)).deleted, true);
});
test('approving a swap is one thing: all of it or none', async () => {
  const a = { date: '2027-02-01', shiftId: 'm', empId: 'ann' };
  await push(boss, op('assign', 'g1', 'new', { set: a })); await push(ann, op('swaps', 'gs', 'new', { set: { assignId: 'g1', fromEmp: 'ann', status: 'open' } })); await push(ben, op('swaps', 'gs', 'set', { set: { status: 'taken', toEmp: 'ben' } }));
  const move = (who, iff) => { const grp = 'g' + ++n; return [op('swaps', 'gs', 'set', { grp, if: iff, set: { status: 'approved', toEmp: who } }), op('assign', 'g1', 'del', { grp }), op('assign', 'g1-' + who, 'new', { grp, set: { ...a, empId: who } })]; };
  assert.deepEqual(await push(boss, ...move('boss', { status: 'open' }), op('cart', 'after', 'new', { set: { name: 'x', qty: 1 } })), ['changed', 'linked', 'linked', 'ok']);
  assert.equal((await doc('assign', 'g1')).deleted, false); assert.equal(await doc('assign', 'g1-boss'), undefined); assert.equal((await doc('swaps', 'gs')).data.toEmp, 'ben');
  assert.deepEqual(await push(boss, ...move('ben', { status: 'taken', toEmp: 'ben' })), ['ok', 'ok', 'ok']); assert.equal((await doc('assign', 'g1')).deleted, true); assert.equal((await doc('swaps', 'gs')).data.status, 'approved');
  await push(boss, op('assign', 'g2', 'new', { set: a })); await push(ann, op('swaps', 'gt', 'new', { set: { assignId: 'g2', fromEmp: 'ann', status: 'open' } })); await push(boss, op('assign', 'g2', 'del'));
  assert.deepEqual(await push(boss, op('swaps', 'gt', 'set', { set: { status: 'approved', toEmp: 'ben' } })), ['gone']);
});
test('the same product in two units stays two lines', async () => {
  await push(ann, op('cart', 'fl', 'new', { set: { name: 'קמח', unit: 'שק', qty: 5, note: 'לבן', productId: 'fl' } }));
  const nw = op('cart', 'fl', 'new', { set: { name: 'קמח', unit: 'ק״ג', qty: 3, productId: 'fl' } });
  assert.deepEqual(await push(ben, nw, op('cart', 'fl', 'set', { after: nw.op, set: { qty: 4 } })), ['ok', 'ok']);
  const one = (await doc('cart', 'fl')).data, two = (await doc('cart', 'fl-ק״ג')).data; assert.deepEqual([one.qty, one.unit, one.note], [5, 'שק', 'לבן']); assert.deepEqual([two.qty, two.unit, two.productId], [4, 'ק״ג', null]);
  await push(ben, op('cart', 'fl', 'new', { set: { name: 'קמח', unit: '', qty: 7 } })); assert.deepEqual([(await doc('cart', 'fl')).data.qty, (await doc('cart', 'fl')).data.unit], [7, 'שק']);
});
test('attack: a colleague\'s words, a sent order, a phone number, broken lines', async () => {
  await push(ann, op('posts', 'mi', 'new', { set: { kind: 'missing', text: 'ביצים' } })); await push(ben, op('posts', 'mi', 'set', { set: { note: 'שניים' } })); assert.equal((await doc('posts', 'mi')).data.editedBy, 'Ben');
  const line = { name: 'קמח', qty: 2, unit: 'שק' }; await push(boss, op('orders', 'oz', 'new', { set: { supplierId: 'flour', lines: [line], status: 'sent', text: 'א' } }));
  assert.deepEqual(await push(ben, op('orders', 'oz', 'set', { set: { text: 'ב' } }), op('orders', 'oz', 'set', { set: { lines: [] } }), op('orders', 'oz', 'set', { set: { deliveryDate: 5 } }), op('orders', 'oz', 'set', { set: { status: 'received', lines: [{ name: {} }] } }), op('orders', 'oz', 'set', { set: { status: 'partial', lines: [{ ...line, recv: 'partial', recvQty: 1 }], issues: 'חסר', receivedAt: past(0) } }), op('orders', 'oz', 'set', { set: { missingAddedAt: past(0) } })), ['forbidden', 'forbidden', 'bad_value', 'bad_value', 'ok', 'ok']);
  const got = (await s.rpc('push', { p_ops: [op('employees', 'tm2', 'set', { set: {} })] }, ann)).rows[0]; assert.equal(got.i, 'tm2'); assert.equal(got.d.phone, undefined);
});
// ---- what a third review found: a phone goes on before it heard where its "new" landed
test('what follows a "new" goes where the "new" went, also on a second try and in the next batch', async () => {
  await push(ann, op('cart', 'sg', 'new', { set: { name: 'קמח', unit: 'שק', qty: 5, addedById: 'ann' } })); const nw = op('cart', 'sg', 'new', { set: { name: 'קמח', unit: 'ק״ג', qty: 3, addedById: 'ben' } });
  await push(ben, nw); assert.deepEqual(await push(ben, nw, op('cart', 'sg', 'set', { after: nw.op, set: { qty: 4 } })), ['ok', 'ok']);
  assert.equal((await doc('cart', 'sg')).data.qty, 5); assert.equal((await doc('cart', 'sg-ק״ג')).data.qty, 4);
  await push(boss, op('cart', 'sg', 'set', { after: nw.op, set: { qty: 6 } })); assert.equal((await doc('cart', 'sg')).data.qty, 6); // (someone else's op id leads nowhere)
  assert.deepEqual(await push(ben, op('cart', 'sg', 'del', { after: nw.op })), ['ok']); assert.equal((await doc('cart', 'sg')).deleted, false); assert.equal((await doc('cart', 'sg-ק״ג')).deleted, true);
  // same unit: it went into ann's line, so taking it back leaves hers alone
  const two = op('cart', 'sg', 'new', { set: { name: 'קמח', unit: 'שק', qty: 2, addedById: 'ben' } }); await push(ben, two); await push(ben, op('cart', 'sg', 'set', { after: two.op, set: { qty: 1 } }), op('cart', 'sg', 'del', { after: two.op }));
  assert.equal((await doc('cart', 'sg')).deleted, false); assert.equal((await doc('cart', 'sg')).data.qty, 6);
});
test('tapping OK and taking it back, or reporting and fixing, without knowing of a colleague\'s report: the report stays', async () => {
  const id = `${today}_y7`, mk = (ok, note, rest = {}) => op('checkLogs', id, 'new', { ...rest, set: { period: today, checkId: 'y7', ok, note, at: past(0) } }), at = async () => (await doc('checkLogs', id)).data;
  await push(ben, mk(false, 'נזילה'));
  for (const who of [ann, boss]) { const nw = mk(true, ''); assert.deepEqual(await push(who, nw, op('checkLogs', id, 'del', { after: nw.op })), ['ok', 'ok']); assert.deepEqual(await push(who, nw), ['ok']); assert.deepEqual(await push(who, op('checkLogs', id, 'del', { after: nw.op })), ['ok']); const d = await at(); assert.equal(d.ok, false); assert.equal(d.note, 'נזילה'); }
  const mine = mk(false, 'מלוכלך'); await push(ann, mine, op('checkLogs', id, 'set', { after: mine.op, set: { ok: true, note: 'תוקן (היה: מלוכלך)' } })); let d = await at();
  assert.equal(d.ok, false); assert.equal(d.byId, 'ben'); assert.match(d.note, /^נזילה · .*מלוכלך/);
  // fixed by someone who knew, cancelled, and put back in one go
  const seen = d.at; assert.deepEqual(await push(ann, op('checkLogs', id, 'set', { set: { ok: true, note: 'תוקן', at: past(0) } }), op('checkLogs', id, 'del'), mk(true, 'תוקן', { seen })), ['ok', 'ok', 'ok']);
  d = await at(); assert.equal(d.ok, true); assert.equal(d.byId, 'ann'); assert.equal(d.prev.byId, 'ben');
  // a manager who cancels the fix gets the report back; the second time it is the report that goes
  await push(boss, op('checkLogs', id, 'del')); assert.equal((await at()).byId, 'ben'); assert.equal((await doc('checkLogs', id)).deleted, false); await push(boss, op('checkLogs', id, 'del')); assert.equal((await doc('checkLogs', id)).deleted, true);
});
test('a manager cancels a mark while its writer reports a problem on it: the report is kept', async () => {
  const id = `${today}_y8`; await push(ben, op('checkLogs', id, 'new', { set: { period: today, checkId: 'y8', ok: true, note: '', at: past(0.2) } })); await push(boss, op('checkLogs', id, 'del'));
  assert.deepEqual(await push(ben, op('checkLogs', id, 'set', { set: { ok: false, note: 'נזילה', at: past(0) } })), ['ok']); const d = await doc('checkLogs', id); assert.equal(d.deleted, false); assert.equal(d.data.ok, false); assert.equal(d.data.byId, 'ben'); assert.equal(d.data.note, 'נזילה');
  await push(boss, op('checkLogs', id, 'del')); assert.deepEqual(await push(ben, op('checkLogs', id, 'set', { set: { note: 'רק הערה' } })), ['gone']);
});
test('marking what arrived does not change what was ordered', async () => {
  const l = { name: 'קמח', qty: 5, unit: 'שק' }; await push(ann, op('orders', 'ox', 'new', { set: { supplierId: 'flour', lines: [l], status: 'sent', text: 'א' } }));
  assert.deepEqual(await push(ben, op('orders', 'ox', 'set', { set: { status: 'received', lines: [{ ...l, qty: 900 }] } }), op('orders', 'ox', 'set', { set: { status: 'received', lines: [] } }), op('orders', 'ox', 'set', { set: { status: 'partial', lines: [{ ...l, recv: 'partial', recvQty: 2 }] } })), ['forbidden', 'forbidden', 'ok']);
});
test('lists a manager sets up: days, needs, jobs', async () => {
  assert.deepEqual(await push(boss, op('shiftTypes', 'st', 'new', { set: { name: 'בוקר', need: [1, 1, 1, 1, 1, 1, 1], jobs: ['א'] } }), op('suppliers', 'sd', 'new', { set: { name: 'ירקות', days: [0, 2], phone: '' } }), op('suppliers', 'sd', 'set', { set: { days: [[1]] } })), ['ok', 'ok', 'bad_value']);
});
test('guessing codes: a whole IPv6 home counts as one', async () => {
  const guess = ip => s.asPhone({ 'cf-connecting-ip': ip }, tx => tx.query("select public.hagvul_login('AAAAABBBBB') v")).then(r => r.rows[0].v.error);
  for (let i = 0; i < 40; i++) assert.equal(await guess(`2a01:db8:1:2::${i}`), 'bad_code'); assert.equal(await guess('2a01:db8:1:2::ffff'), 'slow_down'); assert.equal(await guess('2a01:db8:1:3::1'), 'bad_code');
  assert.match(await s.code('ann'), /^[2-9A-HJKMNP-TV-Z]{10}$/);
});
test('the schema can be run again over live data', async () => { const n = (await s.sql('select count(*)::int n from public.hagvul_docs'))[0].n; await s.exec(s.schema); assert.equal((await s.sql('select count(*)::int n from public.hagvul_docs'))[0].n, n); });
