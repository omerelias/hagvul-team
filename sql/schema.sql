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
create index if not exists hagvul_attempts_at on public.hagvul_attempts (at);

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
create index if not exists hagvul_history_emp on public.hagvul_history (emp_id, at);
create index if not exists hagvul_history_doc on public.hagvul_history (col, id, seq);

-- Where a "new" landed when it didn't become a document of its own: on a line with another id, and/or inside
-- something a colleague had already written (theirs). What that phone did next, before it heard, is read by this.
create table if not exists public.hagvul_landed (
  op     text        primary key,
  emp_id text        not null,
  col    text        not null,
  id     text        not null,
  theirs boolean     not null,
  at     timestamptz not null default clock_timestamp()
);

create table if not exists public.hagvul_config (k text primary key, v text not null);
-- the realtime channel's name is a secret too, handed out only to signed-in phones
insert into public.hagvul_config (k, v) values ('topic', 'hg-' || replace(gen_random_uuid()::text, '-', '')) on conflict (k) do nothing;

do $$ declare t text; begin
  foreach t in array array['hagvul_docs','hagvul_sessions','hagvul_codes','hagvul_attempts','hagvul_history','hagvul_landed','hagvul_config'] loop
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
  select jsonb_build_object('sid', s.sid, 'id', d.id, 'name', coalesce(d.data ->> 'name', ''),
                            'role', case when d.data ->> 'role' = 'manager' then 'manager' else 'staff' end)
  from public.hagvul_sessions s
  join public.hagvul_docs d on d.col = 'employees' and d.id = s.emp_id
  where s.token_hash = sha256(convert_to(public.hagvul_header('x-team-token'), 'UTF8'))
    and not d.deleted and coalesce(d.data ->> 'active', 'true') <> 'false'
$$;

-- ---------------------------------------------------------------- signing in
-- 10 characters without look-alikes (no 0 O 1 I L U): 49 bits
create or replace function public.hagvul_issue_code(p_emp text, p_by text, p_days int default 14) returns text
language plpgsql security definer set search_path = '' as $$
declare abc constant text := '23456789ABCDEFGHJKMNPQRSTVWXYZ'; b bytea; c text := ''; i int;
begin
  while length(c) < 10 loop
    b := uuid_send(gen_random_uuid());
    foreach i in array array[0,1,2,3,4,5,9,10,11,12,13,14,15] loop -- (6-8 are not fully random)
      if get_byte(b, i) < 240 and length(c) < 10 then c := c || substr(abc, get_byte(b, i) % 30 + 1, 1); end if; -- 240 = 8 x 30: even odds
    end loop;
  end loop;
  insert into public.hagvul_codes (code_hash, emp_id, created_by, expires_at)
  values (sha256(convert_to(c, 'UTF8')), p_emp, p_by, now() + make_interval(days => p_days));
  return c;
end $$;

-- who is guessing: the address, and for IPv6 the whole /64 a home gets
create or replace function public.hagvul_caller() returns bytea
language plpgsql stable set search_path = '' as $$
declare a text := left(coalesce(public.hagvul_header('cf-connecting-ip'), public.hagvul_header('x-real-ip'), public.hagvul_header('x-forwarded-for'), '?'), 100);
begin
  begin
    if family(a::inet) = 6 then a := network(set_masklen(a::inet, 64))::text; end if;
  exception when others then null; end;
  return sha256(convert_to(a, 'UTF8'));
end $$;

create or replace function public.hagvul_login(p_code text, p_device text default '') returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare ip bytea; c text; emp record; tok text;
begin
  if p_code is null or length(p_code) > 40 then return jsonb_build_object('error', 'bad_code'); end if;
  ip := public.hagvul_caller();
  -- everyone in the bakery shares one address, so the limit leaves room for a clumsy morning
  if (select count(*) from public.hagvul_attempts a where a.who = ip and a.at > now() - interval '15 minutes') >= 40 then
    return jsonb_build_object('error', 'slow_down');
  end if;
  c := upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g'));
  select d.id, d.data into emp from public.hagvul_codes k
    join public.hagvul_docs d on d.col = 'employees' and d.id = k.emp_id
    where k.code_hash = sha256(convert_to(c, 'UTF8')) and k.expires_at > now()
      and not d.deleted and coalesce(d.data ->> 'active', 'true') <> 'false';
  if not found then
    insert into public.hagvul_attempts (who) values (ip);
    if random() < 0.02 then delete from public.hagvul_attempts where at < now() - interval '1 day'; end if;
    return jsonb_build_object('error', 'bad_code');
  end if;
  tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.hagvul_sessions (token_hash, emp_id, device)
  values (sha256(convert_to(tok, 'UTF8')), emp.id, left(coalesce(p_device, ''), 60));
  return jsonb_build_object('token', tok, 'me', jsonb_build_object('id', emp.id, 'name', emp.data ->> 'name',
    'role', case when emp.data ->> 'role' = 'manager' then 'manager' else 'staff' end));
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
-- p_staff: for someone who isn't a manager, without the phone number of whoever left the team
create or replace function public.hagvul_row(d public.hagvul_docs, p_staff boolean) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('c', d.col, 'i', d.id, 'd', case when p_staff and d.col = 'employees' and (d.deleted or d.data ->> 'active' = 'false') then d.data - 'phone' else d.data end, 'x', d.deleted, 'r', d.rev, 'a', d.updated_at, 'b', coalesce(d.updated_by, ''))
$$;

