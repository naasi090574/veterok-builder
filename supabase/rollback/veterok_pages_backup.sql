begin;
drop trigger if exists veterok_queue_pages_backup on public.veterok_publication_current;
drop function if exists public.veterok_queue_pages_backup();
drop function if exists public.veterok_pages_index(text);
commit;
