-- =====================================================================
-- Business profile on receipts + participant address
-- (run AFTER 20261202091000_fees_payments.sql)
--  * the organizer's phone and location (optional) print in the receipt header
--  * participants can have an address
-- =====================================================================
alter table public.workspaces
  add column if not exists phone   text check (char_length(phone) <= 20),
  add column if not exists address text check (char_length(address) <= 160);

alter table public.clients
  add column if not exists address text check (char_length(address) <= 160);

-- the owner may edit the public profile fields only (plan, dates and counters stay server-controlled)
grant update (business_name, phone, address) on public.workspaces to authenticated;

create trigger audit_ws_profile after update of phone, address on public.workspaces
  for each row execute function public.audit_row();

-- create_workspace now also takes the phone and location (both optional)
drop function if exists public.create_workspace(text);
create or replace function public.create_workspace(p_business_name text, p_phone text default null, p_address text default null)
returns public.workspaces
language plpgsql security definer set search_path = public as $$
declare w public.workspaces;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  insert into public.workspaces (owner_id, business_name, phone, address)
  values (auth.uid(), btrim(p_business_name), nullif(btrim(coalesce(p_phone, '')), ''), nullif(btrim(coalesce(p_address, '')), ''))
  returning * into w;
  return w;
end $$;
revoke all on function public.create_workspace(text, text, text) from public, anon;
grant execute on function public.create_workspace(text, text, text) to authenticated;

-- receipt check shows who issued it, with the business phone (helps a participant reach the organizer)
create or replace function public.verify_receipt(p_receipt_no text, p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  perform public.rate_limit('verify-ip', 120);
  perform public.rate_limit('verify-no', 10, upper(btrim(coalesce(p_receipt_no, ''))));
  select jsonb_build_object('valid', true, 'business', w.business_name, 'business_phone', w.phone, 'receipt_no', t.receipt_no,
         'at', t.occurred_at, 'type', t.type, 'amount_cents', t.amount_cents, 'fee_cents', t.fee_cents, 'currency', t.currency,
         'client', split_part(c.name, ' ', 1),
         'reversed', exists (select 1 from public.transactions x where x.reverses_id = t.id))
  into r
  from public.transactions t
  join public.workspaces w on w.id = t.workspace_id
  join public.clients c on c.id = t.client_id
  where t.receipt_no = upper(btrim(p_receipt_no)) and t.verify_code = upper(btrim(p_code)) limit 1;
  return coalesce(r, jsonb_build_object('valid', false));
end $$;
revoke all on function public.verify_receipt(text, text) from public;
grant execute on function public.verify_receipt(text, text) to anon, authenticated;

-- =====================================================================
-- Platform admin: full control (every function re-checks is_platform_admin and is audited)
-- =====================================================================
alter table public.workspaces add column if not exists suspended boolean not null default false;

-- a suspended business becomes read-only, whatever its plan
create or replace function public.ws_is_writable(p_ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select not w.suspended and case when w.plan = 'free' then now() < w.trial_ends_at
                else now() < coalesce(w.plan_expires_at, '-infinity'::timestamptz) + interval '7 days' end
    from public.workspaces w where w.id = p_ws), false) $$;

create trigger audit_ws_admin after update of suspended on public.workspaces
  for each row execute function public.audit_row();

-- plan, expiry, trial end and suspension of one business
create or replace function public.admin_update_workspace(p_ws uuid, p_plan text, p_expires timestamptz, p_trial_ends timestamptz, p_suspended boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_plan not in ('free','basic','plus') then raise exception 'invalid_input'; end if;
  if p_plan <> 'free' and p_expires is null then raise exception 'invalid_input'; end if;
  update public.workspaces
     set plan = p_plan, plan_expires_at = case when p_plan = 'free' then null else p_expires end,
         trial_ends_at = coalesce(p_trial_ends, trial_ends_at), suspended = coalesce(p_suspended, suspended)
   where id = p_ws;
  if not found then raise exception 'not_found'; end if;
end $$;

-- businesses with owner contact (e-mail from auth) for support
drop function if exists public.admin_workspaces(text);
create or replace function public.admin_workspaces(p_search text default '') returns table (
  id uuid, business_name text, phone text, address text, owner_email text, plan text, trial_ends_at timestamptz,
  plan_expires_at timestamptz, suspended boolean, created_at timestamptz, clients bigint, transactions bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return query
    select w.id, w.business_name, w.phone, w.address, u.email::text, w.plan, w.trial_ends_at, w.plan_expires_at, w.suspended, w.created_at,
           (select count(*) from public.clients c where c.workspace_id = w.id),
           (select count(*) from public.transactions t where t.workspace_id = w.id)
    from public.workspaces w left join auth.users u on u.id = w.owner_id
    where coalesce(p_search, '') = '' or w.business_name ilike '%' || p_search || '%'
       or u.email::text ilike '%' || p_search || '%' or w.phone ilike '%' || p_search || '%'
    order by w.created_at desc limit 300;
end $$;

-- dashboard numbers for the platform
create or replace function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'businesses', (select count(*) from public.workspaces),
    'by_plan', (select coalesce(jsonb_object_agg(plan, n), '{}'::jsonb) from (select plan, count(*) n from public.workspaces group by plan) x),
    'suspended', (select count(*) from public.workspaces where suspended),
    'active_paid', (select count(*) from public.workspaces where plan <> 'free' and plan_expires_at > now()),
    'trial_running', (select count(*) from public.workspaces where plan = 'free' and trial_ends_at > now()),
    'pending_payments', (select count(*) from public.payment_requests where status = 'pending'),
    'revenue_month_htg', (select coalesce(sum(amount_htg), 0) from public.payment_requests
                           where status = 'approved' and public.haiti_month(reviewed_at) = public.haiti_month(now())),
    'revenue_total_htg', (select coalesce(sum(amount_htg), 0) from public.payment_requests where status = 'approved'),
    'new_this_month', (select count(*) from public.workspaces where public.haiti_month(created_at) = public.haiti_month(now()))
  );
end $$;

-- admins: list, add by e-mail (the person must have an account), remove (never the last one)
create or replace function public.admin_list_admins() returns table (user_id uuid, email text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return query select a.user_id, u.email::text from public.platform_admins a left join auth.users u on u.id = a.user_id order by 2;
end $$;

create or replace function public.admin_add_admin(p_email text) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  select u.id into v from auth.users u where lower(u.email::text) = lower(btrim(p_email)) limit 1;
  if v is null then raise exception 'not_found'; end if;
  insert into public.platform_admins (user_id) values (v) on conflict do nothing;
  insert into public.audit_log (actor, action, entity, entity_id) values (auth.uid(), 'ADMIN_ADD', 'platform_admins', v);
end $$;

create or replace function public.admin_remove_admin(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if (select count(*) from public.platform_admins) <= 1 then raise exception 'last_admin'; end if;
  delete from public.platform_admins where user_id = p_user;
  insert into public.audit_log (actor, action, entity, entity_id) values (auth.uid(), 'ADMIN_REMOVE', 'platform_admins', p_user);
end $$;

revoke all on function public.admin_update_workspace(uuid, text, timestamptz, timestamptz, boolean), public.admin_workspaces(text),
  public.admin_overview(), public.admin_list_admins(), public.admin_add_admin(text), public.admin_remove_admin(uuid) from public, anon;
grant execute on function public.admin_update_workspace(uuid, text, timestamptz, timestamptz, boolean), public.admin_workspaces(text),
  public.admin_overview(), public.admin_list_admins(), public.admin_add_admin(text), public.admin_remove_admin(uuid) to authenticated;
