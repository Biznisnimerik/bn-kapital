-- =====================================================================
-- Admin control panel (run AFTER 20261202110000_close_trial_admin.sql)
--  1. app_settings: one row the admin edits to change the whole app
--     (announcement shown to every business, trial length, sign-ups open/closed,
--      support contacts shown in the app)
--  2. per-business message (shown to that business) + private admin note
--  3. plan editor (price, limits, offline, client page)
--  4. platform statistics, business detail, payments list, audit journal
-- Every admin function re-checks is_platform_admin() on the server.
-- =====================================================================

-- ---------- 1. app-wide settings (single row) ---------------------------
create table if not exists public.app_settings (
  id                 boolean primary key default true check (id),
  announcement       text not null default '' check (char_length(announcement) <= 300),
  announcement_level text not null default 'info' check (announcement_level in ('info','warn')),
  trial_days         integer not null default 15 check (trial_days between 1 and 90),
  signups_open       boolean not null default true,
  support_phone      text not null default '' check (char_length(support_phone) <= 30),
  support_whatsapp   text not null default '' check (char_length(support_whatsapp) <= 30),
  support_email      text not null default '' check (char_length(support_email) <= 120),
  updated_at         timestamptz not null default now(),
  updated_by         uuid
);
insert into public.app_settings (id, support_email) values (true, 'biznimerik@gmail.com') on conflict (id) do nothing;
alter table public.app_settings enable row level security;
drop policy if exists settings_read on public.app_settings;
create policy settings_read on public.app_settings for select to anon, authenticated using (true);
revoke all on public.app_settings from anon, authenticated;
grant select on public.app_settings to anon, authenticated;

-- ---------- 2. message to one business (visible to it) + private note ----
alter table public.workspaces add column if not exists admin_message text check (char_length(admin_message) <= 300);

create table if not exists public.admin_notes (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  note         text not null default '' check (char_length(note) <= 2000),
  updated_at   timestamptz not null default now(),
  updated_by   uuid
);
alter table public.admin_notes enable row level security;          -- no policy: only admin functions touch it
revoke all on public.admin_notes from anon, authenticated;

drop trigger if exists audit_ws_message on public.workspaces;
create trigger audit_ws_message after update of admin_message on public.workspaces
  for each row execute function public.audit_row();

-- indexes for platform-wide statistics
create index if not exists tx_created    on public.transactions (created_at);
create index if not exists ws_created    on public.workspaces (created_at);
create index if not exists audit_entity  on public.audit_log (entity, at desc);
create index if not exists pay_reviewed  on public.payment_requests (reviewed_at) where status = 'approved';

-- ---------- sign-up uses the admin's trial length; sign-ups can be closed --
create or replace function public.create_workspace(p_business_name text, p_phone text default null, p_address text default null)
returns public.workspaces
language plpgsql security definer set search_path = public as $$
declare w public.workspaces; s public.app_settings;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into s from public.app_settings where id;
  if found and not s.signups_open then raise exception 'signups_closed'; end if;
  insert into public.workspaces (owner_id, business_name, phone, address, trial_ends_at)
  values (auth.uid(), btrim(p_business_name), nullif(btrim(coalesce(p_phone, '')), ''), nullif(btrim(coalesce(p_address, '')), ''),
          now() + make_interval(days => coalesce(s.trial_days, 15)))
  returning * into w;
  return w;
end $$;
revoke all on function public.create_workspace(text, text, text) from public, anon;
grant execute on function public.create_workspace(text, text, text) to authenticated;

-- ---------- settings editor ----------------------------------------------
create or replace function public.admin_update_settings(p_announcement text, p_level text, p_trial_days integer, p_signups_open boolean,
  p_support_phone text, p_support_whatsapp text, p_support_email text) returns void
language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_level not in ('info','warn') or p_trial_days is null or p_trial_days not between 1 and 90 then raise exception 'invalid_input'; end if;
  select to_jsonb(s) into v_old from public.app_settings s where id;
  update public.app_settings set
    announcement = left(btrim(coalesce(p_announcement, '')), 300), announcement_level = p_level,
    trial_days = p_trial_days, signups_open = coalesce(p_signups_open, true),
    support_phone = left(btrim(coalesce(p_support_phone, '')), 30), support_whatsapp = left(btrim(coalesce(p_support_whatsapp, '')), 30),
    support_email = left(btrim(coalesce(p_support_email, '')), 120), updated_at = now(), updated_by = auth.uid()
  where id returning to_jsonb(app_settings) into v_new;
  insert into public.audit_log (actor, action, entity, old_data, new_data) values (auth.uid(), 'SETTINGS', 'app_settings', v_old, v_new);
