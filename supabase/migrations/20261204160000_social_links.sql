-- Social network links of the platform (decided 2026-12-04): the platform admin sets them at the bottom of
-- Panel > App settings, and every user sees them at the bottom of Settings in the app ("Follow us").
-- Public like the rest of app_settings (support phone, e-mail). Only https links, known networks only.
-- (run AFTER 20261204150000_module_limits.sql; safe to run more than once)

alter table public.app_settings add column if not exists social_links jsonb not null default '{}'::jsonb;

create or replace function public.social_links_ok(j jsonb) returns boolean
language sql immutable set search_path = public as $$
  select jsonb_typeof(j) = 'object'
     and not exists (select 1 from jsonb_each(j) e
                      where e.key not in ('facebook','instagram','tiktok','youtube','x','linkedin','whatsapp','website')
                         or jsonb_typeof(e.value) <> 'string'
                         or char_length(e.value #>> '{}') > 200
                         or (e.value #>> '{}') !~ '^https://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/[^\s<>"'']*)?$') $$;

alter table public.app_settings drop constraint if exists app_social_ok;
alter table public.app_settings add constraint app_social_ok check (public.social_links_ok(social_links));

create or replace function public.admin_set_social_links(p_links jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb; v_clean jsonb;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  -- empty fields are dropped, the rest is trimmed
  select coalesce(jsonb_object_agg(key, btrim(value #>> '{}')), '{}'::jsonb) into v_clean
    from jsonb_each(coalesce(p_links, '{}'::jsonb)) where jsonb_typeof(value) = 'string' and btrim(value #>> '{}') <> '';
  if not public.social_links_ok(v_clean) then raise exception 'invalid_input'; end if;
  select social_links into v_old from public.app_settings where id;
  update public.app_settings set social_links = v_clean, updated_at = now(), updated_by = auth.uid() where id returning social_links into v_new;
  insert into public.audit_log (actor, action, entity, old_data, new_data) values (auth.uid(), 'SETTINGS', 'app_settings', jsonb_build_object('social_links', v_old), jsonb_build_object('social_links', v_new));
end $$;
revoke all on function public.admin_set_social_links(jsonb) from public, anon;
grant execute on function public.admin_set_social_links(jsonb) to authenticated;

notify pgrst, 'reload schema';
