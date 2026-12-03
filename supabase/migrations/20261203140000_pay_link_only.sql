-- =====================================================================
-- Binance Pay and Meru: the platform account can be published as a payment LINK only
-- (Binance: Pay > Receive gives a QR code + Pay ID and a payment link; Meru: payment links),
-- or as a Pay ID / account e-mail, or both. At least one of the two, plus the account name.
-- (run AFTER 20261203130000_mikwo_kredi.sql; safe to run more than once)
-- =====================================================================
create or replace function public.admin_set_payment_method(p_code text, p_number text, p_name text, p_active boolean,
  p_instructions text default '', p_kind text default 'phone', p_link text default '') returns void
language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb; v_digits text := regexp_replace(coalesce(p_number, ''), '\D', '', 'g'); v_link text := btrim(coalesce(p_link, ''));
  v_num text := btrim(coalesce(p_number, '')); v_named boolean := char_length(btrim(coalesce(p_name, ''))) >= 2;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_kind not in ('phone','agent','pay_id','email') then raise exception 'invalid_input'; end if;
  if p_code in ('moncash','natcash') and p_kind not in ('phone','agent') then raise exception 'invalid_input'; end if;
  if p_code = 'binance' and p_kind <> 'pay_id' then raise exception 'invalid_input'; end if;
  if p_code = 'meru' and p_kind <> 'email' then raise exception 'invalid_input'; end if;
  if v_link <> '' and (v_link !~ '^https://[^[:space:]]{4,}$' or char_length(v_link) > 300) then raise exception 'invalid_link'; end if;
  if p_active then
    if p_kind = 'agent' and (v_digits !~ '^\d{6}$' or not v_named) then raise exception 'invalid_agent'; end if;
    if p_kind = 'phone' and char_length(v_digits) not between 8 and 11 then raise exception 'invalid_phone'; end if;
    -- Binance: a Pay ID (6-12 digits) and/or a payment link
    if p_kind = 'pay_id' and (not v_named or (v_num = '' and v_link = '') or (v_num <> '' and v_digits !~ '^\d{6,12}$')) then raise exception 'invalid_pay_id'; end if;
    -- Meru: an account e-mail and/or a payment link
    if p_kind = 'email' and (not v_named or (v_num = '' and v_link = '') or (v_num <> '' and v_num !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')) then raise exception 'invalid_email'; end if;
  end if;
  select to_jsonb(m) into v_old from public.payment_methods m where code = p_code;
  if v_old is null then raise exception 'not_found'; end if;
  update public.payment_methods set account_kind = p_kind,
         account_number = case when p_kind in ('agent','pay_id') then v_digits when p_kind = 'email' then lower(v_num) else v_num end,
         account_name = btrim(coalesce(p_name, '')), active = p_active, pay_link = v_link,
         instructions = left(btrim(coalesce(p_instructions, '')), 500)
   where code = p_code returning to_jsonb(payment_methods) into v_new;
  insert into public.audit_log (actor, action, entity, old_data, new_data) values (auth.uid(), 'METHOD', 'payment_methods', v_old, v_new);
end $$;
revoke all on function public.admin_set_payment_method(text, text, text, boolean, text, text, text) from public, anon;
grant execute on function public.admin_set_payment_method(text, text, text, boolean, text, text, text) to authenticated;
