-- =====================================================================
-- Business logo (decided 2026-12-04): each business can upload its logo; it is printed on its receipts,
-- its PDF reports / statements and on its clients' personal pages.
--   * public bucket biz-logos (a logo is meant to be seen, it holds no secret), 300 KB max, PNG / JPEG / WEBP
--   * a business writes only inside its own folder: <workspace id>/...
--   * workspaces.logo_path = '<workspace id>/logo-<stamp>.<ext>' (or null)
-- (run AFTER 20261204100000_feedback.sql, BEFORE 20261204110000_portal_all_modules.sql)
-- =====================================================================
alter table public.workspaces add column if not exists logo_path text;
alter table public.workspaces drop constraint if exists ws_logo_ok;
alter table public.workspaces add constraint ws_logo_ok
  check (logo_path is null or logo_path ~ '^[0-9a-f-]{36}/logo-[A-Za-z0-9_-]{4,40}\.(png|jpg|jpeg|webp)$');
grant update (business_name, phone, address, logo_path) on public.workspaces to authenticated;

do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('biz-logos', 'biz-logos', true, 307200, array['image/png','image/jpeg','image/webp'])
    on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
    execute 'drop policy if exists biz_logo_insert on storage.objects';
    execute 'drop policy if exists biz_logo_update on storage.objects';
    execute 'drop policy if exists biz_logo_delete on storage.objects';
    execute 'drop policy if exists biz_logo_read on storage.objects';
    execute $p$create policy biz_logo_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'biz-logos' and (storage.foldername(name))[1] = (select public.my_workspace_id())::text)$p$;
    execute $p$create policy biz_logo_update on storage.objects for update to authenticated
      using (bucket_id = 'biz-logos' and (storage.foldername(name))[1] = (select public.my_workspace_id())::text)$p$;
    execute $p$create policy biz_logo_delete on storage.objects for delete to authenticated
      using (bucket_id = 'biz-logos' and (storage.foldername(name))[1] = (select public.my_workspace_id())::text)$p$;
    execute $p$create policy biz_logo_read on storage.objects for select to authenticated
      using (bucket_id = 'biz-logos' and (storage.foldername(name))[1] = (select public.my_workspace_id())::text)$p$;
  end if;
end $$;

-- the logo path must point inside the business's own folder
create or replace function public.ws_logo_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.logo_path is not null and split_part(new.logo_path, '/', 1) <> new.id::text then raise exception 'invalid_input'; end if;
  return new;
end $$;
drop trigger if exists b_ws_logo_guard on public.workspaces;
create trigger b_ws_logo_guard before insert or update of logo_path on public.workspaces for each row execute function public.ws_logo_guard();

-- check after running:
-- select id, public, file_size_limit from storage.buckets where id = 'biz-logos';
