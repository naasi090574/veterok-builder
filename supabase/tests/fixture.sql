-- Minimal Supabase-compatible roles/tables for disposable PostgreSQL only.
create role anon;
create role authenticated;
create schema auth;
create schema storage;
grant usage on schema auth, storage to anon, authenticated;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create table storage.buckets(id text primary key, name text, public boolean, allowed_mime_types text[]);
create table storage.objects(bucket_id text references storage.buckets, name text, owner_id text, primary key(bucket_id, name));
grant select, insert, update, delete on storage.objects to anon, authenticated;
alter table storage.objects enable row level security;
-- Emulate permissive policies from another application to test the restrictive boundary.
create policy fixture_allow_all on storage.objects for all to anon, authenticated using (true) with check (true);
insert into storage.buckets values ('game-publications', 'game-publications', false, null);
insert into storage.objects values ('game-publications', 'sentinel', null);
insert into auth.users values ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222');
