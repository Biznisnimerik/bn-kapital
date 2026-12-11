-- Security pass 2026-12-11.
-- 1. The push function POSTs to whatever endpoint a phone registered: only real browser push services are accepted,
--    so nobody can make our server call an address of their choice.
alter table public.push_subs drop constraint if exists push_subs_endpoint_check;
alter table public.push_subs add constraint push_subs_endpoint_check check (
  char_length(endpoint) <= 1000 and endpoint ~ ('^https://(fcm\.googleapis\.com|android\.googleapis\.com'
    || '|([a-z0-9-]+\.)*push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com|([a-z0-9-]+\.)*push\.apple\.com)/'));

-- 2. A tapped notification only opens this app: the personal page can only store its own address.
alter table public.push_subs drop constraint if exists push_subs_open_url_check;
alter table public.push_subs add constraint push_subs_open_url_check check (
  open_url is null or (char_length(open_url) <= 300 and open_url ~ '^https://kapital\.biznimerik\.com/'));

-- 3. The rate-limit table is only touched by rate_limit() (security definer): no direct grants.
revoke all on public.api_rate from anon, authenticated;

-- 4. Fixed search_path on every remaining function (advisor 0011).
do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f' and p.proconfig is null
             and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('alter function %s set search_path = public', f.sig);
  end loop;
end $$;
