begin;

create table public.veterok_games (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  local_id text not null check (length(local_id) between 1 and 120),
  public_id uuid not null default gen_random_uuid() unique,
  primary key (owner_id, local_id)
);

create table public.veterok_drafts (
  owner_id uuid not null,
  local_id text not null,
  version int not null check (version > 0),
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  updated_at timestamptz not null default now(),
  primary key (owner_id, local_id),
  foreign key (owner_id, local_id) references public.veterok_games on delete cascade
);

create table public.veterok_covers (
  owner_id uuid not null,
  local_id text not null,
  payload jsonb not null,
  primary key(owner_id, local_id),
  foreign key (owner_id, local_id) references public.veterok_games on delete cascade
);

create table public.veterok_method_cards (
  owner_id uuid not null,
  local_id text not null,
  payload jsonb not null,
  primary key(owner_id, local_id),
  foreign key (owner_id, local_id) references public.veterok_games on delete cascade
);

create table public.veterok_materials (
  owner_id uuid not null references auth.users(id) on delete cascade,
  local_id text not null,
  payload jsonb not null,
  primary key(owner_id, local_id)
);

create table public.veterok_folders (
  owner_id uuid not null references auth.users(id) on delete cascade,
  scope text not null check(scope in ('games', 'materials')),
  local_id text not null,
  payload jsonb not null,
  primary key(owner_id, scope, local_id)
);

create table public.veterok_categories (
  owner_id uuid not null references auth.users(id) on delete cascade,
  scope text not null check(scope in ('games', 'materials')),
  local_id text not null,
  primary key(owner_id, scope, local_id)
);

do $$
declare relation text;
begin
  foreach relation in array array['veterok_games', 'veterok_drafts', 'veterok_covers', 'veterok_method_cards',
    'veterok_materials', 'veterok_folders', 'veterok_categories'] loop
    execute format('alter table public.%I enable row level security', relation);
    execute format('revoke all on public.%I from public, anon, authenticated', relation);
    execute format('grant select on public.%I to authenticated', relation);
    execute format('create policy veterok_owner on public.%I for all to authenticated
      using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))', relation);
  end loop;
end $$;

insert into storage.buckets(id, name, public, allowed_mime_types)
values ('veterok-media', 'veterok-media', false, array[
  'image/png','image/jpeg','image/webp','image/svg+xml','audio/mpeg','audio/wav','audio/ogg',
  'font/ttf','font/otf','font/woff','font/woff2','application/font-woff','application/font-woff2',
  'application/x-font-ttf','application/x-font-opentype','application/octet-stream'
]);

