begin;

do $$
begin
  if not exists (select 1 from pg_catalog.pg_extension where extname = 'pg_net') then
    create extension pg_net with schema extensions;
    revoke all on schema net from public, anon, authenticated;
    revoke all on all tables in schema net from public, anon, authenticated;
    revoke all on all functions in schema net from public, anon, authenticated;
  end if;
end;
$$;

create function public.veterok_pages_index(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_token is null or octet_length(p_token) <> 64 or not exists (
    select 1 from vault.decrypted_secrets
    where name = 'veterok_pages_export_token'
      and extensions.digest(decrypted_secret, 'sha256') = extensions.digest(p_token, 'sha256')
  ) then
    raise insufficient_privilege;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object('public_id', c.public_id, 'revision', c.revision) order by c.public_id)
    from public.veterok_publication_current c
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.veterok_pages_index(text) from public, anon, authenticated;
grant execute on function public.veterok_pages_index(text) to anon;

create function public.veterok_queue_pages_backup() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  dispatch_token text;
begin
  select decrypted_secret into dispatch_token
  from vault.decrypted_secrets where name = 'veterok_pages_dispatch_token';
  if dispatch_token is null then return null; end if;
  perform net.http_post(
    url := 'https://api.github.com/repos/naasi090574/veterok-builder/actions/workflows/veterok-pages.yml/dispatches',
    body := '{"ref":"main"}'::jsonb,
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || dispatch_token,
      'Accept', 'application/vnd.github+json',
      'User-Agent', 'veterok-pages-export',
      'Content-Type', 'application/json',
      'X-GitHub-Api-Version', '2022-11-28'
    ),
    timeout_milliseconds := 5000
  );
  return null;
exception when others then
  raise warning 'Veterok Pages notification was not queued.';
  return null;
end;
$$;
revoke all on function public.veterok_queue_pages_backup() from public, anon, authenticated;

create trigger veterok_queue_pages_backup
after insert or update or delete on public.veterok_publication_current
for each statement execute function public.veterok_queue_pages_backup();

commit;
