-- =====================================================================
-- Team members and role separation (decided 2026-12-04)
--   A business = one owner + team members. Each member has ONE role:
--     manager (Jeran)  : every operation, approvals, money out, rules. Not billing, team, modules or business profile.
--     agent   (Ajan)   : brings money IN (deposits, contributions, repayments), adds clients and members.
--                        Never takes money out, never reverses, never changes rules, never closes anything.
--     viewer  (Oditè)  : reads everything, writes nothing (bookkeeper, auditor, partner).
--   The owner alone: plan and payment, team, modules, business profile.
--   Users per plan (owner included): Esè 2, Basic 2, Pro 5, Plus 10, Antrepriz no limit (null).
--   A member joins with a one-time code from the owner (only the code's hash is stored, valid 7 days).
--   Every rule is enforced by the database itself (triggers), whatever the app or the sync sends.
-- (run AFTER 20261204180000_drop_old_overloads.sql; safe to run more than once)
-- =====================================================================

alter table public.plans add column if not exists max_users integer check (max_users between 1 and 100000);
update public.plans set max_users = coalesce(max_users, v.u)
  from (values ('free', 2), ('basic', 2), ('pro', 5), ('plus', 10)) v(code, u) where plans.code = v.code;

create table if not exists public.workspace_members (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id      uuid not null unique references auth.users(id) on delete cascade,   -- one business per person
  role         text not null check (role in ('manager','agent','viewer')),
  name         text not null check (char_length(btrim(name)) between 1 and 80),
  email        text,
  added_by     uuid references auth.users(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists wm_ws on public.workspace_members (workspace_id);

create table if not exists public.workspace_invites (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  code_hash    text not null unique,
  role         text not null check (role in ('manager','agent','viewer')),
  name         text not null check (char_length(btrim(name)) between 1 and 80),
  created_by   uuid references auth.users(id),
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  used_by      uuid references auth.users(id),
  used_at      timestamptz,
  revoked_at   timestamptz
);
create index if not exists wi_ws on public.workspace_invites (workspace_id);

alter table public.workspace_members enable row level security;
alter table public.workspace_invites enable row level security;
revoke all on public.workspace_members, public.workspace_invites from anon, authenticated;

-- ---------- who am I in which business ----------------------------------
create or replace function public.my_workspace_id() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce((select id from public.workspaces where owner_id = auth.uid() limit 1),
                  (select workspace_id from public.workspace_members where user_id = auth.uid())) $$;

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from public.workspaces where owner_id = auth.uid()) then 'owner'
              else (select role from public.workspace_members where user_id = auth.uid()) end $$;
revoke all on function public.my_role() from public, anon;
grant execute on function public.my_role() to authenticated;

create or replace function public.my_ws_has_module(p_module text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select p_module = any(modules) from public.workspaces where id = public.my_workspace_id()), false) $$;

-- members read their business (the owner alone still updates it: ws_update policy unchanged)
drop policy if exists ws_read on public.workspaces;
create policy ws_read on public.workspaces for select to authenticated
  using (id = (select public.my_workspace_id()) or (select public.is_platform_admin()));

grant select on public.workspace_members to authenticated;
drop policy if exists wm_read on public.workspace_members;
create policy wm_read on public.workspace_members for select to authenticated
  using (workspace_id = (select public.my_workspace_id()) or (select public.is_platform_admin()));

-- a viewer can never write (every insert policy and every money function goes through this)
create or replace function public.ws_is_writable(p_ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select not w.suspended and case when w.plan = 'free' then now() < w.trial_ends_at
                else now() < coalesce(w.plan_expires_at, '-infinity'::timestamptz) + interval '7 days' end
    from public.workspaces w where w.id = p_ws), false)
    and not exists (select 1 from public.workspace_members m where m.user_id = auth.uid() and m.workspace_id = p_ws and m.role = 'viewer') $$;

-- ---------- the role gate (database-level separation of duties) -----------
create or replace function public.role_gate() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_role text;
begin
  if auth.uid() is null then return new; end if;                         -- server jobs
  select m.role into v_role from public.workspace_members m where m.user_id = auth.uid() and m.workspace_id = new.workspace_id;
  if v_role is null or v_role = 'manager' then return new; end if;       -- owner, manager (and platform tools)
  if v_role = 'viewer' then raise exception 'role_forbidden'; end if;
  -- agent: money in only, never out, never the rules
  if tg_table_name = 'transactions' then
    if new.type in ('withdrawal','payout','reversal','sol_aid','loan_out','sav_out','sav_int') then raise exception 'role_forbidden'; end if;
  elsif tg_table_name = 'loans' then
    if new.status is distinct from old.status and new.status in ('written_off','cancelled') then raise exception 'role_forbidden'; end if;
  elsif tg_table_name = 'sol_requests' then
    if new.status is distinct from old.status and new.status in ('verified','cancelled') then raise exception 'role_forbidden'; end if;
  elsif tg_table_name = 'sav_accounts' then
    if new.status is distinct from old.status or new.locked is distinct from old.locked then raise exception 'role_forbidden'; end if;
  elsif tg_table_name = 'sabotay_hands' then
    if new.position is distinct from old.position then raise exception 'role_forbidden'; end if;   -- the order decides who gets the men sòl
  elsif (to_jsonb(new) - array['updated_at','updated_by']) is distinct from (to_jsonb(old) - array['updated_at','updated_by']) then
    raise exception 'role_forbidden';                                     -- rules, names, closing, committee: manager or owner
  end if;
  return new;