-- p_since: the highest rev this phone has. p_fresh: a phone starting from nothing skips what it doesn't
-- need (most deleted rows, logs older than 13 months). An answer stays under about 1MB, whatever is in it.
-- head: where the data ends right now. A phone that copies in several pages goes back to the head it saw at
-- the start, so it also hears about what was deleted while it was copying.
create or replace function public.hagvul_pull(p_since bigint default 0, p_fresh boolean default false, p_limit int default 1000) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me jsonb := public.hagvul_me(); lim int := least(greatest(coalesce(p_limit, 1000), 1), 2000); rs jsonb; n int; kept int; top bigint; head bigint; staff boolean;
begin
  if me is null then return jsonb_build_object('error', 'signed_out'); end if;
  staff := me ->> 'role' <> 'manager';
  update public.hagvul_sessions set last_seen = now() where sid = (me ->> 'sid')::uuid and last_seen < now() - interval '10 minutes';
  select coalesce(max(rev), 0) into head from public.hagvul_docs;
  select coalesce(jsonb_agg(public.hagvul_row(t.d, staff) order by (t.d).rev) filter (where t.before < 900000), '[]'::jsonb),
         count(*), count(*) filter (where t.before < 900000), max((t.d).rev) filter (where t.before < 900000)
  into rs, n, kept, top
  from (select d, coalesce(sum(octet_length((d).data::text) + 200) over (order by (d).rev rows between unbounded preceding and 1 preceding), 0) as before
        from (select x as d from public.hagvul_docs x
              where x.rev > coalesce(p_since, 0)
                and (not p_fresh or not x.deleted or x.col in ('checks','fridges','shiftTypes'))
                and (not p_fresh or x.col not in ('checkLogs','temps') or x.updated_at > now() - interval '400 days')
              order by x.rev limit lim) q) t;
  return jsonb_build_object('me', me - 'sid', 'rows', rs, 'rev', coalesce(top, p_since, 0), 'head', head, 'more', n = lim or kept < n,
                            'topic', (select v from public.hagvul_config where k = 'topic'));
end $$;

