begin;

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

commit;
