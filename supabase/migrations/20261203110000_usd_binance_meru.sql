-- =====================================================================
-- Subscription paid in US dollars through Binance Pay or Meru (account-to-account transfers).
-- (run AFTER 20261203100000_payment_repair_agent.sql; safe to run more than once)
--
-- Rule decided by the platform owner (2026-12-03):
--   MonCash / NatCash  -> the price is in gourdes (HTG)
--   Binance / Meru     -> the price is in US dollars (USD), converted from the HTG price at the BRH
--                         reference rate that the admin enters (with its date), rounded to the cent.
-- The server computes and stores both amounts and the rate used, so the payer never chooses the amount.
-- =====================================================================

-- ---------- exchange rate (BRH reference) kept in the app settings ------------
alter table public.app_settings add column if not exists usd_rate      numeric(10,4) check (usd_rate is null or usd_rate between 50 and 1000);
alter table public.app_settings add column if not exists usd_rate_date date;

create or replace function public.admin_set_usd_rate(p_rate numeric, p_date date) returns void
language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_rate is null or p_rate not between 50 and 1000 or p_date is null or p_date > public.haiti_today() then raise exception 'invalid_input'; end if;
  select to_jsonb(s) into v_old from public.app_settings s where id;
  update public.app_settings set usd_rate = round(p_rate, 4), usd_rate_date = p_date, updated_at = now(), updated_by = auth.uid()
   where id returning to_jsonb(app_settings) into v_new;
  insert into public.audit_log (actor, action, entity, old_data, new_data) values (auth.uid(), 'RATE', 'app_settings', v_old, v_new);
end $$;

-- HTG -> USD cents at a given rate, rounded half up (same formula as src/lib/domain/billing.ts usdCents)
create or replace function public.usd_cents(p_htg integer, p_rate numeric) returns integer
language sql immutable as $$ select round(p_htg * 100 / p_rate)::integer $$;

-- ---------- 2 new methods, each with its currency and an optional link ----------
do $$ declare r record; begin
  for r in select c.conname from pg_constraint c
           where c.conrelid = 'public.payment_methods'::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) like '%moncash%' loop
    execute format('alter table public.payment_methods drop constraint %I', r.conname);
  end loop;
end $$;
alter table public.payment_methods add constraint pm_code_ok check (code in ('moncash','natcash','binance','meru'));
alter table public.payment_methods add column if not exists currency text not null default 'HTG';
alter table public.payment_methods add column if not exists pay_link text not null default '';
alter table public.payment_methods drop constraint if exists pm_currency_ok;
alter table public.payment_methods add constraint pm_currency_ok check (currency in ('HTG','USD'));
alter table public.payment_methods drop constraint if exists pm_link_ok;
alter table public.payment_methods add constraint pm_link_ok check (pay_link = '' or (pay_link ~ '^https://[^[:space:]]{4,}$' and char_length(pay_link) <= 300));
alter table public.payment_methods drop constraint if exists pm_kind_ok;
alter table public.payment_methods add constraint pm_kind_ok check (account_kind in ('phone','agent','pay_id','email'));
insert into public.payment_methods (code, label, sort, currency, account_kind) values
  ('binance', 'Binance Pay', 3, 'USD', 'pay_id'), ('meru', 'Meru', 4, 'USD', 'email')
on conflict (code) do update set currency = excluded.currency;
update public.payment_methods set currency = 'HTG' where code in ('moncash','natcash');

-- ---------- requests remember the currency, the dollar amount and the rate used ----------
alter table public.payment_requests add column if not exists currency text not null default 'HTG' check (currency in ('HTG','USD'));
alter table public.payment_requests add column if not exists amount_usd_cents integer check (amount_usd_cents is null or amount_usd_cents > 0);
alter table public.payment_requests add column if not exists usd_rate numeric(10,4);
-- the payer's account: a phone for MonCash / NatCash, a Pay ID or an e-mail for Binance / Meru
do $$ declare r record; begin
  for r in select c.conname from pg_constraint c
           where c.conrelid = 'public.payment_requests'::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) like '%sender_phone%' loop
    execute format('alter table public.payment_requests drop constraint %I', r.conname);
  end loop;
end $$;
alter table public.payment_requests add constraint pay_sender_ok check (char_length(btrim(sender_phone)) between 3 and 80);
alter table public.payment_requests drop constraint if exists pay_usd_ok;
alter table public.payment_requests add constraint pay_usd_ok check ((currency = 'USD') = (amount_usd_cents is not null and usd_rate is not null));

create or replace function public.submit_payment(p_plan text, p_months integer, p_method text, p_phone text, p_ref text, p_proof text)
returns public.payment_requests
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id(); v_price int; v_htg int; r public.payment_requests; v_ok boolean; m public.payment_methods; v_rate numeric;
begin
  if v_ws is null then raise exception 'no_workspace'; end if;
  perform public.rate_limit('pay', 5, v_ws::text);
  if p_plan not in ('basic','plus') or p_months not in (1, 3, 6, 12) then raise exception 'invalid_input'; end if;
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