end $$;
revoke all on function public.role_gate() from public, anon, authenticated;

do $$ declare t text; begin
  drop trigger if exists b_role_gate on public.transactions;
  create trigger b_role_gate before insert on public.transactions for each row execute function public.role_gate();
  foreach t in array array['loans','sol_requests','sav_accounts','sabotay_hands','tikane_sessions','sabotay_groups','sol_funds','sol_members'] loop
    execute format('drop trigger if exists b_role_gate on public.%I', t);
    execute format('create trigger b_role_gate before update on public.%I for each row execute function public.role_gate()', t);
  end loop;
end $$;

-- ---------- owner-only actions ------------------------------------------
create or replace function public.create_workspace(p_business_name text, p_phone text default null, p_address text default null)
returns public.workspaces
language plpgsql security definer set search_path = public as $$
declare w public.workspaces; s public.app_settings;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if exists (select 1 from public.workspace_members where user_id = auth.uid()) then raise exception 'already_member'; end if;
  select * into s from public.app_settings where id;
  if found and not s.signups_open then raise exception 'signups_closed'; end if;
  insert into public.workspaces (owner_id, business_name, phone, address, trial_ends_at)
  values (auth.uid(), btrim(p_business_name), nullif(btrim(coalesce(p_phone, '')), ''), nullif(btrim(coalesce(p_address, '')), ''),
          now() + make_interval(days => coalesce(s.trial_days, 15)))
  returning * into w;
  return w;
end $$;

create or replace function public.submit_payment(p_plan text, p_months integer, p_method text, p_phone text, p_ref text, p_proof text)
returns public.payment_requests
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id(); v_price int; v_htg int; r public.payment_requests; v_ok boolean; m public.payment_methods; v_rate numeric;
        v_ref text := upper(btrim(coalesce(p_ref, '')));
begin
  if v_ws is null then raise exception 'no_workspace'; end if;
  if public.my_role() <> 'owner' then raise exception 'role_forbidden'; end if;     -- only the owner pays for the plan
  perform public.rate_limit('pay', 5, v_ws::text);
  if p_plan not in ('basic','pro','plus') or p_months not in (1, 3, 6, 12) then raise exception 'invalid_input'; end if;
  select * into m from public.payment_methods where code = p_method and active;
  if not found then raise exception 'method_unavailable'; end if;
  if m.currency = 'HTG' and char_length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) not between 8 and 15 then raise exception 'invalid_input'; end if;
  if m.currency = 'USD' and char_length(btrim(coalesce(p_phone, ''))) not between 3 and 80 then raise exception 'invalid_input'; end if;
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

-- ---------- team management ----------------------------------------------
create or replace function public.team_owner_ws() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_ws uuid;
begin
  select id into v_ws from public.workspaces where owner_id = auth.uid();
  if v_ws is null then raise exception 'role_forbidden'; end if;
  return v_ws;
end $$;
revoke all on function public.team_owner_ws() from public, anon, authenticated;

create or replace function public.team_seats(p_ws uuid, out used integer, out max_users integer)
language sql stable security definer set search_path = public as $$
  select 1 + (select count(*)::int from public.workspace_members where workspace_id = p_ws)
           + (select count(*)::int from public.workspace_invites where workspace_id = p_ws and used_at is null and revoked_at is null and expires_at > now()),
         (select p.max_users from public.workspaces w join public.plans p on p.code = w.plan where w.id = p_ws) $$;
revoke all on function public.team_seats(uuid) from public, anon, authenticated;

