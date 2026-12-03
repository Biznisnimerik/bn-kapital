-- =====================================================================
-- Subscription payments: repair + agent accounts + multi-month discount
-- (run AFTER 20261203090000_modules_solidarity.sql; safe to run more than once)
--
-- Why: the production database received an EARLIER version of 20261202091000_fees_payments.sql
-- (payment_methods was missing columns). This file re-states the whole payment path so the
-- database matches the app, whatever was applied before:
--   table columns, storage bucket + its 2 policies, submit_payment, admin_review_payment,
--   admin_set_payment_method.
-- New:
--   * a method is paid either to a PHONE number (8 digits) or to an AGENT account (6-digit agent code);
--     an agent account must carry its account name (shown big and legible to the payer)
--   * paying several months at once: 3 months -5 %, 6 months -10 %, 12 months = 10 months
--     (same formula in src/lib/domain/billing.ts)
-- =====================================================================

-- ---------- tables (columns that an older version may lack) ----------------
alter table public.payment_methods add column if not exists account_number text not null default '';
alter table public.payment_methods add column if not exists account_name   text not null default '';
alter table public.payment_methods add column if not exists instructions   text not null default '';
alter table public.payment_methods add column if not exists active         boolean not null default false;
alter table public.payment_methods add column if not exists sort           integer not null default 0;
alter table public.payment_methods add column if not exists account_kind   text not null default 'phone';
alter table public.payment_methods drop constraint if exists pm_kind_ok;
alter table public.payment_methods add constraint pm_kind_ok check (account_kind in ('phone','agent'));
update public.payment_methods set sort = case code when 'moncash' then 1 when 'natcash' then 2 else sort end where sort = 0;

alter table public.payment_requests add column if not exists sender_phone text not null default '';
alter table public.payment_requests add column if not exists proof_path   text not null default '';
alter table public.payment_requests add column if not exists admin_note   text;
alter table public.payment_requests add column if not exists reviewed_by  uuid;
alter table public.payment_requests add column if not exists reviewed_at  timestamptz;

alter table public.payment_methods  enable row level security;
alter table public.payment_requests enable row level security;
drop policy if exists pm_read  on public.payment_methods;
drop policy if exists pay_read on public.payment_requests;
create policy pm_read  on public.payment_methods  for select to authenticated using (active or (select public.is_platform_admin()));
create policy pay_read on public.payment_requests for select to authenticated
  using (workspace_id = (select public.my_workspace_id()) or (select public.is_platform_admin()));
revoke all on public.payment_methods, public.payment_requests from anon, authenticated;
grant select on public.payment_methods, public.payment_requests to authenticated;

-- ---------- price for N months (integer HTG, rounded to the gourde) ----------
create or replace function public.billing_amount(p_price integer, p_months integer) returns integer
language sql immutable as $$
  select case p_months
           when 1  then p_price
           when 3  then (p_price * 3 * 95 + 50) / 100
           when 6  then (p_price * 6 * 90 + 50) / 100
           when 12 then p_price * 10
         end $$;

-- ---------- a business declares its payment ----------------------------------
create or replace function public.submit_payment(p_plan text, p_months integer, p_method text, p_phone text, p_ref text, p_proof text)
returns public.payment_requests
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id(); v_price int; r public.payment_requests; v_ok boolean;
begin
  if v_ws is null then raise exception 'no_workspace'; end if;
  perform public.rate_limit('pay', 5, v_ws::text);
  if p_plan not in ('basic','plus') or p_months not in (1, 3, 6, 12) then raise exception 'invalid_input'; end if;
  if not exists (select 1 from public.payment_methods where code = p_method and active) then raise exception 'method_unavailable'; end if;
  if char_length(btrim(coalesce(p_phone, ''))) not between 8 and 20 then raise exception 'invalid_input'; end if;
  if (select count(*) from public.payment_requests where workspace_id = v_ws and status = 'pending') >= 3 then raise exception 'too_many_pending'; end if;
  if exists (select 1 from public.payment_requests where method = p_method and transaction_ref = upper(btrim(p_ref))) then raise exception 'duplicate_reference'; end if;
  -- the proof photo must be one this business uploaded into its own private folder
  if p_proof is null or p_proof !~ ('^' || v_ws::text || '/[A-Za-z0-9._-]{4,120}$') then raise exception 'proof_required'; end if;
  if to_regclass('storage.objects') is not null then
    execute 'select exists (select 1 from storage.objects where bucket_id = ''payment-proofs'' and name = $1)' into v_ok using p_proof;
    if not v_ok then raise exception 'proof_required'; end if;
  end if;
  select price_htg into v_price from public.plans where code = p_plan;
  insert into public.payment_requests (workspace_id, plan, months, amount_htg, method, sender_phone, transaction_ref, proof_path, created_by)
  values (v_ws, p_plan, p_months, public.billing_amount(v_price, p_months), p_method, btrim(p_phone), upper(btrim(p_ref)), p_proof, auth.uid())
  returning * into r;
  return r;
