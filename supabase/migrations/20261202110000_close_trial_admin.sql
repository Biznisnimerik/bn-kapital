-- =====================================================================
-- Close button, 15-day trial, first platform admin
-- (run AFTER 20261202100000_business_profile.sql)
--  1. "Close" a Ti Kane / Sabotay = end_date set to yesterday (Haiti). A session
--     opened today must be closable today too, so end_date may now be the day
--     before start_date. The existing end_date rules then refuse every new
--     deposit / contribution / member; withdrawals and pot payouts stay possible.
--  2. Free plan = 15-day trial, also for accounts created under the old 30-day default.
--  3. biznimerik@gmail.com becomes platform admin (the account must exist:
--     sign up first, then run this file — running it again is harmless).
-- =====================================================================

-- ---------- 1. end_date may be the day before the start (closed on day one)
do $$
declare r record;
begin
  for r in
    select c.conrelid::regclass as tbl, c.conname
      from pg_constraint c
     where c.contype = 'c'
       and c.conrelid in ('public.tikane_sessions'::regclass, 'public.sabotay_groups'::regclass)
       and pg_get_constraintdef(c.oid) like '%end_date >= start_date%'
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;
end $$;

alter table public.tikane_sessions drop constraint if exists tikane_end_ok;
alter table public.tikane_sessions add constraint tikane_end_ok check (end_date is null or end_date >= start_date - 1);
alter table public.sabotay_groups drop constraint if exists sabotay_end_ok;
alter table public.sabotay_groups add constraint sabotay_end_ok check (end_date is null or end_date >= start_date - 1);

-- ---------- 2. 15-day free trial
alter table public.workspaces alter column trial_ends_at set default now() + interval '15 days';
update public.workspaces
   set trial_ends_at = created_at + interval '15 days'
 where plan = 'free' and trial_ends_at > created_at + interval '15 days';

-- ---------- 3. first platform admin
insert into public.platform_admins (user_id)
select u.id from auth.users u where lower(u.email) = 'biznimerik@gmail.com'
on conflict do nothing;

do $$
begin
  if not exists (select 1 from public.platform_admins a join auth.users u on u.id = a.user_id
                  where lower(u.email) = 'biznimerik@gmail.com') then
    raise notice 'biznimerik@gmail.com has no account yet: sign up in the app with this email, then run this file again.';
  end if;
end $$;