end $$;

-- ---------- 3. plan editor ------------------------------------------------
create or replace function public.admin_update_plan(p_code text, p_name text, p_price integer, p_max_tikane integer, p_max_sabotay integer,
  p_offline boolean, p_links boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 30 or p_price is null or p_price < 0 or p_price > 1000000
     or p_max_tikane is null or p_max_tikane not between 0 and 1000 or p_max_sabotay is null or p_max_sabotay not between 0 and 1000
     or (p_code <> 'free' and p_price = 0) then raise exception 'invalid_input'; end if;
  select to_jsonb(p) into v_old from public.plans p where code = p_code;
  if v_old is null then raise exception 'not_found'; end if;
  update public.plans set name = btrim(p_name), price_htg = p_price, max_tikane_month = p_max_tikane, max_sabotay_month = p_max_sabotay,
         offline_enabled = coalesce(p_offline, offline_enabled), participant_links = coalesce(p_links, participant_links)
   where code = p_code returning to_jsonb(plans) into v_new;
  insert into public.audit_log (actor, action, entity, old_data, new_data) values (auth.uid(), 'PLAN', 'plans', v_old, v_new);
end $$;

-- ---------- message + note for one business --------------------------------
create or replace function public.admin_set_workspace_message(p_ws uuid, p_message text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  update public.workspaces set admin_message = nullif(left(btrim(coalesce(p_message, '')), 300), '') where id = p_ws;
  if not found then raise exception 'not_found'; end if;
end $$;

create or replace function public.admin_set_note(p_ws uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if not exists (select 1 from public.workspaces where id = p_ws) then raise exception 'not_found'; end if;
  insert into public.admin_notes (workspace_id, note, updated_at, updated_by) values (p_ws, left(coalesce(p_note, ''), 2000), now(), auth.uid())
  on conflict (workspace_id) do update set note = excluded.note, updated_at = now(), updated_by = auth.uid();
end $$;

-- ---------- 4a. platform statistics -----------------------------------------
create or replace function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_month date := public.haiti_month(now()); v_prev date := (public.haiti_month(now()) - interval '1 month')::date;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'generated_at', now(),
    'businesses', (select count(*) from public.workspaces),
    'by_plan', (select coalesce(jsonb_object_agg(plan, n), '{}'::jsonb) from (select plan, count(*) n from public.workspaces group by plan) x),
    'active_paid', (select count(*) from public.workspaces where plan <> 'free' and plan_expires_at > now() and not suspended),
    'grace', (select count(*) from public.workspaces where plan <> 'free' and plan_expires_at <= now() and plan_expires_at > now() - interval '7 days'),
    'expired_paid', (select count(*) from public.workspaces where plan <> 'free' and coalesce(plan_expires_at, '-infinity') <= now() - interval '7 days'),
    'expiring_7d', (select count(*) from public.workspaces where plan <> 'free' and plan_expires_at > now() and plan_expires_at <= now() + interval '7 days'),
    'trial_running', (select count(*) from public.workspaces where plan = 'free' and trial_ends_at > now()),
    'trial_ending_3d', (select count(*) from public.workspaces where plan = 'free' and trial_ends_at > now() and trial_ends_at <= now() + interval '3 days'),
    'trial_over', (select count(*) from public.workspaces where plan = 'free' and trial_ends_at <= now()),
    'suspended', (select count(*) from public.workspaces where suspended),
    'new_this_month', (select count(*) from public.workspaces where public.haiti_month(created_at) = v_month),
    'new_last_month', (select count(*) from public.workspaces where public.haiti_month(created_at) = v_prev),
    'ever_paid', (select count(distinct workspace_id) from public.payment_requests where status = 'approved'),
    'active_7d', (select count(distinct workspace_id) from public.transactions where created_at > now() - interval '7 days'),
    'active_30d', (select count(distinct workspace_id) from public.transactions where created_at > now() - interval '30 days'),
    'clients', (select count(*) from public.clients),
    'tikane', (select count(*) from public.tikane_sessions),
    'sabotay', (select count(*) from public.sabotay_groups),
    'transactions', (select count(*) from public.transactions),
    'tx_this_month', (select count(*) from public.transactions where created_at >= v_month::timestamp at time zone 'America/Port-au-Prince'),
    'tx_last_month', (select count(*) from public.transactions where created_at >= v_prev::timestamp at time zone 'America/Port-au-Prince'
                                                                  and created_at < v_month::timestamp at time zone 'America/Port-au-Prince'),
    -- money collected by the businesses (deposits + contributions, reversed ones removed), per currency
    'volume', (select coalesce(jsonb_object_agg(currency, cents), '{}'::jsonb) from (
        select t.currency, sum(t.amount_cents) - coalesce((select sum(o.amount_cents) from public.transactions r join public.transactions o on o.id = r.reverses_id
                                                       where r.type = 'reversal' and o.type in ('deposit','contribution') and o.currency = t.currency), 0) cents
        from public.transactions t where t.type in ('deposit','contribution') group by t.currency) x),
    'volume_month', (select coalesce(jsonb_object_agg(currency, cents), '{}'::jsonb) from (
        select currency, sum(amount_cents) cents from public.transactions
        where type in ('deposit','contribution') and created_at >= v_month::timestamp at time zone 'America/Port-au-Prince' group by currency) x),
    'fees', (select coalesce(jsonb_object_agg(currency, cents), '{}'::jsonb) from (
        select currency, sum(fee_cents) cents from public.transactions where type in ('deposit','payout') group by currency) x),
    'pending_payments', (select count(*) from public.payment_requests where status = 'pending'),
    'pending_htg', (select coalesce(sum(amount_htg), 0) from public.payment_requests where status = 'pending'),
    'revenue_month_htg', (select coalesce(sum(amount_htg), 0) from public.payment_requests where status = 'approved' and public.haiti_month(reviewed_at) = v_month),
    'revenue_last_month_htg', (select coalesce(sum(amount_htg), 0) from public.payment_requests where status = 'approved' and public.haiti_month(reviewed_at) = v_prev),
    'revenue_total_htg', (select coalesce(sum(amount_htg), 0) from public.payment_requests where status = 'approved'),
    'active_methods', (select count(*) from public.payment_methods where active),
    -- last 12 Haiti months, oldest first
    'months', (select jsonb_agg(jsonb_build_object(
        'month', m,
        'signups', (select count(*) from public.workspaces w where public.haiti_month(w.created_at) = m),
        'revenue_htg', (select coalesce(sum(amount_htg), 0) from public.payment_requests p where p.status = 'approved' and public.haiti_month(p.reviewed_at) = m),
        'transactions', (select count(*) from public.transactions t where t.created_at >= m::timestamp at time zone 'America/Port-au-Prince'
                           and t.created_at < (m + interval '1 month')::timestamp at time zone 'America/Port-au-Prince')
      ) order by m)
      from generate_series((v_month - interval '11 months')::timestamp, v_month::timestamp, interval '1 month') g(m0), lateral (select g.m0::date m) mm),
    -- last 30 Haiti days: transactions and active businesses per day
    'days', (select jsonb_agg(jsonb_build_object('day', d, 'transactions', coalesce(x.n, 0), 'active', coalesce(x.a, 0), 'signups', coalesce(s.n, 0)) order by d)
      from generate_series((public.haiti_today() - 29)::timestamp, public.haiti_today()::timestamp, interval '1 day') g(d0)
      cross join lateral (select g.d0::date d) dd
      left join (select (created_at at time zone 'America/Port-au-Prince')::date dy, count(*) n, count(distinct workspace_id) a
                 from public.transactions where created_at > now() - interval '31 days' group by 1) x on x.dy = dd.d
      left join (select (created_at at time zone 'America/Port-au-Prince')::date dy, count(*) n
                 from public.workspaces where created_at > now() - interval '31 days' group by 1) s on s.dy = dd.d),
    'top', (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'name', w.business_name, 'plan', w.plan, 'transactions', x.n) order by x.n desc), '[]'::jsonb)
      from (select workspace_id, count(*) n from public.transactions where created_at > now() - interval '30 days'
            group by workspace_id order by count(*) desc limit 8) x join public.workspaces w on w.id = x.workspace_id)
  );
