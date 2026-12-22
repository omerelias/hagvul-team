// The real sql/schema.sql running in an in-process Postgres, behind the few addresses the app calls.
// So the tests exercise the same sign-in, rules and history as the live server.
import { PGlite } from '@electric-sql/pglite';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const STORAGE = `
create role anon nologin; create role authenticated nologin;
create schema storage; grant usage on schema storage to anon; grant usage on schema public to anon;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text, body bytea, mime text, created_at timestamptz default now());
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to anon;`;

export async function startServer({ port = 0 } = {}) {
  const pg = new PGlite();
  const schema = readFileSync(new URL('../sql/schema.sql', import.meta.url), 'utf8');
  await pg.exec(STORAGE); await pg.exec(schema);
  let chain = Promise.resolve();
  const lock = fn => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };
  // like PostgREST: a transaction, the request's headers, the anon role
  const asPhone = (headers, fn) => lock(() => pg.transaction(async tx => {
    await tx.query("select set_config('request.headers', $1, true)", [JSON.stringify(headers)]);
    await tx.exec('set local role anon');
    return fn(tx);
  }));
  const net = { down: false, delay: 0, calls: [] }; // tests play with these
  const signed = new Map();

  const server = createServer(async (q, r) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, x-team-token, apikey, content-type, x-upsert, authorization', 'access-control-allow-methods': '*' };
    const send = (code, body, type = 'application/json') => { r.writeHead(code, { ...cors, 'content-type': type }); r.end(type === 'application/json' ? JSON.stringify(body) : body); };
    if (q.method === 'OPTIONS') return send(200, {});
    const chunks = []; for await (const c of q) chunks.push(c);
    const raw = Buffer.concat(chunks), url = new URL(q.url, 'http://x');
    if (net.delay) await new Promise(s => setTimeout(s, net.delay));
    if (net.down) { q.socket.destroy(); return; }
    try {
      let m = url.pathname.match(/^\/rest\/v1\/rpc\/(hagvul_\w+)$/);
      if (m) {
        const args = JSON.parse(raw.toString() || '{}'), keys = Object.keys(args);
        net.calls.push(m[1]);
        const out = await asPhone(q.headers, tx => tx.query(`select public.${m[1]}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as v`,
          keys.map(k => (args[k] !== null && k === 'p_ops' ? JSON.stringify(args[k]) : args[k]))));
        return send(200, out.rows[0].v);
      }
      m = url.pathname.match(/^\/storage\/v1\/object\/(sign\/|authenticated\/)?hagvul-files(?:\/(.+))?$/);
      if (m) {
        const name = m[2] ? decodeURIComponent(m[2]) : '';
        if (q.method === 'POST' && !m[1]) { await asPhone(q.headers, tx => tx.query("insert into storage.objects (bucket_id, name, body, mime) values ('hagvul-files', $1, $2, $3)", [name, raw, q.headers['content-type']])); return send(200, { Key: name }); }
        if (q.method === 'DELETE') { await asPhone(q.headers, tx => tx.query("delete from storage.objects where bucket_id = 'hagvul-files' and name = any($1)", [JSON.parse(raw).prefixes])); return send(200, []); }
        const row = (await asPhone(q.headers, tx => tx.query("select body, mime from storage.objects where bucket_id = 'hagvul-files' and name = $1", [name]))).rows[0];
        if (!row) return send(400, { message: 'Object not found' });
        if (m[1] === 'sign/') { const t = randomUUID(); signed.set(t, row); return send(200, { signedURL: `/object/signed/${t}?token=x` }); }
        return send(200, Buffer.from(row.body), row.mime);
      }
      m = url.pathname.match(/^\/storage\/v1\/object\/signed\/([\w-]+)$/);
      if (m && signed.has(m[1])) return send(200, Buffer.from(signed.get(m[1]).body), signed.get(m[1]).mime);
      send(404, { message: 'not found' });
    } catch (e) { send(/row-level security|permission denied/.test(e.message) ? 403 : 400, { message: e.message }); }
  });
  await new Promise(res => server.listen(port, res));
  const sql = (text, params) => lock(() => pg.query(text, params)).then(r => r.rows);
  return {
    url: `http://localhost:${server.address().port}`, net, sql, schema,
    asPhone, exec: t => lock(() => pg.exec(t)),
    rpc: async (fn, args = {}, token = '') => { const k = Object.keys(args); return (await asPhone(token ? { 'x-team-token': token } : {}, tx => tx.query(`select public.hagvul_${fn}(${k.map((x, i) => `${x} => $${i + 1}`).join(', ')}) as v`, k.map(x => (x === 'p_ops' ? JSON.stringify(args[x]) : args[x]))))).rows[0].v; },
    async seed(rows) { for (const r of rows) await sql('insert into public.hagvul_docs (col, id, data, updated_by) values ($1, $2, $3, $4) on conflict (col, id) do update set data = excluded.data', [r.col, r.id, JSON.stringify(r.data), 'seed']); },
    async code(emp) { return (await sql("select public.hagvul_issue_code($1, 'test') as c", [emp]))[0].c; },
    async signIn(emp) { return (await this.rpc('login', { p_code: await this.code(emp) })).token; },
    close: () => new Promise(res => { server.closeAllConnections(); server.close(res); }),
  };
}
