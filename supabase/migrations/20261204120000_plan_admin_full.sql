-- =====================================================================
-- The platform admin edits EVERYTHING a plan offers (decided 2026-12-04):
--   name, price, Ti Kane / Sabotay limits, offline, client page, number of services (modules),
--   a short tagline, a "recommended" badge, and the list of advantages shown to businesses
--   (written per language: ht / fr / en; empty = the app writes the list from the limits).
-- (run AFTER 20261204110000_portal_all_modules.sql)
-- =====================================================================
alter table public.plans add column if not exists features jsonb not null default '{}'::jsonb;
alter table public.plans add column if not exists tagline jsonb not null default '{}'::jsonb;
alter table public.plans add column if not exists recommended boolean not null default false;

create or replace function public.plan_text_ok(j jsonb, max_items integer, max_len integer) returns boolean
language sql immutable set search_path = public as $$
  select jsonb_typeof(j) = 'object'
     and not exists (select 1 from jsonb_object_keys(j) k where k not in ('ht','fr','en'))
     and not exists (
       select 1 from jsonb_each(j) e
        where case jsonb_typeof(e.value)
                when 'string' then char_length(e.value #>> '{}') > max_len
                when 'array' then jsonb_array_length(e.value) > max_items
                  or exists (select 1 from jsonb_array_elements(e.value) x where jsonb_typeof(x) <> 'string' or char_length(x #>> '{}') not between 1 and max_len)
                else true end) $$;

create or replace function public.admin_update_plan_full(p_code text, p_name text, p_price integer, p_max_tikane integer, p_max_sabotay integer,
  p_offline boolean, p_links boolean, p_max_modules integer, p_features jsonb, p_tagline jsonb, p_recommended boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 30 or p_price is null or p_price < 0 or p_price > 1000000
     or p_max_tikane is null or p_max_tikane not between 0 and 1000 or p_max_sabotay is null or p_max_sabotay not between 0 and 1000
     or p_max_modules is null or p_max_modules not between 1 and 6
     or (p_code <> 'free' and p_price = 0)
     or not public.plan_text_ok(coalesce(p_features, '{}'::jsonb), 12, 120)
     or not public.plan_text_ok(coalesce(p_tagline, '{}'::jsonb), 1, 80)
     or exists (select 1 from jsonb_each(coalesce(p_features, '{}'::jsonb)) e where jsonb_typeof(e.value) <> 'array')
     or exists (select 1 from jsonb_each(coalesce(p_tagline, '{}'::jsonb)) e where jsonb_typeof(e.value) <> 'string')
  then raise exception 'invalid_input'; end if;
  select to_jsonb(p) into v_old from public.plans p where code = p_code;
  if v_old is null then raise exception 'not_found'; end if;
  update public.plans set name = btrim(p_name), price_htg = p_price, max_tikane_month = p_max_tikane, max_sabotay_month = p_max_sabotay,
         offline_enabled = coalesce(p_offline, offline_enabled), participant_links = coalesce(p_links, participant_links),
         max_modules = p_max_modules, features = coalesce(p_features, '{}'::jsonb), tagline = coalesce(p_tagline, '{}'::jsonb),
         recommended = coalesce(p_recommended, false)
   where code = p_code returning to_jsonb(plans) into v_new;
  insert into public.audit_log (actor, action, entity, old_data, new_data) values (auth.uid(), 'PLAN', 'plans', v_old, v_new);
end $$;

revoke all on function public.admin_update_plan_full(text, text, integer, integer, integer, boolean, boolean, integer, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.admin_update_plan_full(text, text, integer, integer, integer, boolean, boolean, integer, jsonb, jsonb, boolean) to authenticated;