end $$;

-- ---------- 4b. businesses: filters, sort, paging -----------------------------
drop function if exists public.admin_workspaces(text);
drop function if exists public.admin_workspaces(text, text, text, integer, integer);
create or replace function public.admin_workspaces(p_search text default '', p_status text default 'all', p_sort text default 'new',
  p_limit integer default 50, p_offset integer default 0) returns table (
  id uuid, business_name text, phone text, address text, owner_email text, plan text, trial_ends_at timestamptz,
  plan_expires_at timestamptz, suspended boolean, admin_message text, created_at timestamptz,
  clients bigint, transactions bigint, last_activity timestamptz, paid_htg bigint, total_count bigint)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare v_s text := btrim(coalesce(p_search, ''));
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return query
    with base as (
      select w.*, u.email::text as email,
             case when w.suspended then 'suspended'
                  when w.plan = 'free' and w.trial_ends_at > now() then 'trial'
                  when w.plan = 'free' then 'trial_over'
                  when w.plan_expires_at > now() then 'paid'
                  when w.plan_expires_at > now() - interval '7 days' then 'grace'
                  else 'expired' end as st
      from public.workspaces w left join auth.users u on u.id = w.owner_id
      where v_s = '' or w.business_name ilike '%' || v_s || '%' or u.email::text ilike '%' || v_s || '%'
         or w.phone ilike '%' || v_s || '%' or w.id::text = v_s
    ), f as (
      select b.* from base b
      where coalesce(p_status, 'all') = 'all' or b.st = p_status
         or (p_status = 'expiring' and b.plan <> 'free' and b.plan_expires_at > now() and b.plan_expires_at <= now() + interval '7 days' and not b.suspended)
         or (p_status = 'basic' and b.plan = 'basic') or (p_status = 'plus' and b.plan = 'plus')
    ), stats as (
      select f.id fid,
             (select count(*) from public.clients c where c.workspace_id = f.id) n_clients,
             (select count(*) from public.transactions t where t.workspace_id = f.id) n_tx,
             (select max(t.created_at) from public.transactions t where t.workspace_id = f.id) last_tx,
             (select coalesce(sum(p.amount_htg), 0) from public.payment_requests p where p.workspace_id = f.id and p.status = 'approved')::bigint paid,
             count(*) over () total
      from f
    )
    select f.id, f.business_name, f.phone, f.address, f.email, f.plan, f.trial_ends_at, f.plan_expires_at, f.suspended, f.admin_message, f.created_at,
           s.n_clients, s.n_tx, s.last_tx, s.paid, s.total
    from f join stats s on s.fid = f.id
    order by case when p_sort = 'name' then lower(f.business_name) end asc,
             case when p_sort = 'activity' then s.last_tx end desc nulls last,
             case when p_sort = 'tx' then s.n_tx end desc,
             case when p_sort = 'expiry' then coalesce(f.plan_expires_at, f.trial_ends_at) end asc,
             case when p_sort = 'paid' then s.paid end desc,
             f.created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 500) offset greatest(coalesce(p_offset, 0), 0);
