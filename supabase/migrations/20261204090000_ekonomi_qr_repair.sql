-- =====================================================================
-- 1. Module menu rules (decided 2026-12-04) + repair of the proof-photo storage (in case the live database holds an older copy):
--      * a module that already holds data can never be removed or swapped (the business's records stay reachable)
--      * adding modules follows the plan: Free trial = 2 modules, Basic = 1, Pro = 3, Plus = all
--      * Free trial (15 days): ONE item of each chosen module (1 Ti Kanè, 1 Sabotay, 1 fund, 1 loan, 1 Epay account, 1 goal)
-- 2. Binance Pay / Meru: the platform account can be published as a QR CODE image (public bucket pay-qr),
--    and the account holder's name is no longer required (it is not shown to businesses).
-- 3. Kès Ekonomi: goal savings ("ekonomi pou yon objektif": lekòl, kay, machandiz...).
--    Built on the Epay accounts (same ledger, statement, receipts, monthly interest, reversal rules):
--      * kind = 'goal', a goal name, a target amount, an optional target date, an optional planned contribution
--      * locked (optional): no withdrawal before the target amount OR the target date is reached;
--        the business can unlock early only online, with a written reason (kept, audited) — the money stays the client's
--      * numbers EK-000001 from the server
-- (run AFTER 20261203160000_plan_pro.sql)
-- =====================================================================

-- ---------- 1. module menu ----------
create or replace function public.available_modules() returns text[]
language sql immutable as $$ select array['tikane','sabotay','solidarite','kredi','epay','ekonomi'] $$;

update public.plans set max_modules = 2 where code = 'free' and max_modules = 6;   -- an admin-edited value is kept

-- does this business already hold data in this module?
-- (plpgsql: the goal columns of sav_accounts are added further down in this file)
create or replace function public.ws_module_used(p_ws uuid, p_module text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return case p_module
    when 'tikane'     then exists (select 1 from public.tikane_sessions where workspace_id = p_ws)
    when 'sabotay'    then exists (select 1 from public.sabotay_groups  where workspace_id = p_ws)
    when 'solidarite' then exists (select 1 from public.sol_funds       where workspace_id = p_ws)
    when 'kredi'      then exists (select 1 from public.loans           where workspace_id = p_ws)
    when 'epay'       then exists (select 1 from public.sav_accounts    where workspace_id = p_ws and coalesce(kind, 'epay') = 'epay')
    when 'ekonomi'    then exists (select 1 from public.sav_accounts    where workspace_id = p_ws and kind = 'goal')
    else false end;
end $$;
-- the modules of my business that hold data (the app shows them locked)
create or replace function public.my_used_modules() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(m order by m), '{}') from unnest(public.available_modules()) m
   where public.my_workspace_id() is not null and public.ws_module_used(public.my_workspace_id(), m) $$;

create or replace function public.set_modules(p_modules text[]) returns public.workspaces
language plpgsql security definer set search_path = public as $$
declare w public.workspaces; v_max int; v_new text[];
begin
  select * into w from public.workspaces where owner_id = auth.uid() for update;
  if not found then raise exception 'no_workspace'; end if;
  perform public.rate_limit('modules', 20, w.id::text);
  select array_agg(distinct m order by m) into v_new from unnest(coalesce(p_modules, '{}')) m;
  if v_new is null or not (v_new <@ public.available_modules()) then raise exception 'invalid_input'; end if;
  -- a module that holds data stays on
  if exists (select 1 from unnest(coalesce(w.modules, '{}')) m where not (m = any (v_new)) and public.ws_module_used(w.id, m)) then raise exception 'module_has_data'; end if;
  -- the plan limit (Free trial 2, Basic 1, Pro 3, Plus 6). Keeping modules already on is always allowed (no forced removal after a downgrade).
  select max_modules into v_max from public.plans where code = w.plan;
  v_max := coalesce(v_max, 6);
  if cardinality(v_new) > v_max and not (v_new <@ coalesce(w.modules, '{}')) then raise exception 'modules_limit'; end if;
  update public.workspaces set modules = v_new where id = w.id returning * into w;
  return w;
end $$;
revoke all on function public.set_modules(text[]) from public, anon;
grant execute on function public.set_modules(text[]) to authenticated;
revoke all on function public.ws_module_used(uuid, text) from public, anon, authenticated;
revoke all on function public.my_used_modules() from public, anon;
grant execute on function public.my_used_modules() to authenticated;

-- Free trial: one item of each module (a replay of the same row, offline sync, is not counted twice)
create or replace function public.trial_one_each() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_plan text; v_dup boolean;
begin
  select plan into v_plan from public.workspaces where id = new.workspace_id;
  if v_plan is distinct from 'free' then return new; end if;
  execute format('select exists (select 1 from public.%I where workspace_id = $1 and id <> $2%s)', tg_table_name,
                 case when tg_table_name = 'sav_accounts' then ' and coalesce(kind, ''epay'') = coalesce($3, ''epay'')' else '' end)
    into v_dup using new.workspace_id, new.id, case when tg_table_name = 'sav_accounts' then to_jsonb(new)->>'kind' end;
  if v_dup then raise exception 'trial_one_each'; end if;
  return new;
end $$;
revoke all on function public.trial_one_each() from public, anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['tikane_sessions','sabotay_groups','sol_funds','loans','sav_accounts'] loop
    execute format('drop trigger if exists b_trial_one_each on public.%I', t);
    execute format('create trigger b_trial_one_each before insert on public.%I for each row execute function public.trial_one_each()', t);
  end loop;
end $$;
grant execute on function public.my_ws_has_module(text) to authenticated;

-- ---------- 1b. proof photos (private bucket, a business writes / reads only its own folder) ----------
do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('payment-proofs', 'payment-proofs', false, 5242880, array['image/jpeg','image/png','image/webp'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
    execute 'drop policy if exists pay_proof_insert on storage.objects';
    execute 'drop policy if exists pay_proof_read on storage.objects';
    execute $p$create policy pay_proof_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'payment-proofs' and (storage.foldername(name))[1] = (select public.my_workspace_id())::text)$p$;
    execute $p$create policy pay_proof_read on storage.objects for select to authenticated
      using (bucket_id = 'payment-proofs' and ((storage.foldername(name))[1] = (select public.my_workspace_id())::text or (select public.is_platform_admin())))$p$;
  end if;
end $$;
grant execute on function public.submit_payment(text, integer, text, text, text, text) to authenticated;

-- ---------- 2. QR code of the Binance / Meru account ----------
alter table public.payment_methods add column if not exists qr_path text not null default '';
alter table public.payment_methods drop constraint if exists pm_qr_ok;
alter table public.payment_methods add constraint pm_qr_ok check (qr_path = '' or qr_path ~ '^(binance|meru)/[A-Za-z0-9._-]{4,80}$');

do $$ begin
  if to_regclass('storage.buckets') is not null then
    -- public: the QR code is meant to be scanned by every paying business (it holds no secret)
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('pay-qr', 'pay-qr', true, 1048576, array['image/png','image/jpeg','image/webp'])
    on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
    execute 'drop policy if exists pay_qr_admin_insert on storage.objects';
    execute 'drop policy if exists pay_qr_admin_update on storage.objects';
    execute 'drop policy if exists pay_qr_admin_delete on storage.objects';
    execute 'drop policy if exists pay_qr_admin_read on storage.objects';
    execute $p$create policy pay_qr_admin_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'pay-qr' and (select public.is_platform_admin()))$p$;
    execute $p$create policy pay_qr_admin_update on storage.objects for update to authenticated
      using (bucket_id = 'pay-qr' and (select public.is_platform_admin()))$p$;
    execute $p$create policy pay_qr_admin_delete on storage.objects for delete to authenticated
      using (bucket_id = 'pay-qr' and (select public.is_platform_admin()))$p$;
    execute $p$create policy pay_qr_admin_read on storage.objects for select to authenticated
      using (bucket_id = 'pay-qr' and (select public.is_platform_admin()))$p$;
  end if;
end $$;

create or replace function public.admin_set_payment_qr(p_code text, p_path text) returns void
language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb; v_path text := btrim(coalesce(p_path, ''));
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_code not in ('binance','meru') then raise exception 'invalid_input'; end if;
  if v_path <> '' and v_path !~ ('^' || p_code || '/[A-Za-z0-9._-]{4,80}$') then raise exception 'invalid_input'; end if;
  select to_jsonb(m) into v_old from public.payment_methods m where code = p_code;
  if v_old is null then raise exception 'not_found'; end if;
  -- an active method must keep a way to pay
  if v_path = '' and (v_old->>'active')::boolean and coalesce(v_old->>'account_number', '') = '' and coalesce(v_old->>'pay_link', '') = '' then raise exception 'invalid_pay_id'; end if;
  update public.payment_methods set qr_path = v_path where code = p_code returning to_jsonb(payment_methods) into v_new;
  insert into public.audit_log (actor, action, entity, old_data, new_data) values (auth.uid(), 'METHOD', 'payment_methods', v_old, v_new);
end $$;
revoke all on function public.admin_set_payment_qr(text, text) from public, anon;
grant execute on function public.admin_set_payment_qr(text, text) to authenticated;

-- Binance / Meru: a Pay ID / e-mail, a payment link or a QR code (at least one); the holder's name is optional (never shown)
create or replace function public.admin_set_payment_method(p_code text, p_number text, p_name text, p_active boolean,
  p_instructions text default '', p_kind text default 'phone', p_link text default '') returns void
language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb; v_digits text := regexp_replace(coalesce(p_number, ''), '\D', '', 'g'); v_link text := btrim(coalesce(p_link, ''));
  v_num text := btrim(coalesce(p_number, '')); v_named boolean := char_length(btrim(coalesce(p_name, ''))) >= 2; v_qr boolean;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_kind not in ('phone','agent','pay_id','email') then raise exception 'invalid_input'; end if;
  if p_code in ('moncash','natcash') and p_kind not in ('phone','agent') then raise exception 'invalid_input'; end if;
  if p_code = 'binance' and p_kind <> 'pay_id' then raise exception 'invalid_input'; end if;
  if p_code = 'meru' and p_kind <> 'email' then raise exception 'invalid_input'; end if;
  if v_link <> '' and (v_link !~ '^https://[^[:space:]]{4,}$' or char_length(v_link) > 300) then raise exception 'invalid_link'; end if;
  select to_jsonb(m) into v_old from public.payment_methods m where code = p_code;
  if v_old is null then raise exception 'not_found'; end if;
  v_qr := coalesce(v_old->>'qr_path', '') <> '';
  if p_active then
    if p_kind = 'agent' and (v_digits !~ '^\d{6}$' or not v_named) then raise exception 'invalid_agent'; end if;
    if p_kind = 'phone' and char_length(v_digits) not between 8 and 11 then raise exception 'invalid_phone'; end if;
    if p_kind = 'pay_id' and ((v_num = '' and v_link = '' and not v_qr) or (v_num <> '' and v_digits !~ '^\d{6,12}$')) then raise exception 'invalid_pay_id'; end if;
    if p_kind = 'email' and ((v_num = '' and v_link = '' and not v_qr) or (v_num <> '' and v_num !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')) then raise exception 'invalid_email'; end if;
  end if;
  update public.payment_methods set account_kind = p_kind,
         account_number = case when p_kind in ('agent','pay_id') then v_digits when p_kind = 'email' then lower(v_num) else v_num end,
         account_name = btrim(coalesce(p_name, '')), active = p_active, pay_link = v_link,
         instructions = left(btrim(coalesce(p_instructions, '')), 500)
   where code = p_code returning to_jsonb(payment_methods) into v_new;
  insert into public.audit_log (actor, action, entity, old_data, new_data) values (auth.uid(), 'METHOD', 'payment_methods', v_old, v_new);
end $$;
revoke all on function public.admin_set_payment_method(text, text, text, boolean, text, text, text) from public, anon;
grant execute on function public.admin_set_payment_method(text, text, text, boolean, text, text, text) to authenticated;

-- businesses read the methods WITHOUT the holder's name of the dollar accounts (column privileges + a view would break
-- older app versions; the app simply never displays it for Binance / Meru, and the admin may leave it empty).

-- ---------- 3. Kès Ekonomi (goal savings) ----------
alter table public.workspaces add column if not exists eko_seq bigint not null default 0;
alter table public.sav_accounts add column if not exists kind         text not null default 'epay';
alter table public.sav_accounts add column if not exists goal_name    text not null default '';
alter table public.sav_accounts add column if not exists target_cents bigint;
alter table public.sav_accounts add column if not exists target_date  date;
alter table public.sav_accounts add column if not exists plan_freq    text;
alter table public.sav_accounts add column if not exists plan_cents   bigint;
alter table public.sav_accounts add column if not exists locked       boolean not null default false;
alter table public.sav_accounts add column if not exists unlocked_at  timestamptz;
alter table public.sav_accounts add column if not exists unlock_note  text;
alter table public.sav_accounts drop constraint if exists sav_kind_ok;
alter table public.sav_accounts add constraint sav_kind_ok check (kind in ('epay','goal'));
alter table public.sav_accounts drop constraint if exists sav_goal_ok;
alter table public.sav_accounts add constraint sav_goal_ok check (
  (kind = 'epay' and target_cents is null and target_date is null and plan_freq is null and plan_cents is null and not locked)
  or (kind = 'goal' and char_length(btrim(goal_name)) between 2 and 60 and target_cents > 0 and target_cents <= 100000000000
      and (plan_freq is null) = (plan_cents is null) and (plan_freq is null or plan_freq in ('daily','weekly','monthly'))
      and (plan_cents is null or plan_cents > 0)
      and (not locked or target_date is not null)));
alter table public.sav_accounts drop constraint if exists sav_unlock_ok;
alter table public.sav_accounts add constraint sav_unlock_ok check (unlock_note is null or char_length(unlock_note) between 5 and 300);
create index if not exists sav_acc_kind on public.sav_accounts (workspace_id, kind);

-- open a goal account (online, the number comes from the server)
create or replace function public.eko_open(p_id uuid, p_client uuid, p_currency text, p_goal_name text, p_target bigint, p_target_date date,
  p_plan_freq text, p_plan_cents bigint, p_locked boolean, p_rate_bp integer, p_min_interest bigint, p_note text default '')
returns public.sav_accounts
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.sav_ws(); c public.clients; a public.sav_accounts; v_n bigint;
begin
  if not public.my_ws_has_module('ekonomi') then raise exception 'module_off'; end if;
  perform public.rate_limit('eko-open', 60, v_ws::text);
  select * into a from public.sav_accounts where id = p_id and workspace_id = v_ws;
  if found then return a; end if;
  select * into c from public.clients where id = p_client and workspace_id = v_ws;
  if not found then raise exception 'client_not_found'; end if;
  if c.status <> 'active' then raise exception 'client_suspended'; end if;
  if p_currency not in ('HTG','USD') or p_rate_bp is null or p_rate_bp not between 0 and 2000 or p_min_interest is null or p_min_interest < 0
     or char_length(btrim(coalesce(p_goal_name, ''))) not between 2 and 60 or p_target is null or p_target <= 0 or p_target > 100000000000
     or (p_plan_freq is null) <> (p_plan_cents is null) or (p_plan_freq is not null and p_plan_freq not in ('daily','weekly','monthly'))
     or (p_plan_cents is not null and p_plan_cents <= 0) then raise exception 'invalid_input'; end if;
  if p_target_date is not null and (p_target_date <= public.haiti_today() or p_target_date > public.haiti_today() + 3660) then raise exception 'invalid_date'; end if;
  if coalesce(p_locked, false) and p_target_date is null then raise exception 'invalid_date'; end if;
  update public.workspaces set eko_seq = eko_seq + 1 where id = v_ws returning eko_seq into v_n;
  insert into public.sav_accounts (id, workspace_id, client_id, account_no, currency, rate_bp, min_interest_cents, note, created_by,
      kind, goal_name, target_cents, target_date, plan_freq, plan_cents, locked)
  values (p_id, v_ws, c.id, 'EK-' || lpad(v_n::text, 6, '0'), p_currency, p_rate_bp, p_min_interest, btrim(coalesce(p_note, '')), auth.uid(),
      'goal', btrim(p_goal_name), p_target, p_target_date, p_plan_freq, p_plan_cents, coalesce(p_locked, false))
  returning * into a;
  return a;
end $$;

-- early unlock of a locked goal: online, with a written reason (the client's money is never held hostage)
create or replace function public.eko_unlock(p_account uuid, p_note text) returns public.sav_accounts
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.sav_ws(); a public.sav_accounts;
begin
  select * into a from public.sav_accounts where id = p_account and workspace_id = v_ws for update;
  if not found or a.kind <> 'goal' then raise exception 'not_found'; end if;
  if a.status <> 'active' then raise exception 'account_closed'; end if;
  if not a.locked then return a; end if;
  if char_length(btrim(coalesce(p_note, ''))) not between 5 and 300 then raise exception 'reason_required'; end if;
  update public.sav_accounts set locked = false, unlocked_at = now(), unlock_note = btrim(p_note) where id = a.id returning * into a;
  return a;
end $$;

-- is the goal still locked (target amount not reached AND target date not reached)?
create or replace function public.eko_is_locked(a public.sav_accounts) returns boolean
language sql stable security definer set search_path = public as $$
  select a.kind = 'goal' and a.locked and public.sav_balance(a.id) < a.target_cents
     and (a.target_date is null or public.haiti_today() < a.target_date) $$;

-- deposit / withdrawal: same as before + the goal lock
create or replace function public.sav_move(p_account uuid, p_type text, p_amount bigint, p_client_ref uuid default null, p_occurred_at timestamptz default null, p_note text default null)
returns public.transactions
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.sav_ws(); a public.sav_accounts; c public.clients; v_tx public.transactions; v_at timestamptz;
begin
  if p_client_ref is not null then
    select * into v_tx from public.transactions where workspace_id = v_ws and client_ref = p_client_ref;
    if found then return v_tx; end if;
  end if;
  if p_type not in ('sav_in','sav_out') then raise exception 'invalid_type'; end if;
  v_at := coalesce(p_occurred_at, now());
  if v_at > now() + interval '5 minutes' or v_at < now() - interval '14 days' then raise exception 'bad_time'; end if;
  select * into a from public.sav_accounts where id = p_account and workspace_id = v_ws;
  if not found then raise exception 'not_found'; end if;
  if a.status <> 'active' then raise exception 'account_closed'; end if;
  if v_at < a.opened_at - interval '5 minutes' then raise exception 'bad_time'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'invalid_amount'; end if;
  if p_type = 'sav_in' then
    select * into c from public.clients where id = a.client_id;
    if c.status <> 'active' then raise exception 'client_suspended'; end if;
  elsif public.eko_is_locked(a) then raise exception 'goal_locked';
  end if;
  return public.sav_insert_tx(v_ws, a, p_type, p_amount, case when p_type = 'sav_in' then p_amount else -p_amount end, v_at, p_client_ref, p_note);
end $$;

revoke all on function public.eko_is_locked(public.sav_accounts) from public, anon, authenticated;
revoke all on function public.eko_open(uuid, uuid, text, text, bigint, date, text, bigint, boolean, integer, bigint, text), public.eko_unlock(uuid, text),
  public.sav_move(uuid, text, bigint, uuid, timestamptz, text) from public, anon;
grant execute on function public.eko_open(uuid, uuid, text, text, bigint, date, text, bigint, boolean, integer, bigint, text), public.eko_unlock(uuid, text),
  public.sav_move(uuid, text, bigint, uuid, timestamptz, text) to authenticated;

-- check after running:
-- select available_modules();
-- select id, public from storage.buckets where id in ('payment-proofs','pay-qr');
-- select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects' and (policyname like 'pay_proof%' or policyname like 'pay_qr%');
