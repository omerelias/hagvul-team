-- מאפיית הגבול · אפליקציית צוות · server side
--
-- Lives inside a shared Supabase project, so every object is prefixed hagvul_.
-- Phones never touch the tables. They call a few functions, and those functions know who is asking:
--   * every phone signs in once with a personal code and gets its own secret token (x-team-token header)
--   * hagvul_push applies small changes ("set qty on this line"), checks the person's role, stamps
--     who and when, and writes every change to an append-only history
--   * hagvul_pull returns what changed since the last time
-- Safe to run again: it only creates what is missing and replaces the functions.

-- ---------------------------------------------------------------- tables
create sequence if not exists public.hagvul_rev;
create table if not exists public.hagvul_docs (
  col        text        not null,
  id         text        not null,
  data       jsonb       not null default '{}'::jsonb,
  deleted    boolean     not null default false,
  updated_by text,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (col, id)
);
alter table public.hagvul_docs add column if not exists rev bigint not null default nextval('public.hagvul_rev');
create unique index if not exists hagvul_docs_rev on public.hagvul_docs (rev);

-- one row per phone that signed in; only a hash of its token is kept
create table if not exists public.hagvul_sessions (
  sid        uuid        primary key default gen_random_uuid(),
  token_hash bytea       not null unique,
  emp_id     text        not null,
  device     text        not null default '',
  created_at timestamptz not null default now(),
  last_seen  timestamptz not null default now()
);
create index if not exists hagvul_sessions_emp on public.hagvul_sessions (emp_id);