end $$;

-- ---------- 4c. one business in detail ----------------------------------------
create or replace function public.admin_workspace_detail(p_ws uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare w public.workspaces; v_email text; v_last timestamptz;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  select * into w from public.workspaces where id = p_ws;
  if not found then raise exception 'not_found'; end if;
  select u.email::text into v_email from auth.users u where u.id = w.owner_id;
  begin
    execute 'select last_sign_in_at from auth.users where id = $1' into v_last using w.owner_id;
  exception when undefined_column then v_last := null;
  end;
  return jsonb_build_object(
    'workspace', to_jsonb(w) - 'receipt_seq',
    'owner_email', v_email, 'last_sign_in_at', v_last,
    'note', (select note from public.admin_notes where workspace_id = w.id),
    'clients', (select count(*) from public.clients where workspace_id = w.id),
    'tikane', (select count(*) from public.tikane_sessions where workspace_id = w.id),
    'sabotay', (select count(*) from public.sabotay_groups where workspace_id = w.id),
    'transactions', (select count(*) from public.transactions where workspace_id = w.id),
    'tx_30d', (select count(*) from public.transactions where workspace_id = w.id and created_at > now() - interval '30 days'),
    'last_activity', (select max(created_at) from public.transactions where workspace_id = w.id),
    'volume', (select coalesce(jsonb_object_agg(currency, cents), '{}'::jsonb) from (
        select currency, sum(amount_cents) cents from public.transactions
        where workspace_id = w.id and type in ('deposit','contribution') group by currency) x),
    'fees', (select coalesce(jsonb_object_agg(currency, cents), '{}'::jsonb) from (
        select currency, sum(fee_cents) cents from public.transactions
        where workspace_id = w.id and type in ('deposit','payout') group by currency) x),
    'payments', (select coalesce(jsonb_agg(to_jsonb(p) - 'created_by' - 'reviewed_by' order by p.created_at desc), '[]'::jsonb)
        from (select * from public.payment_requests where workspace_id = w.id order by created_at desc limit 30) p),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('at', a.at, 'action', a.action, 'entity', a.entity, 'actor', ua.email,
                 'old', a.old_data - 'receipt_seq', 'new', a.new_data - 'receipt_seq') order by a.at desc), '[]'::jsonb)
        from (select * from public.audit_log where workspace_id = w.id and entity in ('workspaces','payment_requests')
              order by at desc limit 25) a left join auth.users ua on ua.id = a.actor)
  );