-- admin: phone (8+ digits) | agent (6 digits + name) | Binance Pay ID (6-12 digits) | Meru e-mail; optional https link
drop function if exists public.admin_set_payment_method(text, text, text, boolean, text, text);
create or replace function public.admin_set_payment_method(p_code text, p_number text, p_name text, p_active boolean,
  p_instructions text default '', p_kind text default 'phone', p_link text default '') returns void
language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb; v_digits text := regexp_replace(coalesce(p_number, ''), '\D', '', 'g'); v_link text := btrim(coalesce(p_link, ''));
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_kind not in ('phone','agent','pay_id','email') then raise exception 'invalid_input'; end if;
  if p_code in ('moncash','natcash') and p_kind not in ('phone','agent') then raise exception 'invalid_input'; end if;
  if p_code = 'binance' and p_kind <> 'pay_id' then raise exception 'invalid_input'; end if;
  if p_code = 'meru' and p_kind <> 'email' then raise exception 'invalid_input'; end if;
  if v_link <> '' and (v_link !~ '^https://[^[:space:]]{4,}$' or char_length(v_link) > 300) then raise exception 'invalid_link'; end if;
  if p_active then
    if p_kind = 'agent' and (v_digits !~ '^\d{6}$' or char_length(btrim(coalesce(p_name, ''))) < 2) then raise exception 'invalid_agent'; end if;
    if p_kind = 'phone' and char_length(v_digits) not between 8 and 11 then raise exception 'invalid_phone'; end if;
    if p_kind = 'pay_id' and (v_digits !~ '^\d{6,12}$' or char_length(btrim(coalesce(p_name, ''))) < 2) then raise exception 'invalid_pay_id'; end if;
    if p_kind = 'email' and (btrim(coalesce(p_number, '')) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(btrim(coalesce(p_name, ''))) < 2) then raise exception 'invalid_email'; end if;
  end if;
  select to_jsonb(m) into v_old from public.payment_methods m where code = p_code;
  if v_old is null then raise exception 'not_found'; end if;
  update public.payment_methods set account_kind = p_kind,
         account_number = case when p_kind in ('agent','pay_id') then v_digits when p_kind = 'email' then lower(btrim(coalesce(p_number, ''))) else btrim(coalesce(p_number, '')) end,
         account_name = btrim(coalesce(p_name, '')), active = p_active, pay_link = v_link,
         instructions = left(btrim(coalesce(p_instructions, '')), 500)
   where code = p_code returning to_jsonb(payment_methods) into v_new;
  insert into public.audit_log (actor, action, entity, old_data, new_data) values (auth.uid(), 'METHOD', 'payment_methods', v_old, v_new);
end $$;

-- admin payments list: + currency, dollar amount, rate
drop function if exists public.admin_payments(text, integer);
create or replace function public.admin_payments(p_status text default 'pending', p_limit integer default 100) returns table (
  id uuid, workspace_id uuid, business_name text, owner_email text, plan text, months integer, amount_htg integer, method text,
  sender_phone text, transaction_ref text, proof_path text, status text, admin_note text, created_at timestamptz,
  reviewed_at timestamptz, reviewer_email text, currency text, amount_usd_cents integer, usd_rate numeric)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return query
    select p.id, p.workspace_id, w.business_name, u.email::text, p.plan, p.months, p.amount_htg, p.method, p.sender_phone,
           p.transaction_ref, p.proof_path, p.status, p.admin_note, p.created_at, p.reviewed_at, r.email::text,
           p.currency, p.amount_usd_cents, p.usd_rate
    from public.payment_requests p
    join public.workspaces w on w.id = p.workspace_id
    left join auth.users u on u.id = w.owner_id
    left join auth.users r on r.id = p.reviewed_by
    where coalesce(p_status, 'all') = 'all' or p.status = p_status
    order by case when p.status = 'pending' then p.created_at end asc, p.created_at desc
    limit least(greatest(coalesce(p_limit, 100), 1), 500);
end $$;

revoke all on function public.usd_cents(integer, numeric) from public, anon;
grant execute on function public.usd_cents(integer, numeric) to authenticated;
revoke all on function public.admin_set_usd_rate(numeric, date), public.submit_payment(text, integer, text, text, text, text),
  public.admin_set_payment_method(text, text, text, boolean, text, text, text), public.admin_payments(text, integer) from public, anon;
grant execute on function public.admin_set_usd_rate(numeric, date), public.submit_payment(text, integer, text, text, text, text),
  public.admin_set_payment_method(text, text, text, boolean, text, text, text), public.admin_payments(text, integer) to authenticated;
