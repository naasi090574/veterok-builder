begin;
create function pg_temp.assert(ok boolean, description text) returns void language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'FAILED: %', description; end if;
end $$;

set role authenticated;
set request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
select pg_temp.assert(public.veterok_save_draft('feather', 0, repeat('a',64), '{"game":{"title":"Сдуй пёрышко"}}',
  '{}', '{"notes":"Личное"}') = 1, 'owner can create draft');
select pg_temp.assert(public.veterok_save_draft('feather', 0, repeat('a',64), '{"game":{"title":"Сдуй пёрышко"}}',
  '{}', '{"notes":"Личное"}') = 1, 'retry does not duplicate');
select public_id as visible_id from public.veterok_games where local_id = 'feather' \gset
select set_config('fixture.public_id', :'visible_id', true);
insert into storage.objects values ('veterok-media', auth.uid()::text || '/private/' || repeat('a',64), auth.uid()::text);
insert into storage.objects values
  ('veterok-media', :'visible_id' || '/release/' || repeat('b',64), auth.uid()::text),
  ('veterok-media', :'visible_id' || '/release/' || repeat('c',64), auth.uid()::text);
select pg_temp.assert(public.veterok_public_game(:'visible_id') is null, 'draft has no public manifest');

do $$ begin
  perform public.veterok_save_draft('feather', 0, repeat('b',64), '{}', '{}', '{}');
  raise exception 'stale update succeeded';
exception when sqlstate 'PT409' then null;
end $$;
do $$ begin
  perform public.veterok_publish('feather', 1, '{"version":1,"game":{"title":"Test","elements":[{"notes":"hidden"}]},"resources":{}}');
  raise exception 'private metadata was accepted';
exception when check_violation then null;
end $$;
select pg_temp.assert(public.veterok_publish('feather', 1, jsonb_build_object('version',1,'game',
  '{"title":"Пёрышко","elements":[]}'::jsonb,'resources', jsonb_build_object('image', jsonb_build_object(
   'path', :'visible_id' || '/release/' || repeat('b',64), 'hash', repeat('b',64), 'size',1,'mime','image/png')))) = :'visible_id',
  'first publication retains stable ID');

set request.jwt.claim.sub = '22222222-2222-4222-8222-222222222222';
select pg_temp.assert((select count(*) from public.veterok_drafts) = 0, 'foreign draft invisible');
select pg_temp.assert((select count(*) from public.veterok_method_cards) = 0, 'foreign notes invisible');
select pg_temp.assert((select count(*) from public.veterok_publication_versions) = 0, 'foreign revision history invisible');
select pg_temp.assert((select count(*) from storage.objects where bucket_id = 'veterok-media') = 1, 'only active release file visible');
do $$ begin
  update public.veterok_drafts set payload = '{}' where local_id = 'feather';
  raise exception 'foreign update succeeded';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  insert into storage.objects values ('veterok-media','11111111-1111-4111-8111-111111111111/private/' || repeat('d',64), auth.uid()::text);
  raise exception 'foreign upload succeeded';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform public.veterok_publish('feather', 1, '{"version":1,"game":{"title":"foreign"},"resources":{}}');
  raise exception 'foreign publication succeeded';
exception when sqlstate 'PT409' then null;
end $$;
select pg_temp.assert(public.veterok_save_draft('second',0,repeat('b',64),'{}','{}','{}') = 1, 'second owner can create own draft');
do $$
declare foreign_release text := current_setting('fixture.public_id') || '/release/' || repeat('b',64);
begin
  perform public.veterok_publish('second',1,jsonb_build_object('version',1,'game','{"title":"Test"}'::jsonb,'resources',
    jsonb_build_object('image',jsonb_build_object('path',foreign_release,'hash',repeat('b',64),'size',1,'mime','image/png'))));
  raise exception 'foreign file was admitted to publication';
exception when insufficient_privilege then null;
end $$;