end $$;

-- ---------- 4d. payments list with business names ------------------------------
create or replace function public.admin_payments(p_status text default 'pending', p_limit integer default 100) returns table (
  id uuid, workspace_id uuid, business_name text, owner_email text, plan text, months integer, amount_htg integer, method text,
  sender_phone text, transaction_ref text, proof_path text, status text, admin_note text, created_at timestamptz,
  reviewed_at timestamptz, reviewer_email text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return query
    select p.id, p.workspace_id, w.business_name, u.email::text, p.plan, p.months, p.amount_htg, p.method, p.sender_phone,
           p.transaction_ref, p.proof_path, p.status, p.admin_note, p.created_at, p.reviewed_at, r.email::text
    from public.payment_requests p
    join public.workspaces w on w.id = p.workspace_id
    left join auth.users u on u.id = w.owner_id
    left join auth.users r on r.id = p.reviewed_by
    where coalesce(p_status, 'all') = 'all' or p.status = p_status
    order by case when p.status = 'pending' then p.created_at end asc, p.created_at desc
    limit least(greatest(coalesce(p_limit, 100), 1), 500);
end $$;

-- ---------- 4e. audit journal (admin-level actions) --------------------------------
create or replace function public.admin_audit(p_limit integer default 100, p_before timestamptz default null) returns table (
  at timestamptz, actor_email text, action text, entity text, entity_id uuid, business_name text, old_data jsonb, new_data jsonb)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return query
    select a.at, u.email::text, a.action, a.entity, a.entity_id, w.business_name, a.old_data - 'receipt_seq', a.new_data - 'receipt_seq'
    from public.audit_log a
    left join auth.users u on u.id = a.actor
    left join public.workspaces w on w.id = a.workspace_id
    where a.entity in ('workspaces','payment_requests','platform_admins','plans','app_settings','payment_methods')
      and (p_before is null or a.at < p_before)
    order by a.at desc
    limit least(greatest(coalesce(p_limit, 100), 1), 300);
end $$;

-- payment number changes are now in the journal too
create or replace function public.admin_set_payment_method(p_code text, p_number text, p_name text, p_active boolean, p_instructions text default '') returns void
language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_active and char_length(btrim(coalesce(p_number, ''))) < 8 then raise exception 'invalid_input'; end if;
  select to_jsonb(m) into v_old from public.payment_methods m where code = p_code;
  if v_old is null then raise exception 'not_found'; end if;
  update public.payment_methods set account_number = btrim(coalesce(p_number, '')), account_name = btrim(coalesce(p_name, '')), active = p_active,
         instructions = left(btrim(coalesce(p_instructions, '')), 500)
   where code = p_code returning to_jsonb(payment_methods) into v_new;
  insert into public.audit_log (actor, action, entity, old_data, new_data) values (auth.uid(), 'METHOD', 'payment_methods', v_old, v_new);
end $$;

-- ---------- privileges ----------------------------------------------------------------
revoke all on function public.admin_update_settings(text, text, integer, boolean, text, text, text), public.admin_update_plan(text, text, integer, integer, integer, boolean, boolean),
  public.admin_set_workspace_message(uuid, text), public.admin_set_note(uuid, text), public.admin_stats(),
  public.admin_workspaces(text, text, text, integer, integer), public.admin_workspace_detail(uuid),
  public.admin_payments(text, integer), public.admin_audit(integer, timestamptz),
  public.admin_set_payment_method(text, text, text, boolean, text) from public, anon;
grant execute on function public.admin_update_settings(text, text, integer, boolean, text, text, text), public.admin_update_plan(text, text, integer, integer, integer, boolean, boolean),
  public.admin_set_workspace_message(uuid, text), public.admin_set_note(uuid, text), public.admin_stats(),
  public.admin_workspaces(text, text, text, integer, integer), public.admin_workspace_detail(uuid),
  public.admin_payments(text, integer), public.admin_audit(integer, timestamptz),
  public.admin_set_payment_method(text, text, text, boolean, text) to authenticated;
