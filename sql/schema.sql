-- מאפיית הגבול · אפליקציית צוות
-- Lives inside a shared Supabase project, so every object is prefixed hagvul_.
-- To remove it all: drop table hagvul_docs, hagvul_secret; drop the hagvul_* functions; delete bucket hagvul-files.
-- One table of JSON documents. Every phone keeps a copy and syncs the rows whose updated_at moved.
-- Access: the public anon key + a team code sent as the x-team-key header. Without the right
-- code, row-level security hides every row and refuses every write.

create table if not exists public.hagvul_docs (
  col        text        not null,
  id         text        not null,
  data       jsonb       not null default '{}'::jsonb,
  deleted    boolean     not null default false,
  updated_by text,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (col, id)
);
create index if not exists hagvul_docs_updated_at on public.hagvul_docs (updated_at);

-- the server's clock decides updated_at, so phones with a wrong clock still sync correctly
create or replace function public.hagvul_docs_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;
drop trigger if exists hagvul_docs_touch on public.hagvul_docs;
create trigger hagvul_docs_touch before insert or update on public.hagvul_docs for each row execute function public.hagvul_docs_touch();

-- the team code lives in a table nobody can read through the API
create table if not exists public.hagvul_secret (k text primary key, v text not null);
alter table public.hagvul_secret enable row level security;
revoke all on public.hagvul_secret from anon, authenticated;

create or replace function public.hagvul_team_key_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select v from public.hagvul_secret where k = 'team_key') =
    nullif(current_setting('request.headers', true)::json ->> 'x-team-key', ''),
    false)
$$;
-- lets the app tell "wrong code" from "offline"
create or replace function public.hagvul_team_ok() returns boolean
language sql stable security definer set search_path = public as $$ select public.hagvul_team_key_ok() $$;
grant execute on function public.hagvul_team_ok() to anon;

alter table public.hagvul_docs enable row level security;
drop policy if exists hagvul_docs_team_select on public.hagvul_docs;
drop policy if exists hagvul_docs_team_insert on public.hagvul_docs;
drop policy if exists hagvul_docs_team_update on public.hagvul_docs;
create policy hagvul_docs_team_select on public.hagvul_docs for select to anon using (public.hagvul_team_key_ok());
create policy hagvul_docs_team_insert on public.hagvul_docs for insert to anon with check (public.hagvul_team_key_ok());
create policy hagvul_docs_team_update on public.hagvul_docs for update to anon using (public.hagvul_team_key_ok()) with check (public.hagvul_team_key_ok());
-- no delete policy: deletes are soft (deleted = true) so every phone hears about them
grant select, insert, update on public.hagvul_docs to anon;

-- scanned documents (health dept. folder): private bucket, same team code
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hagvul-files', 'hagvul-files', false, 15728640, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do nothing;
drop policy if exists hagvul_files_select on storage.objects;
drop policy if exists hagvul_files_insert on storage.objects;
drop policy if exists hagvul_files_update on storage.objects;
drop policy if exists hagvul_files_delete on storage.objects;
create policy hagvul_files_select on storage.objects for select to anon using (bucket_id = 'hagvul-files' and public.hagvul_team_key_ok());
create policy hagvul_files_insert on storage.objects for insert to anon with check (bucket_id = 'hagvul-files' and public.hagvul_team_key_ok());
create policy hagvul_files_update on storage.objects for update to anon using (bucket_id = 'hagvul-files' and public.hagvul_team_key_ok());
create policy hagvul_files_delete on storage.objects for delete to anon using (bucket_id = 'hagvul-files' and public.hagvul_team_key_ok());
