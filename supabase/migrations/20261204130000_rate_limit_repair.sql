-- Repair: production carried an older hand-applied rate_limit(p_scope, p_max) with only 2 parameters and no client_ip().
-- Every caller that passes a per-resource key, rate_limit('modules', 20, ws) in set_modules, rate_limit('pay', 5, ws)
-- in submit_payment, sol-req, portal-tk, verify-no, failed with 42883 (function does not exist):
-- new accounts could not save their business type and payments could not be sent.
-- This file brings back the exact version of 20261202090000_security_scale.sql. Safe to run more than once.

create table if not exists public.api_rate (
  key          text not null,
  window_start timestamptz not null,
  hits         integer not null default 1,
  primary key (key, window_start)
);
alter table public.api_rate enable row level security;   -- no policy: only security-definer code touches it

-- Client IP as seen by the platform proxy: cf-connecting-ip, else the RIGHT-most x-forwarded-for hop
create or replace function public.client_ip() returns text
language plpgsql stable security definer set search_path = public as $$
declare h json := nullif(current_setting('request.headers', true), '')::json;
begin
  return left(coalesce(nullif(btrim(h->>'cf-connecting-ip'), ''),
                       nullif(btrim(reverse(split_part(reverse(coalesce(h->>'x-forwarded-for', '')), ',', 1))), ''),
                       'none'), 45);
end $$;

-- the 2-parameter version must go, or rate_limit('x', 10) would be ambiguous next to the one with a default key
drop function if exists public.rate_limit(text, integer);

create or replace function public.rate_limit(p_scope text, p_max integer, p_key text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_win timestamptz := date_trunc('minute', now()); v_hits int;
begin
  insert into public.api_rate (key, window_start) values (p_scope || ':' || left(coalesce(p_key, public.client_ip()), 64), v_win)
  on conflict (key, window_start) do update set hits = api_rate.hits + 1
  returning hits into v_hits;
  if random() < 0.05 then delete from public.api_rate where window_start < now() - interval '5 minutes'; end if;
  if v_hits > p_max then raise exception 'rate_limited'; end if;
end $$;
revoke all on function public.client_ip() from public, anon, authenticated;
revoke all on function public.rate_limit(text, integer, text) from public, anon, authenticated;

notify pgrst, 'reload schema';