-- returns the code ONCE (only its hash is kept)
create or replace function public.team_invite(p_role text, p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.team_owner_ws(); v_code text := ''; v_abc text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; v_b bytea := uuid_send(gen_random_uuid()); s record; i int;
begin
  if p_role not in ('manager','agent','viewer') or char_length(btrim(coalesce(p_name, ''))) not between 1 and 80 then raise exception 'invalid_input'; end if;
  if not public.ws_is_writable(v_ws) then raise exception 'workspace_readonly'; end if;
  perform public.rate_limit('invite', 10, v_ws::text);
  perform 1 from public.workspaces where id = v_ws for update;
  select * into s from public.team_seats(v_ws);
  if s.max_users is not null and s.used >= s.max_users then raise exception 'plan_limit'; end if;
  for i in 0..7 loop v_code := v_code || substr(v_abc, 1 + get_byte(v_b, i) % char_length(v_abc), 1); end loop;
  insert into public.workspace_invites (workspace_id, code_hash, role, name, created_by, expires_at)
  values (v_ws, encode(sha256(convert_to(v_code, 'UTF8')), 'hex'), p_role, btrim(p_name), auth.uid(), now() + interval '7 days');
  insert into public.audit_log (workspace_id, actor, action, entity, new_data) values (v_ws, auth.uid(), 'INVITE', 'workspace_invites', jsonb_build_object('role', p_role, 'name', btrim(p_name)));
  return v_code;
end $$;

create or replace function public.team_join(p_code text) returns public.workspaces
language plpgsql security definer set search_path = public as $$
declare v_inv public.workspace_invites; w public.workspaces; s record;
        v_hash text := encode(sha256(convert_to(upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), 'UTF8')), 'hex');
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  perform public.rate_limit('join', 8, auth.uid()::text);                       -- guessing codes is pointless
  if exists (select 1 from public.workspaces where owner_id = auth.uid()) then raise exception 'already_owner'; end if;
  if exists (select 1 from public.workspace_members where user_id = auth.uid()) then raise exception 'already_member'; end if;
  select * into v_inv from public.workspace_invites where code_hash = v_hash for update;
  if not found or v_inv.used_at is not null or v_inv.revoked_at is not null or v_inv.expires_at <= now() then raise exception 'invite_invalid'; end if;
  perform 1 from public.workspaces where id = v_inv.workspace_id for update;
  select * into s from public.team_seats(v_inv.workspace_id);
  if s.max_users is not null and s.used - 1 >= s.max_users then raise exception 'plan_limit'; end if;   -- this invite already holds a seat
  insert into public.workspace_members (workspace_id, user_id, role, name, email, added_by)
  values (v_inv.workspace_id, auth.uid(), v_inv.role, v_inv.name, (select email from auth.users where id = auth.uid()), v_inv.created_by);
  update public.workspace_invites set used_by = auth.uid(), used_at = now() where id = v_inv.id;
  select * into w from public.workspaces where id = v_inv.workspace_id;
  return w;
end $$;

create or replace function public.team_set_role(p_member uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.team_owner_ws();
begin
  if p_role not in ('manager','agent','viewer') then raise exception 'invalid_input'; end if;
  update public.workspace_members set role = p_role, updated_at = now() where id = p_member and workspace_id = v_ws;
  if not found then raise exception 'not_found'; end if;
end $$;

create or replace function public.team_remove(p_member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.team_owner_ws();
begin
  delete from public.workspace_members where id = p_member and workspace_id = v_ws;
  if not found then raise exception 'not_found'; end if;
end $$;

create or replace function public.team_revoke_invite(p_invite uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.team_owner_ws();
begin
  update public.workspace_invites set revoked_at = now() where id = p_invite and workspace_id = v_ws and used_at is null and revoked_at is null;
  if not found then raise exception 'not_found'; end if;
end $$;

create or replace function public.team_leave() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.workspace_members where user_id = auth.uid();
  if not found then raise exception 'not_found'; end if;
end $$;

-- the team page: owner + members (+ pending codes for the owner)
create or replace function public.team_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id(); v_role text := public.my_role(); s record;
begin
  if v_ws is null then raise exception 'no_workspace'; end if;
  select * into s from public.team_seats(v_ws);
  return jsonb_build_object(
    'used', s.used, 'max_users', s.max_users, 'my_role', v_role,
    'owner', (select jsonb_build_object('email', u.email) from public.workspaces w left join auth.users u on u.id = w.owner_id where w.id = v_ws),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'email', m.email, 'role', m.role, 'created_at', m.created_at, 'me', m.user_id = auth.uid()) order by m.created_at)
                         from public.workspace_members m where m.workspace_id = v_ws), '[]'),
    'invites', case when v_role = 'owner' then coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'role', i.role, 'expires_at', i.expires_at) order by i.created_at)
                         from public.workspace_invites i where i.workspace_id = v_ws and i.used_at is null and i.revoked_at is null and i.expires_at > now()), '[]') else '[]'::jsonb end);
end $$;

revoke all on function public.team_invite(text, text), public.team_join(text), public.team_set_role(uuid, text), public.team_remove(uuid),
  public.team_revoke_invite(uuid), public.team_leave(), public.team_list() from public, anon;
grant execute on function public.team_invite(text, text), public.team_join(text), public.team_set_role(uuid, text), public.team_remove(uuid),
  public.team_revoke_invite(uuid), public.team_leave(), public.team_list() to authenticated;

-- every team change is in the journal
drop trigger if exists audit_team on public.workspace_members;
create trigger audit_team after insert or update or delete on public.workspace_members for each row execute function public.audit_row();

-- the platform admin edits users per plan (null = no limit)
create or replace function public.admin_set_plan_users(p_code text, p_users integer) returns void
language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_users is not null and p_users not between 1 and 100000 then raise exception 'invalid_input'; end if;
  select to_jsonb(p) into v_old from public.plans p where code = p_code;
  if v_old is null then raise exception 'not_found'; end if;
  update public.plans set max_users = p_users where code = p_code returning to_jsonb(plans) into v_new;
  insert into public.audit_log (actor, action, entity, old_data, new_data) values (auth.uid(), 'PLAN', 'plans', v_old, v_new);
end $$;
revoke all on function public.admin_set_plan_users(text, integer) from public, anon;
grant execute on function public.admin_set_plan_users(text, integer) to authenticated;

notify pgrst, 'reload schema';
