begin;
create function public.veterok_unpublish(p_id text, p_revision uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  game_id uuid;
begin
  if actor is null then raise insufficient_privilege; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text || ':' || p_id, 0));
  select public_id into game_id from public.veterok_games where owner_id = actor and local_id = p_id;
  if game_id is null then raise insufficient_privilege; end if;
  delete from public.veterok_publication_current
    where public_id = game_id and owner_id = actor and revision = p_revision;
  if not found then
    raise exception using errcode = 'PT409', message = 'Публикация изменилась. Обновите список игр.';
  end if;
  return true;
end $$;
revoke all on function public.veterok_unpublish(text, uuid) from public, anon;
grant execute on function public.veterok_unpublish(text, uuid) to authenticated;
commit;