set role anon;
set request.jwt.claim.sub = '';
select pg_temp.assert(public.veterok_public_game(:'visible_id')->'game'->>'title' = 'Пёрышко', 'anonymous can play release');
select pg_temp.assert((select count(*) from storage.objects where bucket_id = 'veterok-media') = 1, 'anonymous sees one released file');
do $$ begin
  perform count(*) from public.veterok_drafts;
  raise exception 'anonymous draft read succeeded';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform public.veterok_save_draft('bad',0,repeat('a',64),'{}','{}','{}');
  raise exception 'anonymous draft write succeeded';
exception when insufficient_privilege then null;
end $$;

set role authenticated;
set request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
select pg_temp.assert(public.veterok_save_draft('feather',1,repeat('e',64),'{"game":{"title":"Изменённый черновик"}}','{}','{}') = 2,
  'draft update is private until new release');
select pg_temp.assert(public.veterok_public_game(:'visible_id')->'game'->>'title' = 'Пёрышко', 'public revision is independent');
select pg_temp.assert(public.veterok_publish('feather', 2, jsonb_build_object('version',1,'game',
  '{"title":"Новая версия","elements":[]}'::jsonb,'resources', jsonb_build_object('image', jsonb_build_object(
   'path', :'visible_id' || '/release/' || repeat('c',64), 'hash', repeat('c',64), 'size',1,'mime','image/png')))) = :'visible_id',
  'republish retains stable public ID');
select public.veterok_merge_catalog('{"a":{"title":"one"}}','[]','[]');
select public.veterok_merge_catalog('{"a":{"title":"one"}}','[]','[]');
do $$ begin
  perform public.veterok_merge_catalog('{"a":{"title":"two"}}','[]','[]');
  raise exception 'catalog overwrite succeeded without confirmation';
exception when sqlstate 'PT409' then null;
end $$;
select public.veterok_merge_catalog('{"a":{"title":"two"}}','[]','[]',true);
select pg_temp.assert((select payload->>'title' from public.veterok_materials where local_id = 'a') = 'two',
  'confirmed local catalog changes saved');

set role anon;
set request.jwt.claim.sub = '';
select pg_temp.assert(public.veterok_public_game(:'visible_id')->'game'->>'title' = 'Новая версия', 'new publication visible at existing URL');
select pg_temp.assert((select count(*) from storage.objects where bucket_id = 'veterok-media' and right(name,64) = repeat('b',64)) = 0,
  'old file no longer exposed');
select pg_temp.assert((select count(*) from storage.objects where bucket_id = 'game-publications') = 1,
  'existing bucket access unchanged');

-- Only the owner of the active revision may revoke public access.
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-4222-8222-222222222222';
do $$ begin
  perform public.veterok_unpublish('feather', gen_random_uuid());
  raise exception 'foreign owner unpublished a game';
exception when insufficient_privilege then null;
end $$;

set role authenticated;
set request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
do $$ begin
  perform public.veterok_unpublish('feather', gen_random_uuid());
  raise exception 'stale revision unpublished a game';
exception when sqlstate 'PT409' then null;
end $$;
select pg_temp.assert(public.veterok_unpublish('feather', (select revision from public.veterok_publication_current
  where public_id = :'visible_id')), 'owner unpublishes current revision');
select pg_temp.assert((select count(*) from public.veterok_publication_versions where public_id = :'visible_id') = 2,
  'unpublishing preserves revisions');
set role anon;
set request.jwt.claim.sub = '';
select pg_temp.assert(public.veterok_public_game(:'visible_id') is null, 'unreleased manifest is private');
select pg_temp.assert((select count(*) from storage.objects where bucket_id = 'veterok-media') = 0,
  'unreleased files are private');
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
select pg_temp.assert(public.veterok_publish('feather',2,'{"version":1,"game":{"title":"Снова","elements":[]},"resources":{}}') = :'visible_id',
  'republishing reuses the same address');

rollback;
