-- MonCash / NatCash (HTG): the transaction ID is no longer asked. The proof photo is enough.
-- When no ID is given, a unique reference "FOTO-XXXXXXXXXX" is stored so the admin list and
-- the unique (method, transaction_ref) rule keep working. Binance / Meru (USD) still need their ID.
-- Same body as 20261203160000_plan_pro.sql otherwise. Safe to run more than once.

create or replace function public.submit_payment(p_plan text, p_months integer, p_method text, p_phone text, p_ref text, p_proof text)
returns public.payment_requests
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id(); v_price int; v_htg int; r public.payment_requests; v_ok boolean; m public.payment_methods; v_rate numeric;
        v_ref text := upper(btrim(coalesce(p_ref, '')));
begin
  if v_ws is null then raise exception 'no_workspace'; end if;
  perform public.rate_limit('pay', 5, v_ws::text);
  if p_plan not in ('basic','pro','plus') or p_months not in (1, 3, 6, 12) then raise exception 'invalid_input'; end if;
  select * into m from public.payment_methods where code = p_method and active;
  if not found then raise exception 'method_unavailable'; end if;
  if m.currency = 'HTG' and char_length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) not between 8 and 15 then raise exception 'invalid_input'; end if;
  if m.currency = 'USD' and char_length(btrim(coalesce(p_phone, ''))) not between 3 and 80 then raise exception 'invalid_input'; end if;
  -- HTG: the ID is optional (photo only); USD: required
  if v_ref = '' and m.currency = 'HTG' then
    v_ref := 'FOTO-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  elsif char_length(v_ref) not between 4 and 40 then raise exception 'invalid_input';
  end if;
  if (select count(*) from public.payment_requests where workspace_id = v_ws and status = 'pending') >= 3 then raise exception 'too_many_pending'; end if;
  if exists (select 1 from public.payment_requests where method = p_method and transaction_ref = v_ref) then raise exception 'duplicate_reference'; end if;
  if p_proof is null or p_proof !~ ('^' || v_ws::text || '/[A-Za-z0-9._-]{4,120}$') then raise exception 'proof_required'; end if;
  if to_regclass('storage.objects') is not null then
    execute 'select exists (select 1 from storage.objects where bucket_id = ''payment-proofs'' and name = $1)' into v_ok using p_proof;
    if not v_ok then raise exception 'proof_required'; end if;
  end if;
  -- the photo is now the proof: one photo = one payment request
  if exists (select 1 from public.payment_requests where proof_path = p_proof) then raise exception 'duplicate_reference'; end if;
  select price_htg into v_price from public.plans where code = p_plan;
  v_htg := public.billing_amount(v_price, p_months);
  if m.currency = 'USD' then
    select usd_rate into v_rate from public.app_settings where id;
    if v_rate is null then raise exception 'rate_missing'; end if;
  end if;
  insert into public.payment_requests (workspace_id, plan, months, amount_htg, method, sender_phone, transaction_ref, proof_path, created_by, currency, amount_usd_cents, usd_rate)
  values (v_ws, p_plan, p_months, v_htg, p_method, btrim(p_phone), v_ref, p_proof, auth.uid(), m.currency,
          case when m.currency = 'USD' then public.usd_cents(v_htg, v_rate) end, case when m.currency = 'USD' then v_rate end)
  returning * into r;
  return r;
end $$;
revoke all on function public.submit_payment(text, integer, text, text, text, text) from public, anon;
grant execute on function public.submit_payment(text, integer, text, text, text, text) to authenticated;

notify pgrst, 'reload schema';
