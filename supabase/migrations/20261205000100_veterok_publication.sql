begin;

create table public.veterok_publication_versions (
  public_id uuid not null references public.veterok_games(public_id) on delete cascade,
  revision uuid not null default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  draft_version int not null,
  manifest jsonb not null,
  created_at timestamptz not null default now(),
  primary key(public_id, revision)
);

create table public.veterok_publication_current (
  public_id uuid primary key,
  revision uuid not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  foreign key(public_id, revision) references public.veterok_publication_versions on delete cascade
);

create table public.veterok_publication_files (
  public_id uuid not null,
  revision uuid not null,
  path text not null,
  primary key(public_id, revision, path),
  foreign key(public_id, revision) references public.veterok_publication_versions on delete cascade
);
create index veterok_public_file_path on public.veterok_publication_files(path);
alter table public.veterok_publication_versions enable row level security;
alter table public.veterok_publication_current enable row level security;
alter table public.veterok_publication_files enable row level security;
revoke all on public.veterok_publication_versions, public.veterok_publication_current,
  public.veterok_publication_files from public, anon, authenticated;
grant select on public.veterok_publication_versions, public.veterok_publication_current to authenticated;
create policy veterok_owner_releases on public.veterok_publication_versions for select to authenticated
using (owner_id = (select auth.uid()));
create policy veterok_owner_current on public.veterok_publication_current for select to authenticated
using (owner_id = (select auth.uid()));

create or replace function public.veterok_is_public_file(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.veterok_publication_files f join public.veterok_publication_current c
      on (c.public_id, c.revision) = (f.public_id, f.revision) where f.path = p_name
  )
$$;

create function public.veterok_publish(p_id text, p_version integer, p_manifest jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  game_id uuid;
  release_id uuid := gen_random_uuid();
  resource jsonb;
  file_path text;
  allowed_project_keys text[] := array['schemaVersion','title','format','background','elements','backdrop','breath','audio','decor','motionDefaults'];
begin
  if actor is null then raise insufficient_privilege; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text || ':' || p_id, 0));
  select g.public_id into game_id from public.veterok_games g join public.veterok_drafts d using(owner_id, local_id)
    where g.owner_id = actor and g.local_id = p_id and d.version = p_version;
  if game_id is null then raise exception using errcode = 'PT409', message = 'Сначала синхронизируйте текущий черновик.'; end if;
  if jsonb_typeof(p_manifest->'game') is distinct from 'object' or jsonb_typeof(p_manifest->'resources') is distinct from 'object'
    or (p_manifest - array['game','resources','version']) <> '{}'::jsonb
    or ((p_manifest->'game') - allowed_project_keys) <> '{}'::jsonb
    or (p_manifest->>'version') is distinct from '1'
    or p_manifest @? '$.**.comments' or p_manifest @? '$.**.notes' or p_manifest @? '$.**.owner_id'
    or p_manifest @? '$.**.backups' or p_manifest @? '$.**.history' or p_manifest @? '$.**.email'
    then raise check_violation; end if;
  insert into public.veterok_publication_versions(public_id, revision, owner_id, draft_version, manifest)
    values(game_id, release_id, actor, p_version, p_manifest);
  for resource in select value from pg_catalog.jsonb_each(p_manifest->'resources') loop
    file_path := resource->>'path';
    if (resource - array['path','hash','size','mime']) <> '{}'::jsonb
      or file_path is null or (resource->>'hash') is distinct from pg_catalog.split_part(file_path, '/', 3)
      or coalesce(resource->>'size','') !~ '^[1-9][0-9]*$'
      or coalesce(resource->>'mime','') !~ '^[a-z0-9.+-]+/[a-z0-9.+-]+$'
      or file_path !~ ('^' || game_id::text || '/release/[0-9a-f]{64}$')
      or not exists(select 1 from storage.objects where bucket_id = 'veterok-media' and name = file_path and owner_id = actor::text)
      then raise insufficient_privilege; end if;
    insert into public.veterok_publication_files values(game_id, release_id, file_path) on conflict do nothing;
  end loop;
  insert into public.veterok_publication_current values(game_id, release_id, actor)
    on conflict(public_id) do update set revision = excluded.revision;
  return game_id;
end $$;
revoke all on function public.veterok_publish(text, integer, jsonb) from public, anon;
grant execute on function public.veterok_publish(text, integer, jsonb) to authenticated;

create function public.veterok_public_game(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select v.manifest from public.veterok_publication_versions v join public.veterok_publication_current c
    on (v.public_id, v.revision) = (c.public_id, c.revision) where c.public_id = p_id
$$;
revoke all on function public.veterok_public_game(uuid) from public;
grant execute on function public.veterok_public_game(uuid) to anon, authenticated;

commit;