create function public.veterok_owns_media_path(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case pg_catalog.split_part(p_name, '/', 2)
    when 'private' then pg_catalog.split_part(p_name, '/', 1) = auth.uid()::text
    when 'release' then exists(select 1 from public.veterok_games
      where public_id::text = pg_catalog.split_part(p_name, '/', 1) and owner_id = auth.uid())
    else false
  end
$$;
revoke all on function public.veterok_owns_media_path(text) from public;
grant execute on function public.veterok_owns_media_path(text) to anon, authenticated;

-- Restrictive policies fence this bucket even if another application grants broader access.
-- Ordinary object writes are immutable. Removing a catalog entry cannot delete a file.
create policy veterok_storage_insert_guard on storage.objects as restrictive
for insert to anon, authenticated with check (
  bucket_id <> 'veterok-media' or (
    public.veterok_owns_media_path(name)
    and name ~ '^[0-9a-f-]{36}/(private|release)/[0-9a-f]{64}$'
    and owner_id = (select auth.uid())::text
  )
);
create policy veterok_storage_insert_owner on storage.objects for insert to authenticated
with check (bucket_id = 'veterok-media' and public.veterok_owns_media_path(name));
create policy veterok_storage_no_update on storage.objects as restrictive for update to anon, authenticated
using (bucket_id <> 'veterok-media') with check (bucket_id <> 'veterok-media');
create policy veterok_storage_no_delete on storage.objects as restrictive for delete to anon, authenticated
using (bucket_id <> 'veterok-media');

create function public.veterok_is_public_file(p_name text) returns boolean language sql stable
set search_path = '' as $$ select false $$;
revoke all on function public.veterok_is_public_file(text) from public;
grant execute on function public.veterok_is_public_file(text) to anon, authenticated;

create policy veterok_storage_select_guard on storage.objects as restrictive for select to anon, authenticated
using (bucket_id <> 'veterok-media' or (
  public.veterok_owns_media_path(name) or public.veterok_is_public_file(name)
));
create policy veterok_storage_select_player on storage.objects for select to anon, authenticated
using (bucket_id = 'veterok-media' and (
  public.veterok_owns_media_path(name) or public.veterok_is_public_file(name)
));

-- CAS checks run in the same transaction as private metadata and cover changes.
create function public.veterok_save_draft(p_id text, p_version integer, p_hash text, p_payload jsonb,
  p_cover jsonb, p_notes jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  old public.veterok_drafts%rowtype;
  next_version integer;
begin
  if actor is null then raise insufficient_privilege; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text || ':' || p_id, 0));
  select * into old from public.veterok_drafts where owner_id = actor and local_id = p_id;
  if old.fingerprint = p_hash then return old.version; end if;
  if coalesce(old.version, 0) <> p_version then
    raise exception using errcode = 'PT409', message = 'Версия черновика изменилась.';
  end if;
  next_version := p_version + 1;
  insert into public.veterok_games(owner_id, local_id) values(actor, p_id) on conflict do nothing;
  insert into public.veterok_drafts(owner_id, local_id, version, fingerprint, payload)
    values(actor, p_id, next_version, p_hash, p_payload)
    on conflict(owner_id, local_id) do update set version = excluded.version, fingerprint = excluded.fingerprint,
      payload = excluded.payload, updated_at = now();
  insert into public.veterok_covers values(actor, p_id, p_cover)
    on conflict(owner_id, local_id) do update set payload = excluded.payload;
  insert into public.veterok_method_cards values(actor, p_id, p_notes)
    on conflict(owner_id, local_id) do update set payload = excluded.payload;
  return next_version;
end $$;
revoke all on function public.veterok_save_draft(text, integer, text, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.veterok_save_draft(text, integer, text, jsonb, jsonb, jsonb) to authenticated;

create function public.veterok_merge_catalog(p_materials jsonb, p_folders jsonb, p_categories jsonb, p_replace boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if actor is null then raise insufficient_privilege; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text || ':catalog', 0));
  if not p_replace and (exists(
    select 1 from pg_catalog.jsonb_each(p_materials) as item
    join public.veterok_materials m on m.local_id = item.key and m.owner_id = actor and m.payload <> item.value
  ) or exists(
    select 1 from pg_catalog.jsonb_array_elements(p_folders) as item(value)
    join public.veterok_folders f on f.local_id = item.value->>'id' and f.scope = item.value->>'scope'
      and f.owner_id = actor and f.payload <> item.value
  )) then raise exception using errcode = 'PT409', message = 'Облачный каталог содержит изменения.'; end if;
  insert into public.veterok_materials
    select actor, item.key, item.value from pg_catalog.jsonb_each(p_materials) as item
    on conflict(owner_id, local_id) do update set payload = excluded.payload where p_replace;
  insert into public.veterok_folders
    select actor, item.value->>'scope', item.value->>'id', item.value from pg_catalog.jsonb_array_elements(p_folders) as item(value)
    on conflict(owner_id, scope, local_id) do update set payload = excluded.payload where p_replace;
  insert into public.veterok_categories
    select actor, item.value->>'scope', item.value->>'id' from pg_catalog.jsonb_array_elements(p_categories) as item(value)
    on conflict do nothing;
end $$;
revoke all on function public.veterok_merge_catalog(jsonb, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.veterok_merge_catalog(jsonb, jsonb, jsonb, boolean) to authenticated;

commit;