end $$;

-- ---------- admin approves / refuses (unchanged rules, re-stated) -------------
create or replace function public.admin_review_payment(p_id uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r public.payment_requests; w public.workspaces; v_from timestamptz;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  select * into r from public.payment_requests where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if r.status <> 'pending' then raise exception 'already_reviewed'; end if;
  if not p_approve and char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'reason_required'; end if;
  update public.payment_requests set status = case when p_approve then 'approved' else 'rejected' end,
         admin_note = nullif(left(btrim(coalesce(p_note, '')), 200), ''), reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_id;
  if p_approve then
    select * into w from public.workspaces where id = r.workspace_id for update;
    if w.plan <> 'free' and w.plan <> r.plan and w.plan_expires_at > now()
       and (select price_htg from public.plans where code = w.plan) > (select price_htg from public.plans where code = r.plan) then
      -- paid a LOWER plan while a higher one is still running: keep the higher plan, add the same value in days
      update public.workspaces set plan_expires_at = w.plan_expires_at + make_interval(days => (r.amount_htg * 30)
             / (select price_htg from public.plans where code = w.plan)) where id = r.workspace_id;
    else
      v_from := case when w.plan = r.plan and w.plan_expires_at > now() then w.plan_expires_at
                     when w.plan <> 'free' and w.plan_expires_at > now() then now() + make_interval(secs =>
                          extract(epoch from (w.plan_expires_at - now())) * (select price_htg from public.plans where code = w.plan)
                          / (select price_htg from public.plans where code = r.plan))
                     else now() end;
      update public.workspaces set plan = r.plan, plan_expires_at = v_from + make_interval(months => r.months) where id = r.workspace_id;
    end if;
  end if;
end $$;

-- ---------- admin publishes a number: phone (8 digits) or agent code (6 digits) ----------
drop function if exists public.admin_set_payment_method(text, text, text, boolean, text);
create or replace function public.admin_set_payment_method(p_code text, p_number text, p_name text, p_active boolean,
  p_instructions text default '', p_kind text default 'phone') returns void
language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb; v_digits text := regexp_replace(coalesce(p_number, ''), '\D', '', 'g');
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_kind not in ('phone','agent') then raise exception 'invalid_input'; end if;
  if p_active then
    if p_kind = 'agent' and (v_digits !~ '^\d{6}$' or char_length(btrim(coalesce(p_name, ''))) < 2) then raise exception 'invalid_agent'; end if;
    if p_kind = 'phone' and char_length(v_digits) not between 8 and 11 then raise exception 'invalid_phone'; end if;
  end if;
  select to_jsonb(m) into v_old from public.payment_methods m where code = p_code;
  if v_old is null then raise exception 'not_found'; end if;
  update public.payment_methods set account_kind = p_kind,
         account_number = case when p_kind = 'agent' then v_digits else btrim(coalesce(p_number, '')) end,
         account_name = btrim(coalesce(p_name, '')), active = p_active,
         instructions = left(btrim(coalesce(p_instructions, '')), 500)
   where code = p_code returning to_jsonb(payment_methods) into v_new;
  insert into public.audit_log (actor, action, entity, old_data, new_data) values (auth.uid(), 'METHOD', 'payment_methods', v_old, v_new);
end $$;

revoke all on function public.billing_amount(integer, integer) from public, anon;
grant execute on function public.billing_amount(integer, integer) to authenticated;
revoke all on function public.submit_payment(text, integer, text, text, text, text), public.admin_review_payment(uuid, boolean, text),
  public.admin_set_payment_method(text, text, text, boolean, text, text) from public, anon;
grant execute on function public.submit_payment(text, integer, text, text, text, text), public.admin_review_payment(uuid, boolean, text),
  public.admin_set_payment_method(text, text, text, boolean, text, text) to authenticated;

-- ---------- private storage for the proof photos (bucket + 2 policies, re-created) ----------
-- path = <workspace id>/<random>.jpg : a business writes and reads only its own folder; the platform admin reads all.
do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('payment-proofs', 'payment-proofs', false, 3145728, array['image/jpeg','image/png','image/webp'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
    execute 'drop policy if exists pay_proof_insert on storage.objects';
    execute 'drop policy if exists pay_proof_read on storage.objects';
    execute $p$create policy pay_proof_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'payment-proofs' and (storage.foldername(name))[1] = (select public.my_workspace_id())::text)$p$;
    execute $p$create policy pay_proof_read on storage.objects for select to authenticated
      using (bucket_id = 'payment-proofs' and ((storage.foldername(name))[1] = (select public.my_workspace_id())::text or (select public.is_platform_admin())))$p$;
  end if;
end $$;

-- check after running (should list both methods, the bucket and 2 policies):
-- select code, account_kind, account_number, account_name, active from public.payment_methods order by sort;
-- select id, public from storage.buckets where id = 'payment-proofs';
-- select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'pay_proof%';