-- personal sign-in codes (hash only). Work on any phone until they expire or are cancelled.
create table if not exists public.hagvul_codes (
  code_hash  bytea       primary key,
  emp_id     text        not null,
  created_by text        not null default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create table if not exists public.hagvul_attempts (who bytea not null, at timestamptz not null default now());
create index if not exists hagvul_attempts_who on public.hagvul_attempts (who, at);

-- what was changed, by whom, from what to what. Only ever added to.
create table if not exists public.hagvul_history (
  seq      bigint generated always as identity primary key,
  op       text        not null unique,       -- the change's own id: a change sent twice is applied once
  at       timestamptz not null default clock_timestamp(),
  emp_id   text        not null,
  emp_name text        not null,
  col      text        not null,
  id       text        not null,
  act      text        not null,              -- new | set | del
  before   jsonb,
  after    jsonb
);
create index if not exists hagvul_history_col on public.hagvul_history (col, at desc);

create table if not exists public.hagvul_config (k text primary key, v text not null);
-- the realtime channel's name is a secret too, handed out only to signed-in phones
insert into public.hagvul_config (k, v) values ('topic', 'hg-' || replace(gen_random_uuid()::text, '-', '')) on conflict (k) do nothing;

do $$ declare t text; begin
  foreach t in array array['hagvul_docs','hagvul_sessions','hagvul_codes','hagvul_attempts','hagvul_history','hagvul_config'] loop
    execute format('alter table public.%I enable row level security', t);          -- and no policies: nobody gets in directly
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence public.hagvul_rev from public, anon, authenticated;

-- ---------------------------------------------------------------- who is asking
create or replace function public.hagvul_header(p text) returns text
language sql stable set search_path = '' as $$
  select nullif(nullif(current_setting('request.headers', true), '')::json ->> p, '')
$$;

-- -> {sid, id, name, role} or null
create or replace function public.hagvul_me() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('sid', s.sid, 'id', d.id, 'name', d.data ->> 'name',
                            'role', case when d.data ->> 'role' = 'manager' then 'manager' else 'staff' end)
  from public.hagvul_sessions s
  join public.hagvul_docs d on d.col = 'employees' and d.id = s.emp_id
  where s.token_hash = sha256(convert_to(public.hagvul_header('x-team-token'), 'UTF8'))
    and not d.deleted and coalesce(d.data ->> 'active', 'true') <> 'false'
$$;

-- ---------------------------------------------------------------- signing in
-- 8 characters without look-alikes (no 0 O 1 I L U ...)
create or replace function public.hagvul_issue_code(p_emp text, p_by text, p_days int default 14) returns text
language plpgsql security definer set search_path = '' as $$
declare abc constant text := '23456789ABCDEFGHJKMNPQRSTVWXYZ34'; b bytea; c text := ''; i int;
begin
  -- 32 letters, two of them doubled on purpose so every random byte maps evenly
  b := uuid_send(gen_random_uuid());
  foreach i in array array[0,1,2,3,4,5,10,11] loop c := c || substr(abc, get_byte(b, i) % 32 + 1, 1); end loop;
  insert into public.hagvul_codes (code_hash, emp_id, created_by, expires_at)
  values (sha256(convert_to(c, 'UTF8')), p_emp, p_by, now() + make_interval(days => p_days));
  return c;
end $$;

create or replace function public.hagvul_login(p_code text, p_device text default '') returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  ip bytea := sha256(convert_to(coalesce(public.hagvul_header('cf-connecting-ip'), public.hagvul_header('x-real-ip'), public.hagvul_header('x-forwarded-for'), '?'), 'UTF8'));
  c text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  emp record; tok text;
begin
  delete from public.hagvul_attempts where at < now() - interval '1 day';
  if (select count(*) from public.hagvul_attempts a where a.who = ip and a.at > now() - interval '15 minutes') >= 15 then
    return jsonb_build_object('error', 'slow_down');
  end if;
  select d.id, d.data into emp from public.hagvul_codes k
    join public.hagvul_docs d on d.col = 'employees' and d.id = k.emp_id
    where k.code_hash = sha256(convert_to(c, 'UTF8')) and k.expires_at > now()
      and not d.deleted and coalesce(d.data ->> 'active', 'true') <> 'false';
  if not found then
    insert into public.hagvul_attempts (who) values (ip);
    return jsonb_build_object('error', 'bad_code');
  end if;
  tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.hagvul_sessions (token_hash, emp_id, device)
  values (sha256(convert_to(tok, 'UTF8')), emp.id, left(coalesce(p_device, ''), 60));
  return jsonb_build_object('token', tok, 'me', jsonb_build_object('id', emp.id, 'name', emp.data ->> 'name', 'role', emp.data ->> 'role'));
end $$;

create or replace function public.hagvul_logout() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  delete from public.hagvul_sessions where token_hash = sha256(convert_to(public.hagvul_header('x-team-token'), 'UTF8'));
  return jsonb_build_object('ok', true);
end $$;

-- a new personal code: a manager for anyone, everyone for themselves (a second phone, the home-screen app)
create or replace function public.hagvul_invite(p_emp text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me jsonb := public.hagvul_me();
begin
  if me is null then return jsonb_build_object('error', 'signed_out'); end if;
  if me ->> 'role' <> 'manager' and p_emp is distinct from me ->> 'id' then return jsonb_build_object('error', 'forbidden'); end if;
  if not exists (select 1 from public.hagvul_docs where col = 'employees' and id = p_emp and not deleted and coalesce(data ->> 'active', 'true') <> 'false') then
    return jsonb_build_object('error', 'gone');
  end if;
  delete from public.hagvul_codes where expires_at < now();
  -- at most five live codes a person; the oldest make room
  delete from public.hagvul_codes where code_hash in (
    select code_hash from public.hagvul_codes where emp_id = p_emp order by created_at desc offset 4);
  return jsonb_build_object('code', public.hagvul_issue_code(p_emp, me ->> 'id'), 'days', 14);
end $$;

create or replace function public.hagvul_devices() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me jsonb := public.hagvul_me();
begin
  if me is null then return jsonb_build_object('error', 'signed_out'); end if;
  return jsonb_build_object('devices', coalesce((
    select jsonb_agg(jsonb_build_object('sid', s.sid, 'emp', s.emp_id, 'device', s.device, 'since', s.created_at, 'seen', s.last_seen,
                                        'current', s.sid::text = me ->> 'sid') order by s.last_seen desc)
    from public.hagvul_sessions s where me ->> 'role' = 'manager' or s.emp_id = me ->> 'id'), '[]'::jsonb));
end $$;

-- sign out one phone (p_sid), or everything a person has: phones and unused codes (p_emp)
create or replace function public.hagvul_revoke(p_sid uuid default null, p_emp text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me jsonb := public.hagvul_me(); mgr boolean; n int := 0;
begin
  if me is null then return jsonb_build_object('error', 'signed_out'); end if;
  mgr := me ->> 'role' = 'manager';
  if p_sid is not null then
    delete from public.hagvul_sessions where sid = p_sid and (mgr or emp_id = me ->> 'id');
    get diagnostics n = row_count;
  elsif p_emp is not null then
    if not mgr and p_emp <> me ->> 'id' then return jsonb_build_object('error', 'forbidden'); end if;
    delete from public.hagvul_codes where emp_id = p_emp;
    delete from public.hagvul_sessions where emp_id = p_emp and sid::text <> me ->> 'sid'; -- never the phone in hand
    get diagnostics n = row_count;
  end if;
  return jsonb_build_object('ok', true, 'n', n);
end $$;

-- ---------------------------------------------------------------- reading
create or replace function public.hagvul_row(d public.hagvul_docs) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('c', d.col, 'i', d.id, 'd', d.data, 'x', d.deleted, 'r', d.rev, 'a', d.updated_at, 'b', coalesce(d.updated_by, ''))
$$;

-- p_since: the highest rev this phone has. p_fresh: a phone starting from nothing skips what it doesn't
-- need (most deleted rows, logs older than 13 months).
create or replace function public.hagvul_pull(p_since bigint default 0, p_fresh boolean default false, p_limit int default 1000) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me jsonb := public.hagvul_me(); lim int := least(greatest(p_limit, 1), 2000); rs jsonb; n int; top bigint;
begin
  if me is null then return jsonb_build_object('error', 'signed_out'); end if;
  update public.hagvul_sessions set last_seen = now() where sid = (me ->> 'sid')::uuid and last_seen < now() - interval '10 minutes';
  select coalesce(jsonb_agg(public.hagvul_row(t.d) order by (t.d).rev), '[]'::jsonb), count(*), max((t.d).rev) into rs, n, top
  from (select d from public.hagvul_docs d
        where d.rev > p_since
          and (not p_fresh or not d.deleted or d.col in ('checks','fridges','shiftTypes'))
          and (not p_fresh or d.col not in ('checkLogs','temps') or d.updated_at > now() - interval '400 days')
        order by d.rev limit lim) t;
  return jsonb_build_object('me', me - 'sid', 'rows', rs, 'rev', coalesce(top, p_since), 'more', n = lim,
                            'topic', (select v from public.hagvul_config where k = 'topic'));
end $$;

-- the change log. Food-safety entries are open to the whole team, the rest to managers.
create or replace function public.hagvul_changes(p_cols text[], p_from timestamptz default null, p_id text default null, p_limit int default 200) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me jsonb := public.hagvul_me();
begin
  if me is null then return jsonb_build_object('error', 'signed_out'); end if;
  if me ->> 'role' <> 'manager' and not p_cols <@ array['checkLogs','temps','pest','actions','checks','fridges'] then
    return jsonb_build_object('error', 'forbidden');
  end if;
  return jsonb_build_object('changes', coalesce((select jsonb_agg(to_jsonb(h) order by h.seq desc) from (
    select seq, at, emp_id, emp_name, col, id, act, before, after from public.hagvul_history
    where col = any (p_cols) and (p_from is null or at >= p_from) and (p_id is null or id = p_id)
    order by seq desc limit least(greatest(p_limit, 1), 2000)) h), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- the rules
create or replace function public.hagvul_changed(a jsonb, b jsonb) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(k), '{}') from (
    select jsonb_object_keys(coalesce(a, '{}') || coalesce(b, '{}')) k) x
  where coalesce(a, '{}') -> k is distinct from coalesce(b, '{}') -> k
$$;

-- a phone's clock can be wrong: never later than now
create or replace function public.hagvul_time(v text) returns text
language plpgsql stable set search_path = '' as $$
declare t timestamptz;
begin
  t := v::timestamptz;
  if t is null or t > now() + interval '2 minutes' then t := now(); end if;
  return to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
exception when others then return to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
end $$;

-- May this person turn `o` (null = doesn't exist) into `n` (null = delete)? Raises 'forbidden' or a more
-- specific word; otherwise returns the document to store, with who/when filled in by the server.
-- `gone` = the deleted version, when there is one: putting back exactly what was deleted ("undo") needs the
-- same right as deleting it, and keeps the original names on it.
create or replace function public.hagvul_rule(me jsonb, p_col text, p_id text, o jsonb, n jsonb, gone jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  mgr boolean := me ->> 'role' = 'manager';
  uid text := me ->> 'id';
  uname text := me ->> 'name';
  ch text[] := public.hagvul_changed(o, n);
  isnew boolean := o is null;
  isdel boolean := n is null;
  undo boolean := o is null and gone is not null and n = gone;
  cur jsonb := coalesce(o, gone);          -- the version ownership is judged by (delete, undo)
  ts text := public.hagvul_time(null);
begin
  if p_col in ('checks','fridges','shiftTypes','assign','weeks','settings') then
    if not mgr then raise exception 'forbidden'; end if;

  elsif p_col = 'employees' then
    if not mgr and (isnew or isdel or p_id <> uid or not ch <@ array['name','phone']) then raise exception 'forbidden'; end if;
    if not isdel and coalesce(btrim(n ->> 'name'), '') = '' then raise exception 'bad_name'; end if;
    -- the bakery always keeps at least one manager
    if not isnew and o ->> 'role' = 'manager' and (isdel or n ->> 'role' <> 'manager' or n ->> 'active' = 'false')
       and not exists (select 1 from public.hagvul_docs where col = 'employees' and id <> p_id and not deleted
                       and data ->> 'role' = 'manager' and coalesce(data ->> 'active', 'true') <> 'false') then
      raise exception 'last_manager';
    end if;

  elsif p_col = 'suppliers' then
    -- anyone about to send an order may fill in a phone number that is missing
    if not mgr and (isnew or isdel or ch <> array['phone'] or coalesce(o ->> 'phone', '') <> '') then raise exception 'forbidden'; end if;

  elsif p_col = 'products' then
    if not mgr and (isnew or isdel or ch <> array['supplierId'] or coalesce(o ->> 'supplierId', '') <> '') then raise exception 'forbidden'; end if;

  elsif p_col = 'cart' then
    null; -- the shared list: everyone adds, changes and removes

  elsif p_col = 'orders' then
    if undo or isdel then
      if not mgr and cur ->> 'sentById' is distinct from uid then raise exception 'forbidden'; end if;
    elsif isnew then
      n := n || jsonb_build_object('sentBy', uname, 'sentById', uid, 'sentAt', public.hagvul_time(n ->> 'sentAt'));
    else
      if ch && array['sentBy','sentById','sentAt','supplierId'] then raise exception 'forbidden'; end if;
      if 'status' = any (ch) and n ->> 'status' in ('received','partial') then n := n || jsonb_build_object('receivedBy', uname); end if;
    end if;

  elsif p_col = 'posts' then
    if undo or isdel then
      if not mgr and cur ->> 'byId' is distinct from uid then raise exception 'forbidden'; end if;
    elsif isnew then
      if n ->> 'pinned' = 'true' and not mgr then raise exception 'forbidden'; end if;
      n := n || jsonb_build_object('by', uname, 'byId', uid, 'at', public.hagvul_time(n ->> 'at'), 'acks', '[]'::jsonb);
    else
      if ch && array['by','byId','at'] then raise exception 'forbidden'; end if;
      if 'acks' = any (ch) and exists ( -- only your own "ראיתי"
        select 1 from jsonb_array_elements_text(coalesce(o -> 'acks', '[]') || coalesce(n -> 'acks', '[]')) a(v)
        where v <> uid and (coalesce(o -> 'acks', '[]') ? v) <> (coalesce(n -> 'acks', '[]') ? v)) then raise exception 'forbidden'; end if;
      if 'pinned' = any (ch) and not mgr then raise exception 'forbidden'; end if;
      if not mgr and o ->> 'byId' is distinct from uid
         and not ch <@ (array['acks','handled','handledBy','handledById','handledAt','missingOrderedAt','missingOrderedBy']
                        || case when o ->> 'kind' = 'missing' then array['note','text'] else '{}'::text[] end) then raise exception 'forbidden'; end if;
      if 'handled' = any (ch) and n ->> 'handled' = 'true' then n := n || jsonb_build_object('handledBy', uname, 'handledById', uid); end if;
    end if;

  elsif p_col = 'checkLogs' then
    if undo or isdel then -- your own mark, the same day. Older ones only a manager, and it stays in the history
      if not mgr and (cur ->> 'byId' is distinct from uid or (cur ->> 'at')::timestamptz < now() - interval '24 hours') then raise exception 'forbidden'; end if;
    else
      if p_id <> (n ->> 'period') || '_' || (n ->> 'checkId') then raise exception 'bad_id'; end if;
      if isnew or ch && array['ok','by','byId','at'] then
        n := n || jsonb_build_object('by', uname, 'byId', uid, 'at', public.hagvul_time(n ->> 'at'));
      elsif not mgr and o ->> 'byId' is distinct from uid then raise exception 'forbidden';
      end if;
    end if;

  elsif p_col = 'temps' then
    if undo or isdel then
      if not mgr and (cur ->> 'byId' is distinct from uid or (cur ->> 'at')::timestamptz < now() - interval '6 hours') then raise exception 'forbidden'; end if;
    elsif isnew then
      if jsonb_typeof(n -> 'value') is distinct from 'number' then raise exception 'bad_value'; end if;
      n := n || jsonb_build_object('by', uname, 'byId', uid, 'at', public.hagvul_time(n ->> 'at'));
    elsif not ch <@ array['action'] then raise exception 'forbidden'; -- a reading never changes, only what was done about it
    end if;

  elsif p_col = 'pest' then
    if isdel or undo then if not mgr then raise exception 'forbidden'; end if;
    elsif isnew then n := n || jsonb_build_object('by', uname, 'byId', uid);
    elsif ch && array['by','byId'] then raise exception 'forbidden';
    elsif 'portal' = any (ch) and n ->> 'portal' = 'true' then n := n || jsonb_build_object('portalBy', uname, 'portalAt', ts);
    end if;

  elsif p_col = 'actions' then
    if isdel or undo then if not mgr then raise exception 'forbidden'; end if;
    elsif 'status' = any (ch) and n ->> 'status' = 'done' then n := n || jsonb_build_object('doneBy', uname, 'doneById', uid);
    end if;

  elsif p_col = 'swaps' then
    if mgr then null;
    elsif isdel then raise exception 'forbidden';
    elsif isnew then
      if n ->> 'fromEmp' is distinct from uid or n ->> 'status' <> 'open' or n ->> 'toEmp' is not null
         or not exists (select 1 from public.hagvul_docs where col = 'assign' and id = n ->> 'assignId' and not deleted and data ->> 'empId' = uid) then raise exception 'forbidden'; end if;
    elsif not ch <@ array['status','toEmp','takenAt','note'] then raise exception 'forbidden';
    elsif n ->> 'status' = 'taken' then
      if o ->> 'status' <> 'open' then raise exception 'taken'; end if;
      if n ->> 'toEmp' is distinct from uid or o ->> 'fromEmp' = uid then raise exception 'forbidden'; end if;
    elsif n ->> 'status' = 'open' then
      if not (o ->> 'status' = 'open' or (o ->> 'status' = 'taken' and o ->> 'toEmp' = uid)) or n ->> 'toEmp' is not null then raise exception 'forbidden'; end if;
      if 'note' = any (ch) and o ->> 'fromEmp' <> uid then raise exception 'forbidden'; end if;
    elsif n ->> 'status' = 'cancelled' then
      if o ->> 'status' not in ('open','taken') then raise exception 'forbidden'; end if;
      if o ->> 'fromEmp' <> uid and exists (select 1 from public.hagvul_docs where col = 'assign' and id = o ->> 'assignId' and not deleted) then raise exception 'forbidden'; end if;
    else raise exception 'forbidden';
    end if;

  elsif p_col = 'avail' then
    if not mgr and coalesce(n, cur) ->> 'empId' is distinct from uid then raise exception 'forbidden'; end if;
    if not isdel then
      if p_id <> (n ->> 'weekStart') || '_' || (n ->> 'empId') then raise exception 'bad_id'; end if;
      n := n || jsonb_build_object('submittedBy', uname);
    end if;

  elsif p_col = 'files' then
    if isdel or undo then if not mgr and cur ->> 'addedById' is distinct from uid then raise exception 'forbidden'; end if;
    elsif isnew then n := n || jsonb_build_object('addedBy', uname, 'addedById', uid);
    elsif ch && array['addedBy','addedById','addedAt','pages'] then raise exception 'forbidden';
    elsif not mgr and o ->> 'addedById' is distinct from uid and not ch <@ array['replacedBy'] then raise exception 'forbidden';
    end if;

  else raise exception 'bad_col';
  end if;
  return n;
end $$;

-- ---------------------------------------------------------------- writing
-- p_ops: [{op, c, i, act:'new'|'set'|'del', set:{}, unset:[], add:{field:[..]}, rem:{field:[..]}}]
--   new  creates the document (or merges into it when someone else created it meanwhile)
--   set  changes only the named fields; fails with 'gone' when the document was deleted
--   add/rem  put values into / take them out of a list field, so two people never overwrite each other
-- One refused change never holds up the others. -> {results:[{op, ok}|{op, error}], rows:[...], me}
create or replace function public.hagvul_push(p_ops jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me jsonb := public.hagvul_me();
  x jsonb; r public.hagvul_docs; o jsonb; n jsonb; gone jsonb; k text; vals jsonb; ch text[];
  res jsonb := '[]'; touched jsonb := '{}'; oid text; c text; i text; act text; err text;
begin
  if me is null then return jsonb_build_object('error', 'signed_out'); end if;
  if jsonb_typeof(p_ops) is distinct from 'array' or jsonb_array_length(p_ops) > 500 then return jsonb_build_object('error', 'bad_request'); end if;
  -- one push at a time: revs become visible in order, so a pull can never skip one
  perform pg_advisory_xact_lock(726941);
  me := public.hagvul_me(); -- may have changed while waiting
  if me is null then return jsonb_build_object('error', 'signed_out'); end if;

  for x in select value from jsonb_array_elements(p_ops) loop
    oid := x ->> 'op'; c := x ->> 'c'; i := x ->> 'i'; act := x ->> 'act';
    begin
      if oid is null or length(oid) not between 8 and 80 or c is null or i is null or length(i) not between 1 and 160 or act not in ('new','set','del') then raise exception 'bad_request'; end if;
      if exists (select 1 from public.hagvul_history h where h.op = oid) then
        touched := touched || jsonb_build_object(c || '/' || i, jsonb_build_array(c, i));
        res := res || jsonb_build_object('op', oid, 'ok', true);
        continue;
      end if;
      select * into r from public.hagvul_docs d where d.col = c and d.id = i;
      o := null; gone := null;
      if found then if r.deleted then gone := r.data; else o := r.data; end if; end if;
      touched := touched || jsonb_build_object(c || '/' || i, jsonb_build_array(c, i));

      if act = 'del' then
        if o is null then res := res || jsonb_build_object('op', oid, 'ok', true); continue; end if;
        n := null;
      else
        if act = 'set' and o is null then raise exception 'gone'; end if;
        n := coalesce(o, '{}') || coalesce(x -> 'set', '{}');
        for k in select jsonb_array_elements_text(coalesce(x -> 'unset', '[]')) loop n := n - k; end loop;
        for k, vals in select * from jsonb_each(coalesce(x -> 'add', '{}')) loop
          n := jsonb_set(n, array[k], (select coalesce(jsonb_agg(v order by p), '[]') from (
            select v, min(p) p from jsonb_array_elements(case when jsonb_typeof(n -> k) = 'array' then n -> k else '[]' end || vals) with ordinality e(v, p) group by v) q));
        end loop;
        for k, vals in select * from jsonb_each(coalesce(x -> 'rem', '{}')) loop
          n := jsonb_set(n, array[k], (select coalesce(jsonb_agg(v order by p), '[]') from
            jsonb_array_elements(case when jsonb_typeof(n -> k) = 'array' then n -> k else '[]' end) with ordinality e(v, p) where not vals @> jsonb_build_array(v)));
        end loop;
        if length(n::text) > 100000 then raise exception 'too_big'; end if;
        if o is not null and n = o then res := res || jsonb_build_object('op', oid, 'ok', true); continue; end if;
      end if;

      n := public.hagvul_rule(me, c, i, o, n, gone);
      if act = 'del' then
        update public.hagvul_docs set deleted = true, rev = nextval('public.hagvul_rev'), updated_by = me ->> 'name', updated_at = clock_timestamp() where col = c and id = i;
      else
        insert into public.hagvul_docs (col, id, data, deleted, rev, updated_by, updated_at)
        values (c, i, n, false, nextval('public.hagvul_rev'), me ->> 'name', clock_timestamp())
        on conflict (col, id) do update set data = excluded.data, deleted = false, rev = excluded.rev, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
      end if;
      ch := public.hagvul_changed(o, n);
      insert into public.hagvul_history (op, emp_id, emp_name, col, id, act, before, after)
      values (oid, me ->> 'id', coalesce(me ->> 'name', ''), c, i, case when act = 'del' then 'del' when o is null then 'new' else 'set' end,
              (select jsonb_object_agg(key, value) from jsonb_each(o) where key = any (ch)),
              (select jsonb_object_agg(key, value) from jsonb_each(n) where key = any (ch)));
      -- someone who left: every phone of theirs is signed out at once
      if c = 'employees' and (n is null or n ->> 'active' = 'false') then
        delete from public.hagvul_sessions where emp_id = i;
        delete from public.hagvul_codes where emp_id = i;
      end if;
      res := res || jsonb_build_object('op', oid, 'ok', true);
    exception when others then
      get stacked diagnostics err = message_text;
      res := res || jsonb_build_object('op', oid, 'error', case when sqlstate = 'P0001' then err else 'bad_request' end);
    end;
  end loop;

  -- housekeeping, now and then
  if random() < 0.01 then
    delete from public.hagvul_history where at < now() - interval '180 days' and col in ('cart','posts','swaps','avail','assign','products');
    delete from public.hagvul_docs where deleted and updated_at < now() - interval '120 days' and col in ('cart','posts','swaps','assign','avail');
    delete from public.hagvul_sessions where last_seen < now() - interval '180 days';
  end if;

  return jsonb_build_object('me', me - 'sid', 'results', res, 'rows', coalesce((
    select jsonb_agg(public.hagvul_row(d)) from jsonb_each(touched) t
    join public.hagvul_docs d on d.col = t.value ->> 0 and d.id = t.value ->> 1), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- files (scanned documents)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hagvul-files', 'hagvul-files', false, 15728640, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do nothing;

create or replace function public.hagvul_signed_in() returns boolean
language sql stable security definer set search_path = '' as $$ select public.hagvul_me() is not null $$;
-- a page of a saved document can be deleted by a manager or by whoever added that document
create or replace function public.hagvul_may_delete_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare me jsonb := public.hagvul_me();
begin
  if me is null then return false; end if;
  if me ->> 'role' = 'manager' then return true; end if;
  return not exists (select 1 from public.hagvul_docs where col = 'files' and data ->> 'addedById' is distinct from me ->> 'id'
                     and (data ->> 'thumb' = p_name or data -> 'pages' @> jsonb_build_array(jsonb_build_object('path', p_name))));
end $$;

drop policy if exists hagvul_files_select on storage.objects;
drop policy if exists hagvul_files_insert on storage.objects;
drop policy if exists hagvul_files_update on storage.objects;
drop policy if exists hagvul_files_delete on storage.objects;
create policy hagvul_files_select on storage.objects for select to anon using (bucket_id = 'hagvul-files' and (select public.hagvul_signed_in()));
create policy hagvul_files_insert on storage.objects for insert to anon with check (bucket_id = 'hagvul-files' and (select public.hagvul_signed_in()));
create policy hagvul_files_delete on storage.objects for delete to anon using (bucket_id = 'hagvul-files' and public.hagvul_may_delete_file(name));

-- ---------------------------------------------------------------- who may call what
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname like 'hagvul\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
grant execute on function public.hagvul_login(text, text), public.hagvul_logout(), public.hagvul_invite(text), public.hagvul_devices(),
  public.hagvul_revoke(uuid, text), public.hagvul_pull(bigint, boolean, int), public.hagvul_changes(text[], timestamptz, text, int),
  public.hagvul_push(jsonb), public.hagvul_signed_in(), public.hagvul_may_delete_file(text) to anon;