-- the change log. Food-safety entries are open to the whole team, the rest to managers.
-- p_fixes: only corrections - without first-time entries, unless they came after a deletion
create or replace function public.hagvul_changes(p_cols text[], p_from timestamptz default null, p_id text default null, p_limit int default 200, p_fixes boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me jsonb := public.hagvul_me();
begin
  if me is null then return jsonb_build_object('error', 'signed_out'); end if;
  if me ->> 'role' <> 'manager' and not coalesce(p_cols <@ array['checkLogs','temps','pest','actions','checks','fridges'], false) then
    return jsonb_build_object('error', 'forbidden');
  end if;
  return jsonb_build_object('changes', coalesce((select jsonb_agg(to_jsonb(h) order by h.seq desc) from (
    select c.seq, c.at, c.emp_id, c.emp_name, c.col, c.id, c.act, c.before, c.after from public.hagvul_history c
    where c.col = any (p_cols) and (p_from is null or c.at >= p_from) and (p_id is null or c.id = p_id)
      and (not p_fixes or c.act <> 'new' or exists (select 1 from public.hagvul_history e where e.col = c.col and e.id = c.id and e.seq < c.seq and e.act = 'del'))
    order by c.seq desc limit least(greatest(coalesce(p_limit, 200), 1), 2000)) h), '[]'::jsonb),
    'since', (select min(at) from public.hagvul_history)); -- the log exists from here on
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
  if t is null or not isfinite(t) or t > now() + interval '2 minutes' then t := now(); end if;
  return to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
exception when others then return to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
end $$;

-- Is it still fresh enough for whoever wrote it to take it back? Counted from when it reached the server, so
-- a mistake that was made and corrected without reception is corrected here too.
create or replace function public.hagvul_fresh(d jsonb, p_hours int) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(greatest((d ->> 'at')::timestamptz, (d ->> 'savedAt')::timestamptz) > now() - make_interval(hours => p_hours), false)
$$;
-- is it still time to mark this check for this period? ('2027-01-03' a day or a week that starts then, '2027-01' a month)
create or replace function public.hagvul_period_open(p_period text, p_check text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare d date; span int := 1;
begin
  if p_period ~ '^\d{4}-\d{2}$' then d := (p_period || '-01')::date; span := 31;
  elsif p_period ~ '^\d{4}-\d{2}-\d{2}$' then
    d := p_period::date;
    if exists (select 1 from public.hagvul_docs where col = 'checks' and id = p_check and data ->> 'freq' = 'weekly') then span := 7; end if;
  else return false; end if;
  return now()::date between d - 1 and d + span + 3;
exception when others then return false;
end $$;
-- `n` with these fields as they were in `o`: what a phone sends in fields that only the server fills is ignored
create or replace function public.hagvul_keep(o jsonb, n jsonb, f text[]) returns jsonb
language sql immutable set search_path = '' as $$
  select (n - f) || coalesce((select jsonb_object_agg(key, value) from jsonb_each(o) where key = any (f)), '{}')
$$;
-- one malformed document must not break a screen on every phone
-- (p_loose: a manager setting up shifts and the like may save lists we don't know by name)
create or replace function public.hagvul_types(n jsonb, ch text[], p_loose boolean) returns void
language plpgsql immutable set search_path = '' as $$
declare k text; v jsonb; t text; want text;
begin
  foreach k in array ch loop
    v := n -> k; t := jsonb_typeof(v);
    if v is null or t = 'null' then continue; end if;
    if k in ('acks','jobs','lines','pages','days','need') then
      want := case when k in ('acks','jobs') then 'string' when k in ('days','need') then null else 'object' end;
      if t <> 'array' or jsonb_array_length(v) > 300 or exists (select 1 from jsonb_array_elements(v) e where jsonb_typeof(e) in ('array','null') or jsonb_typeof(e) <> coalesce(want, jsonb_typeof(e))) then raise exception 'bad_value'; end if;
      if want is distinct from 'object' then continue; end if;
      if exists (select 1 from jsonb_array_elements(v) e, jsonb_each(e) f where jsonb_typeof(f.value) in ('object','array')
           or f.key in ('name','unit','note','path','productId','from') and jsonb_typeof(f.value) not in ('string','null')
           or f.key in ('qty','recvQty') and jsonb_typeof(f.value) not in ('number','null')) then raise exception 'bad_value'; end if;
    elsif k = 'marks' then if t <> 'object' then raise exception 'bad_value'; end if;
    elsif k in ('pinned','ok','handled','active','portal','published') then if t <> 'boolean' then raise exception 'bad_value'; end if;
    elsif k in ('qty','value','order','size') then if t <> 'number' then raise exception 'bad_value'; end if;
    elsif k in ('date','due','docDate','expires','nextDate','weekStart','doneAt','shiftDate','deliveryDate') then if t <> 'string' or v #>> '{}' !~ '^(\d{4}-\d{2}-\d{2}.*)?$' then raise exception 'bad_value'; end if;
    elsif k in ('name','text','title','note','phone','item','role','kind','status','unit','category','emoji','color','company','findings','action','issues','period','checkId','fridgeId','empId','shiftId',
                'assignId','fromEmp','toEmp','supplierId','productId','owner','ref','area','freq','thumb','replacedBy','address','licence')
      or k like '%By' or k like '%ById' or k in ('by','byId','at') or k like '%At' then if t <> 'string' then raise exception 'bad_value'; end if;
    elsif t in ('object','array') and not p_loose then raise exception 'bad_value';
    end if;
  end loop;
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
  x jsonb; k text; was text;
begin
  if not isdel and not undo then perform public.hagvul_types(n, ch, mgr); end if;
  if p_col in ('checks','fridges','shiftTypes','assign','weeks','settings') then
    if not mgr then raise exception 'forbidden'; end if;

  elsif p_col = 'employees' then
    if not mgr and (isnew or isdel or p_id <> uid or not ch <@ array['name','phone']) then raise exception 'forbidden'; end if;
    if not isdel and coalesce(btrim(n ->> 'name'), '') = '' then raise exception 'bad_name'; end if;
    if not isdel and coalesce(n ->> 'role', 'staff') not in ('manager','staff') then raise exception 'bad_value'; end if;
    -- the name is written on every record, so nobody may take a colleague's (spaces, case and invisible marks don't count)
    if not mgr and 'name' = any (ch) and exists (select 1 from public.hagvul_docs where col = 'employees' and id <> p_id
         and lower(regexp_replace(data ->> 'name', '[\s\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]', '', 'g')) = lower(regexp_replace(n ->> 'name', '[\s\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]', '', 'g'))) then
      raise exception 'name_taken';
    end if;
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
      n := public.hagvul_keep(null, n, array['receivedBy','receivedById']) || jsonb_build_object('sentBy', uname, 'sentById', uid, 'sentAt', public.hagvul_time(n ->> 'sentAt'));
    else
      n := public.hagvul_keep(o, n, array['receivedBy','receivedById']);
      if ch && array['sentBy','sentById','sentAt','supplierId'] then raise exception 'forbidden'; end if;
      -- an order someone else sent: only what happened when the goods arrived
      if not mgr and o ->> 'sentById' is distinct from uid and (not public.hagvul_changed(o, n) <@ array['status','lines','receivedAt','issues','missingAddedAt']
         or 'lines' = any (ch) and (coalesce(n ->> 'status', '') not in ('received','partial')
              or (select jsonb_agg(e - 'recv' - 'recvQty' order by p) from jsonb_array_elements(o -> 'lines') with ordinality l(e, p))
                 is distinct from (select jsonb_agg(e - 'recv' - 'recvQty' order by p) from jsonb_array_elements(n -> 'lines') with ordinality l(e, p)))) then raise exception 'forbidden'; end if;
      if n ->> 'status' in ('received','partial') and ch && array['status','lines','receivedAt'] then
        n := n || jsonb_build_object('receivedBy', uname, 'receivedById', uid, 'receivedAt', public.hagvul_time(n ->> 'receivedAt'));
      end if;
    end if;

  elsif p_col = 'posts' then
    if undo or isdel then
      if not mgr and cur ->> 'byId' is distinct from uid then raise exception 'forbidden'; end if;
    elsif isnew then
      if n ->> 'pinned' = 'true' and not mgr then raise exception 'forbidden'; end if;
      n := public.hagvul_keep(null, n, array['handledBy','handledById','handledAt','missingOrderedAt','missingOrderedBy','editedAt','editedBy','editedById'])
           || case when n ? 'handled' then '{"handled":false}'::jsonb else '{}' end
           || jsonb_build_object('by', uname, 'byId', uid, 'at', public.hagvul_time(n ->> 'at'), 'acks', '[]'::jsonb);
    else
      if ch && array['by','byId','at'] then raise exception 'forbidden'; end if;
      n := public.hagvul_keep(o, n, array['handledBy','handledById','missingOrderedBy','editedBy','editedById']);
      if 'acks' = any (ch) and exists ( -- only your own "ראיתי"
        select 1 from jsonb_array_elements_text(coalesce(o -> 'acks', '[]') || coalesce(n -> 'acks', '[]')) a(v)
        where v <> uid and (coalesce(o -> 'acks', '[]') ? v) <> (coalesce(n -> 'acks', '[]') ? v)) then raise exception 'forbidden'; end if;
      if 'pinned' = any (ch) and not mgr then raise exception 'forbidden'; end if;
      if not mgr and o ->> 'byId' is distinct from uid
         and not ch <@ (array['acks','handled','handledBy','handledById','handledAt','missingOrderedAt','missingOrderedBy','editedAt','editedBy','editedById']
                        || case when o ->> 'kind' = 'missing' then array['note','text'] else '{}'::text[] end) then raise exception 'forbidden'; end if;
      if 'handled' = any (ch) then
        n := n || case when n ->> 'handled' = 'true' then jsonb_build_object('handledBy', uname, 'handledById', uid, 'handledAt', public.hagvul_time(n ->> 'handledAt'))
                       else '{"handledBy":null,"handledById":null,"handledAt":null}' end;
      elsif 'handledAt' = any (ch) then n := public.hagvul_keep(o, n, array['handledAt']);
      end if;
      if 'missingOrderedAt' = any (ch) then
        n := n || case when n ->> 'missingOrderedAt' is null then '{"missingOrderedBy":null}' else jsonb_build_object('missingOrderedBy', uname, 'missingOrderedAt', public.hagvul_time(n ->> 'missingOrderedAt')) end;
      end if;
      n := public.hagvul_keep(o, n, array['editedAt']);
      if 'editedAt' = any (ch) or (ch && array['text','note'] and o ->> 'byId' is distinct from uid) then n := n || jsonb_build_object('editedBy', uname, 'editedById', uid, 'editedAt', ts); end if;
    end if;

  elsif p_col = 'checkLogs' then
    if undo or isdel then -- your own mark, the same day. Older ones only a manager, and it stays in the history
      if not mgr and (cur ->> 'byId' is distinct from uid or not public.hagvul_fresh(cur, 24)) then raise exception 'forbidden'; end if;
      if isdel and jsonb_typeof(o -> 'prev') = 'object' then return o -> 'prev'; end if; -- what a colleague had written before comes back
    else
      if p_id is distinct from (n ->> 'period') || '_' || (n ->> 'checkId') then raise exception 'bad_id'; end if;
      if n ->> 'period' !~ '^\d{4}-\d{2}(-\d{2})?$' then raise exception 'bad_value'; end if;
      n := public.hagvul_keep(o, n, array['savedAt','prev']);
      if not mgr and not public.hagvul_period_open(n ->> 'period', n ->> 'checkId') then raise exception 'too_late'; end if;
      if isnew or 'ok' = any (ch) then
        -- a mark, or a different answer on the same check (someone fixed it): whoever does it signs it, now
        if jsonb_typeof(n -> 'ok') is distinct from 'boolean' then raise exception 'bad_value'; end if;
        x := to_jsonb(case when isnew or 'at' = any (ch) then public.hagvul_time(n ->> 'at') else ts end);
        if (x #>> '{}')::timestamptz < greatest((case when length(n ->> 'period') = 7 then (n ->> 'period') || '-01' else n ->> 'period' end)::date - 1, (o ->> 'at')::timestamptz) then x := to_jsonb(ts); end if;
        n := n || jsonb_build_object('by', uname, 'byId', uid, 'at', x);
        if (n ->> 'at')::timestamptz < now() - interval '1 hour' then n := n || jsonb_build_object('savedAt', ts); else n := n - 'savedAt'; end if;
        if not isnew and o ->> 'byId' is distinct from uid then n := n || jsonb_build_object('prev', o - 'prev'); end if;
      else -- only words changed: the names and the time stay
        n := public.hagvul_keep(o, n, array['by','byId','at']);
        if not mgr and (o ->> 'byId' is distinct from uid or not public.hagvul_fresh(o, 24)) then -- someone else's words stay, mine come after them
          k := btrim(coalesce(n ->> 'note', '')); was := coalesce(o ->> 'note', '');
          if was <> '' and starts_with(k, was) then k := substr(k, length(was) + 1); end if;
          k := btrim(k, ' ·,');
          if k = '' or not public.hagvul_changed(o, n) <@ array['note'] then raise exception 'forbidden'; end if;
          n := n || jsonb_build_object('note', case when was = '' then '' else was || ' · ' end || uname || ': ' || k);
        end if;
      end if;
    end if;

  elsif p_col = 'temps' then
    if undo or isdel then
      if not mgr and (cur ->> 'byId' is distinct from uid or not public.hagvul_fresh(cur, 6)) then raise exception 'forbidden'; end if;
    elsif isnew then
      if jsonb_typeof(n -> 'value') is distinct from 'number' then raise exception 'bad_value'; end if;
      n := public.hagvul_keep(null, n, array['savedAt','actionBy','actionById','actionAt']) || jsonb_build_object('by', uname, 'byId', uid, 'at', public.hagvul_time(n ->> 'at'));
      -- a phone may have been offline for a day or two, but nobody writes last month's log today
      if not mgr and (n ->> 'at')::timestamptz < now() - interval '72 hours' then raise exception 'too_late'; end if;
      if (n ->> 'at')::timestamptz < now() - interval '1 hour' then n := n || jsonb_build_object('savedAt', ts); end if;
      if coalesce(n ->> 'action', '') <> '' then n := n || jsonb_build_object('actionBy', uname, 'actionById', uid, 'actionAt', ts); end if;
    else -- a reading never changes, only what was done about it
      n := public.hagvul_keep(o, n, array['savedAt','actionBy','actionById','actionAt','by','byId','at']);
      ch := public.hagvul_changed(o, n);
      if not ch <@ array['action'] then raise exception 'forbidden'; end if;
      if not mgr and coalesce(o ->> 'action', '') <> ''
         and (o ->> 'actionById' is distinct from uid or coalesce((o ->> 'actionAt')::timestamptz, '-infinity') < now() - interval '24 hours') then raise exception 'forbidden'; end if;
      n := n || jsonb_build_object('actionBy', uname, 'actionById', uid, 'actionAt', ts);
    end if;

  elsif p_col = 'pest' then
    if isdel or undo then if not mgr then raise exception 'forbidden'; end if;
    else
      -- the visit belongs to whoever wrote it; that the report went up to the portal, anyone may mark
      n := public.hagvul_keep(o, n, array['by','byId','portalBy','portalAt']);
      if isnew then n := n || jsonb_build_object('by', uname, 'byId', uid);
      elsif not mgr and o ->> 'byId' is distinct from uid and not public.hagvul_changed(o, n) <@ array['portal'] then raise exception 'forbidden'; end if;
      if 'portal' = any (ch) then
        n := n || case when n ->> 'portal' = 'true' then jsonb_build_object('portalBy', uname, 'portalAt', ts) else '{"portalBy":null,"portalAt":null}' end;
      end if;
    end if;

  elsif p_col = 'actions' then
    if isdel or undo then if not mgr then raise exception 'forbidden'; end if;
    else
      -- what has to be done and by when: whoever opened it, or a manager. Taking it on, closing, notes: anyone
      n := public.hagvul_keep(o, n, array['by','byId','doneBy','doneById']);
      if isnew then n := n || jsonb_build_object('by', uname, 'byId', uid);
      elsif not mgr and o ->> 'byId' is distinct from uid and not public.hagvul_changed(o, n) <@ array['status','doneAt','note','owner'] then raise exception 'forbidden'; end if;
      if 'status' = any (ch) then
        n := n || case when n ->> 'status' = 'done' then jsonb_build_object('doneBy', uname, 'doneById', uid) else '{"doneBy":null,"doneById":null,"doneAt":null}' end;
      end if;
    end if;

  elsif p_col = 'swaps' then
    if isdel and not mgr then raise exception 'forbidden'; end if;
    if not isdel and coalesce(n ->> 'status', '') not in ('open','taken','approved','cancelled') then raise exception 'bad_value'; end if;
    if isnew and not undo then -- the day and the shift are those of the assignment itself
      select data into x from public.hagvul_docs where col = 'assign' and id = n ->> 'assignId' and not deleted;
      if x is null then raise exception 'gone'; end if;
      n := n || jsonb_build_object('date', x -> 'date', 'shiftId', x -> 'shiftId', 'fromEmp', x -> 'empId');
    end if;
    -- first to take it gets it, managers included (a manager may still put back what was there before)
    if not isnew and not isdel and n ->> 'status' = 'taken' and ch && array['status','toEmp'] and
       (case when mgr then o ->> 'status' in ('taken','approved') and n ->> 'toEmp' is distinct from o ->> 'toEmp' else o ->> 'status' is distinct from 'open' end) then raise exception 'taken'; end if;
    -- approving moves a real shift
    if n ->> 'status' = 'approved' and o ->> 'status' in ('open','taken') and not exists (select 1 from public.hagvul_docs where col = 'assign' and id = o ->> 'assignId' and not deleted) then raise exception 'gone'; end if;
    if mgr then null;
    elsif isnew then
      if undo or n ->> 'fromEmp' is distinct from uid or n ->> 'status' <> 'open' or n ->> 'toEmp' is not null then raise exception 'forbidden'; end if;
    elsif not ch <@ array['status','toEmp','takenAt','note'] then raise exception 'forbidden';
    elsif n ->> 'status' = 'taken' then
      if n ->> 'toEmp' is distinct from uid or o ->> 'fromEmp' is not distinct from uid then raise exception 'forbidden'; end if;
    elsif n ->> 'status' = 'open' then
      if not (o ->> 'status' = 'open' or (o ->> 'status' = 'taken' and o ->> 'toEmp' = uid)) or n ->> 'toEmp' is not null then raise exception 'forbidden'; end if;
      if 'note' = any (ch) and o ->> 'fromEmp' <> uid then raise exception 'forbidden'; end if;
    elsif n ->> 'status' = 'cancelled' then
      if o ->> 'status' not in ('open','taken') then raise exception 'forbidden'; end if;
      if o ->> 'fromEmp' <> uid and exists (select 1 from public.hagvul_docs where col = 'assign' and id = o ->> 'assignId' and not deleted) then raise exception 'forbidden'; end if;
    else raise exception 'forbidden';
    end if;

  elsif p_col = 'avail' then
    if not mgr and (cur is not null and cur ->> 'empId' is distinct from uid or n is not null and n ->> 'empId' is distinct from uid) then raise exception 'forbidden'; end if;
    if not isdel then
      if p_id is distinct from (n ->> 'weekStart') || '_' || (n ->> 'empId') then raise exception 'bad_id'; end if;
      n := n || jsonb_build_object('submittedBy', uname);
    end if;

  elsif p_col = 'files' then
    if isdel or undo then if not mgr and cur ->> 'addedById' is distinct from uid then raise exception 'forbidden'; end if;
    elsif isnew then
      if not mgr and gone is not null and gone ->> 'addedById' is distinct from uid then raise exception 'forbidden'; end if; -- (its pages can still be brought back)
      n := n || jsonb_build_object('addedBy', uname, 'addedById', uid, 'addedAt', public.hagvul_time(n ->> 'addedAt'));
    elsif ch && array['addedBy','addedById','addedAt','pages','thumb'] then raise exception 'forbidden';
    elsif not mgr and o ->> 'addedById' is distinct from uid then
      -- someone else's document: only "there is a newer one", pointing at a real document of mine, or undoing that when the newer one is gone
      if not ch <@ array['replacedBy'] then raise exception 'forbidden'; end if;
      if exists (select 1 from public.hagvul_docs where col = 'files' and id = o ->> 'replacedBy' and not deleted) then raise exception 'forbidden'; end if;
      if coalesce(n ->> 'replacedBy', '') <> '' and not exists (select 1 from public.hagvul_docs where col = 'files' and id = n ->> 'replacedBy' and id <> p_id and not deleted and data ->> 'addedById' = uid) then raise exception 'forbidden'; end if;
    end if;

  else raise exception 'bad_col';
  end if;
  return n;
end $$;

-- ---------------------------------------------------------------- writing
-- p_ops: [{op, c, i, act:'new'|'set'|'del', set:{}, unset:[], add:{field:[..]}, rem:{field:[..]}, if:{field:value}, grp}]
--   new  creates the document. When someone else created it meanwhile it is merged into theirs: on the shared list
--        the larger amount stays (another unit = a line of its own); a check that was marked keeps the first
--        name, and an "OK" from a phone that didn't know of a reported problem doesn't make the problem go away
--   set  changes only the named fields; fails with 'gone' when the document was deleted
--   after  the 'new' of the same document that this phone made earlier and has no answer to yet. If that one landed
--        elsewhere, so does this; if it went into a colleague's, this can't delete, shrink or close what they wrote
--   seen (a new check mark) = the time of the reported problem this person knows about and is closing
--   if   only while these fields are still so; otherwise 'changed'
--   grp  changes that belong together (a shift that moves): when one is refused, the ones after it are too ('linked')
--   add/rem  put values into / take them out of a list field, so two people never overwrite each other
-- One refused change never holds up the others.
-- {error:'busy'} = nothing was done, try again soon. -> {results:[{op, ok}|{op, error}], rows:[...], me}
create or replace function public.hagvul_push(p_ops jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me jsonb := public.hagvul_me();
  x jsonb; r public.hagvul_docs; o jsonb; n jsonb; gone jsonb; k text; vals jsonb; ch text[];
  res jsonb := '[]'; touched jsonb := '{}'; oid text; c text; i text; act text; err text; m public.hagvul_landed; theirs boolean; broken text[] := '{}';
begin
  if me is null then return jsonb_build_object('error', 'signed_out'); end if;
  if jsonb_typeof(p_ops) is distinct from 'array' or octet_length(p_ops::text) > 1000000 or jsonb_array_length(p_ops) > 500 then return jsonb_build_object('error', 'bad_request'); end if;
  -- far more than a whole team does in a busy hour; keeps one phone gone wild from filling the disk
  if (select count(*) > 3000 or coalesce(sum(pg_column_size(h.after)), 0) > 20000000 from public.hagvul_history h where h.emp_id = me ->> 'id' and h.at > now() - interval '1 hour') then
    return jsonb_build_object('error', 'busy');
  end if;
  -- one push at a time: revs become visible in order, so a pull can never skip one
  begin
    perform set_config('lock_timeout', '1500', true);
    perform pg_advisory_xact_lock(726941);
  exception when lock_not_available then return jsonb_build_object('error', 'busy');
  end;
  me := public.hagvul_me(); -- may have changed while waiting
  if me is null then return jsonb_build_object('error', 'signed_out'); end if;

  for x in select value from jsonb_array_elements(p_ops) loop
    oid := x ->> 'op'; c := x ->> 'c'; i := x ->> 'i'; act := x ->> 'act';
    begin
      if oid is null or length(oid) not between 8 and 80 or c is null or i is null or length(i) not between 1 and 160 or act is null or act not in ('new','set','del') then raise exception 'bad_request'; end if;
      if jsonb_typeof(coalesce(x -> 'set', '{}')) <> 'object' or jsonb_typeof(coalesce(x -> 'unset', '[]')) <> 'array'
         or jsonb_typeof(coalesce(x -> 'add', '{}')) <> 'object' or jsonb_typeof(coalesce(x -> 'rem', '{}')) <> 'object' then raise exception 'bad_request'; end if;
      if exists (select 1 from public.hagvul_history h where h.op = oid) or exists (select 1 from public.hagvul_landed l where l.op = oid and l.theirs) then
        touched := touched || jsonb_build_object(c || '/' || i, jsonb_build_array(c, i));
        res := res || jsonb_build_object('op', oid, 'ok', true);
        continue;
      end if;
      theirs := false;
      if act <> 'new' and x ->> 'after' is not null then
        select * into m from public.hagvul_landed l where l.op = x ->> 'after' and l.emp_id = me ->> 'id' and l.col = c;
        if found then
          touched := touched || jsonb_build_object(c || '/' || i, jsonb_build_array(c, i));
          i := m.id; theirs := m.theirs;
        end if;
      end if;
      select * into r from public.hagvul_docs d where d.col = c and d.id = i;
      -- the same product in another unit: 5 sacks and 3 kilos can't be summed, so it gets a line of its own
      if c = 'cart' and act = 'new' and found and not r.deleted and jsonb_typeof(r.data -> 'qty') = 'number' and (r.data ->> 'qty')::numeric > 0
         and coalesce(r.data ->> 'unit', '') <> '' and coalesce(x #>> '{set,unit}', '') not in ('', r.data ->> 'unit') then
        touched := touched || jsonb_build_object(c || '/' || i, jsonb_build_array(c, i));
        i := left(i, 120) || '-' || left(x #>> '{set,unit}', 30);
        x := jsonb_set(x, '{set,productId}', 'null');
        insert into public.hagvul_landed (op, emp_id, col, id, theirs) values (oid, me ->> 'id', c, i, false);
        select * into r from public.hagvul_docs d where d.col = c and d.id = i;
      end if;
      o := null; gone := null;
      if found then if r.deleted then gone := r.data; else o := r.data; end if; end if;
      touched := touched || jsonb_build_object(c || '/' || i, jsonb_build_array(c, i));
      if x ->> 'grp' = any (broken) then raise exception 'linked'; end if;
      if jsonb_typeof(x -> 'if') = 'object' and exists (select 1 from jsonb_each(x -> 'if') e where coalesce(o -> e.key, 'null') is distinct from e.value) then raise exception 'changed'; end if;

      if act = 'del' then
        if o is null or theirs then res := res || jsonb_build_object('op', oid, 'ok', true); continue; end if;
        n := null;
      else
        if act = 'set' and o is null then
          -- an answer on a check whose mark was cancelled at the same moment is a new answer: a report is never lost
          if c = 'checkLogs' and gone is not null and x -> 'set' ? 'ok' then x := jsonb_set(x, '{set}', (gone - 'prev' - 'savedAt') || (x -> 'set'));
          else raise exception 'gone'; end if;
        end if;
        n := coalesce(o, '{}') || coalesce(x -> 'set', '{}');
        if act = 'new' and c in ('checkLogs','cart') and o ->> (case c when 'cart' then 'addedById' else 'byId' end) is distinct from me ->> 'id'
           and (c = 'cart' and (o ->> 'qty')::numeric > 0 or c = 'checkLogs' and (o -> 'ok' = n -> 'ok' or o -> 'ok' = 'false') and x ->> 'seen' is distinct from o ->> 'at') then
          theirs := true;
          insert into public.hagvul_landed as l (op, emp_id, col, id, theirs) values (oid, me ->> 'id', c, i, true) on conflict (op) do update set theirs = true;
        end if;
        if (act = 'new' or theirs) and o is not null then
          if c = 'checkLogs' and (o -> 'ok' = n -> 'ok' or o -> 'ok' = 'false') and (x ->> 'seen' is null or x ->> 'seen' is distinct from o ->> 'at') then
            k := btrim(coalesce(x #>> '{set,note}', ''));
            if k = '' or strpos(coalesce(o ->> 'note', ''), k) > 0 then res := res || jsonb_build_object('op', oid, 'ok', true); continue; end if;
            n := o || jsonb_build_object('note', concat_ws(' · ', nullif(o ->> 'note', ''), k));
          elsif c = 'cart' and jsonb_typeof(o -> 'qty') = 'number' and jsonb_typeof(x #> '{set,qty}') = 'number' and (coalesce(o ->> 'unit', '') = '' or coalesce(x #>> '{set,unit}', '') in ('', o ->> 'unit')) then
            if coalesce(x #>> '{set,unit}', '') = '' then n := n || jsonb_build_object('unit', coalesce(o -> 'unit', '""')); end if;
            n := n || jsonb_build_object('qty', greatest((o ->> 'qty')::numeric, (x #>> '{set,qty}')::numeric));
            if coalesce(x #>> '{set,note}', '') = '' and o ? 'note' then n := n || jsonb_build_object('note', o -> 'note'); end if;
            if (o ->> 'qty')::numeric > 0 then n := public.hagvul_keep(o, n, array['addedBy','addedById','addedAt']); end if;
          end if;
        end if;
        for k in select jsonb_array_elements_text(coalesce(x -> 'unset', '[]')) loop n := n - k; end loop;
        for k, vals in select * from jsonb_each(coalesce(x -> 'add', '{}') || coalesce(x -> 'rem', '{}')) loop
          if (c, k) not in (('posts','acks'), ('employees','jobs')) or jsonb_typeof(vals) <> 'array' or jsonb_array_length(vals) > 100
             or jsonb_typeof(n -> k) = 'array' and jsonb_array_length(n -> k) > 300 then raise exception 'bad_request'; end if;
        end loop;
        for k, vals in select * from jsonb_each(coalesce(x -> 'add', '{}')) loop
          n := jsonb_set(n, array[k], (select coalesce(jsonb_agg(v order by p), '[]') from (
            select v, min(p) p from jsonb_array_elements(case when jsonb_typeof(n -> k) = 'array' then n -> k else '[]' end || vals) with ordinality e(v, p) group by v) q));
        end loop;
        for k, vals in select * from jsonb_each(coalesce(x -> 'rem', '{}')) loop
          n := jsonb_set(n, array[k], (select coalesce(jsonb_agg(v order by p), '[]') from
            jsonb_array_elements(case when jsonb_typeof(n -> k) = 'array' then n -> k else '[]' end) with ordinality e(v, p) where not vals @> jsonb_build_array(v)));
        end loop;
        if octet_length(n::text) > 60000 then raise exception 'too_big'; end if;
        -- undoing the deletion of a post that got one more "ראיתי" at the last moment is still an undo
        if c = 'posts' and o is null and gone is not null and n - 'acks' = gone - 'acks' then n := gone; end if;
        if o is not null and n = o then res := res || jsonb_build_object('op', oid, 'ok', true); continue; end if;
      end if;

      n := public.hagvul_rule(me, c, i, o, n, gone);
      if n is null then
        update public.hagvul_docs set deleted = true, rev = nextval('public.hagvul_rev'), updated_by = me ->> 'name', updated_at = clock_timestamp() where col = c and id = i;
      else
        insert into public.hagvul_docs (col, id, data, deleted, rev, updated_by, updated_at)
        values (c, i, n, false, nextval('public.hagvul_rev'), me ->> 'name', clock_timestamp())
        on conflict (col, id) do update set data = excluded.data, deleted = false, rev = excluded.rev, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
      end if;
      ch := public.hagvul_changed(o, n);
      insert into public.hagvul_history (op, emp_id, emp_name, col, id, act, before, after)
      values (oid, me ->> 'id', coalesce(me ->> 'name', ''), c, i, case when n is null then 'del' when o is null then 'new' else 'set' end,
              (select jsonb_object_agg(key, value) from jsonb_each(o) where key = any (ch)),
              (select jsonb_object_agg(key, value) from jsonb_each(n) where key = any (ch)));
      -- someone who left: every phone of theirs is signed out at once
      if c = 'employees' and (n is null or n ->> 'active' = 'false') then
        delete from public.hagvul_sessions where emp_id = i;
        delete from public.hagvul_codes where emp_id = i;
        update public.hagvul_config set v = 'hg-' || replace(gen_random_uuid()::text, '-', '') where hagvul_config.k = 'topic'; -- and they stop hearing the live channel
      end if;
      res := res || jsonb_build_object('op', oid, 'ok', true);
    exception when others then
      get stacked diagnostics err = message_text;
      if x ->> 'grp' is not null then broken := broken || (x ->> 'grp'); end if;
      res := res || jsonb_build_object('op', oid, 'error', case when sqlstate = 'P0001' then err else 'bad_request' end);
    end;
  end loop;

  -- housekeeping, now and then
  if random() < 0.01 then
    delete from public.hagvul_history where at < now() - interval '180 days' and col in ('cart','posts','swaps','avail','assign','products');
    delete from public.hagvul_docs where deleted and updated_at < now() - interval '120 days' and col in ('cart','posts','swaps','assign','avail');
    delete from public.hagvul_landed where at < now() - interval '180 days';
    delete from public.hagvul_sessions where last_seen < now() - interval '180 days';
  end if;

  return jsonb_build_object('me', me - 'sid', 'results', res, 'rows', coalesce((
    select jsonb_agg(public.hagvul_row(d, me ->> 'role' <> 'manager')) from jsonb_each(touched) t
    join public.hagvul_docs d on d.col = t.value ->> 0 and d.id = t.value ->> 1), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- files (scanned documents)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hagvul-files', 'hagvul-files', false, 15728640, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do nothing;

create or replace function public.hagvul_signed_in() returns boolean
language sql stable security definer set search_path = '' as $$ select public.hagvul_me() is not null $$;
-- every page sits in a folder named after whoever uploaded it
create or replace function public.hagvul_may_add_file(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$ select coalesce(split_part(p_name, '/', 1) = public.hagvul_me() ->> 'id', false) $$;
-- and can be deleted by them or by a manager, as long as no document of someone else shows it
create or replace function public.hagvul_may_delete_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare me jsonb := public.hagvul_me();
begin
  if me is null then return false; end if;
  if me ->> 'role' = 'manager' then return true; end if;
  if split_part(p_name, '/', 1) is distinct from me ->> 'id' then return false; end if;
  return not exists (select 1 from public.hagvul_docs where col = 'files' and data ->> 'addedById' is distinct from me ->> 'id'
                     and (data ->> 'thumb' = p_name or data -> 'pages' @> jsonb_build_array(jsonb_build_object('path', p_name))));
end $$;

drop policy if exists hagvul_files_select on storage.objects;
drop policy if exists hagvul_files_insert on storage.objects;
drop policy if exists hagvul_files_update on storage.objects;
drop policy if exists hagvul_files_delete on storage.objects;
create policy hagvul_files_select on storage.objects for select to anon using (bucket_id = 'hagvul-files' and (select public.hagvul_signed_in()));
create policy hagvul_files_insert on storage.objects for insert to anon with check (bucket_id = 'hagvul-files' and public.hagvul_may_add_file(name));
create policy hagvul_files_delete on storage.objects for delete to anon using (bucket_id = 'hagvul-files' and public.hagvul_may_delete_file(name));

-- ---------------------------------------------------------------- who may call what
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname like 'hagvul\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
grant execute on function public.hagvul_login(text, text), public.hagvul_logout(), public.hagvul_invite(text), public.hagvul_devices(),
  public.hagvul_revoke(uuid, text), public.hagvul_pull(bigint, boolean, int), public.hagvul_changes(text[], timestamptz, text, int, boolean),
  public.hagvul_push(jsonb), public.hagvul_signed_in(), public.hagvul_may_add_file(text), public.hagvul_may_delete_file(text) to anon;
