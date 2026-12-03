-- =====================================================================
-- Plans by number of modules (decided 2026-12-03):
--   trial (free) 15 days = every module · Basic 250 HTG = 1 module · Pro 450 HTG = 3 modules (NEW)
--   · Plus 600 HTG = every module + premium client page · Enterprise = on request.
-- A module already in use is never taken away when the plan changes (set_modules keeps it).
-- (run AFTER 20261203150000_epay.sql; safe to run more than once)
-- =====================================================================
do $$ declare r record; begin
  for r in select c.conname, c.conrelid::regclass t from pg_constraint c
           where c.contype = 'c' and c.conrelid in ('public.plans'::regclass, 'public.payment_requests'::regclass)
             and pg_get_constraintdef(c.oid) like '%''basic''%' loop
    execute format('alter table %s drop constraint %I', r.t, r.conname);
  end loop;
end $$;
alter table public.plans add constraint plans_code_ok check (code in ('free','basic','pro','plus'));
alter table public.payment_requests add constraint pay_plan_ok check (plan in ('basic','pro','plus'));
insert into public.plans (code, name, price_htg, max_tikane_month, max_sabotay_month, offline_enabled, participant_links, max_modules)
values ('pro', 'Pro', 450, 4, 4, true, true, 3) on conflict (code) do nothing;

create or replace function public.submit_payment(p_plan text, p_months integer, p_method text, p_phone text, p_ref text, p_proof text)
returns public.payment_requests
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id(); v_price int; v_htg int; r public.payment_requests; v_ok boolean; m public.payment_methods; v_rate numeric;
begin
  if v_ws is null then raise exception 'no_workspace'; end if;
  perform public.rate_limit('pay', 5, v_ws::text);
  if p_plan not in ('basic','pro','plus') or p_months not in (1, 3, 6, 12) then raise exception 'invalid_input'; end if;
  select * into m from public.payment_methods where code = p_method and active;
  if not found then raise exception 'method_unavailable'; end if;
  if m.currency = 'HTG' and char_length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) not between 8 and 15 then raise exception 'invalid_input'; end if;
  if m.currency = 'USD' and char_length(btrim(coalesce(p_phone, ''))) not between 3 and 80 then raise exception 'invalid_input'; end if;
  if char_length(btrim(coalesce(p_ref, ''))) not between 4 and 40 then raise exception 'invalid_input'; end if;
  if (select count(*) from public.payment_requests where workspace_id = v_ws and status = 'pending') >= 3 then raise exception 'too_many_pending'; end if;
  if exists (select 1 from public.payment_requests where method = p_method and transaction_ref = upper(btrim(p_ref))) then raise exception 'duplicate_reference'; end if;
  if p_proof is null or p_proof !~ ('^' || v_ws::text || '/[A-Za-z0-9._-]{4,120}$') then raise exception 'proof_required'; end if;
  if to_regclass('storage.objects') is not null then
    execute 'select exists (select 1 from storage.objects where bucket_id = ''payment-proofs'' and name = $1)' into v_ok using p_proof;
    if not v_ok then raise exception 'proof_required'; end if;
  end if;
  select price_htg into v_price from public.plans where code = p_plan;
  v_htg := public.billing_amount(v_price, p_months);
  if m.currency = 'USD' then
    select usd_rate into v_rate from public.app_settings where id;
    if v_rate is null then raise exception 'rate_missing'; end if;
  end if;
  insert into public.payment_requests (workspace_id, plan, months, amount_htg, method, sender_phone, transaction_ref, proof_path, created_by, currency, amount_usd_cents, usd_rate)
  values (v_ws, p_plan, p_months, v_htg, p_method, btrim(p_phone), upper(btrim(p_ref)), p_proof, auth.uid(), m.currency,
          case when m.currency = 'USD' then public.usd_cents(v_htg, v_rate) end, case when m.currency = 'USD' then v_rate end)
  returning * into r;
  return r;
end $$;

create or replace function public.admin_update_workspace(p_ws uuid, p_plan text, p_expires timestamptz, p_trial_ends timestamptz, p_suspended boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_plan not in ('free','basic','pro','plus') then raise exception 'invalid_input'; end if;
  if p_plan <> 'free' and p_expires is null then raise exception 'invalid_input'; end if;
  update public.workspaces
     set plan = p_plan, plan_expires_at = case when p_plan = 'free' then null else p_expires end,
         trial_ends_at = coalesce(p_trial_ends, trial_ends_at), suspended = coalesce(p_suspended, suspended)
   where id = p_ws;
  if not found then raise exception 'not_found'; end if;
end $$;
