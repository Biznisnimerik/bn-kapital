-- =====================================================================
-- 1. Modules chosen by each business (menu "tip biznis" after sign-in)
-- 2. Plans: Basic = 1 module, Plus = every module (600 HTG), trial = every module
-- 3. Kès Solidarite (mutual solidarity fund, the "kès wouj" of Haitian MUSO groups):
--    members + committee roles, non-refundable contributions, assistance requests with proof,
--    verification, committee vote (N approvals), payout, reports.
-- (run AFTER 20261202140000_natcash_number.sql)
--
-- Rules (same as src/lib/domain/solidarity.ts):
--   * a contribution is a fixed amount set on the fund, it is NOT refunded when a member leaves
--   * a member can ask for help only after the waiting period (karans) counted from the day they joined
--   * a request goes submitted -> verified (proof seen) -> approved | rejected (committee vote) -> paid
--     (cancelled is possible before a decision)
--   * the beneficiary never votes on their own request; one vote per committee member
--   * approved when approvals >= approvals_required; rejected as soon as approval became impossible
--   * paid only if the fund holds the money; the payout is a normal receipt (transactions, append-only)
-- =====================================================================

-- ---------- 1. modules ------------------------------------------------
-- null = not chosen yet: the app shows the module menu first. Existing businesses keep what they used.
alter table public.workspaces add column if not exists modules text[];
update public.workspaces set modules = array['tikane','sabotay'] where modules is null;
alter table public.workspaces drop constraint if exists ws_modules_ok;
alter table public.workspaces add constraint ws_modules_ok check (modules is null or (
  cardinality(modules) between 1 and 6 and modules <@ array['tikane','sabotay','kredi','epay','ekonomi','solidarite']));

-- modules that really exist today (the others are shown as "coming soon" and cannot be chosen)
create or replace function public.available_modules() returns text[]
language sql immutable as $$ select array['tikane','sabotay','solidarite'] $$;

alter table public.plans add column if not exists max_modules integer not null default 6 check (max_modules between 1 and 6);
update public.plans set max_modules = case code when 'basic' then 1 else 6 end;
update public.plans set price_htg = 600 where code = 'plus' and price_htg = 500;   -- an admin-edited price is kept

-- only ever about the caller's own business (nothing to learn about others)
create or replace function public.my_ws_has_module(p_module text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select p_module = any(modules) from public.workspaces where owner_id = auth.uid()), false) $$;

create or replace function public.set_modules(p_modules text[]) returns public.workspaces
language plpgsql security definer set search_path = public as $$
declare w public.workspaces; v_max int; v_new text[];
begin
  select * into w from public.workspaces where owner_id = auth.uid() for update;
  if not found then raise exception 'no_workspace'; end if;
  perform public.rate_limit('modules', 20, w.id::text);
  select array_agg(distinct m order by m) into v_new from unnest(p_modules) m;
  if v_new is null or not (v_new <@ public.available_modules()) then raise exception 'invalid_input'; end if;
  -- trial (free) = everything; a paid plan = its limit. A module already in use is never taken away by this check.
  select case when w.plan = 'free' then 6 else max_modules end into v_max from public.plans where code = w.plan;
  if cardinality(v_new) > v_max and not (v_new <@ coalesce(w.modules, '{}')) then raise exception 'modules_limit'; end if;
  update public.workspaces set modules = v_new where id = w.id returning * into w;
  return w;
end $$;

-- ---------- 3. Kès Solidarite tables ---------------------------------
create table if not exists public.sol_funds (
  id                 uuid primary key default gen_random_uuid(),
  workspace_id       uuid not null references public.workspaces(id),
  name               text not null check (char_length(btrim(name)) between 2 and 60),
  currency           text not null check (currency in ('HTG','USD')),
  contribution_cents bigint not null check (contribution_cents > 0 and contribution_cents <= 100000000),
  frequency          text not null check (frequency in ('daily','weekly','monthly','custom')),
  frequency_days     integer check (frequency_days between 1 and 366),
  start_date         date not null,
  end_date           date,
  waiting_days       integer not null default 0 check (waiting_days between 0 and 365),
  approvals_required integer not null default 2 check (approvals_required between 1 and 9),
  max_aid_cents      bigint check (max_aid_cents > 0),
  events             text[] not null default array['deces','maladi','aksidan','dife','katastwof'],
  rules              text not null default '' check (char_length(rules) <= 2000),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (id, workspace_id),
  constraint sol_events_ok check (cardinality(events) between 1 and 8
    and events <@ array['deces','maladi','aksidan','dife','katastwof','nesans','lekol','lot']),
  constraint sol_custom_ok check ((frequency = 'custom') = (frequency_days is not null)),
  constraint sol_end_ok check (end_date is null or end_date >= start_date - 1)
);

create table if not exists public.sol_members (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id),
  fund_id      uuid not null,
  client_id    uuid not null,
  role         text not null default 'member' check (role in ('member','president','treasurer','secretary','controller')),
  joined_on    date not null,
  status       text not null default 'active' check (status in ('active','left')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (fund_id, client_id),
  unique (id, workspace_id),
  foreign key (fund_id, workspace_id)   references public.sol_funds (id, workspace_id),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id)
);

create table if not exists public.sol_requests (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null references public.workspaces(id),
  fund_id           uuid not null,
  member_id         uuid not null,
  client_id         uuid not null,
  event             text not null check (event in ('deces','maladi','aksidan','dife','katastwof','nesans','lekol','lot')),
  event_date        date not null,
  description       text not null check (char_length(btrim(description)) between 3 and 500),
  amount_requested_cents bigint not null check (amount_requested_cents > 0),
  proof_note        text check (char_length(proof_note) <= 300),
  status            text not null default 'submitted' check (status in ('submitted','verified','approved','rejected','paid','cancelled')),
  verified_at       timestamptz,
  verify_note       text check (char_length(verify_note) <= 300),
  amount_approved_cents bigint check (amount_approved_cents > 0),
  decided_at        timestamptz,
  decision_note     text check (char_length(decision_note) <= 300),
  paid_tx_id        uuid,
  created_by        uuid not null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (id, workspace_id),
  foreign key (fund_id, workspace_id)   references public.sol_funds (id, workspace_id),
  foreign key (member_id, workspace_id) references public.sol_members (id, workspace_id)
);

create table if not exists public.sol_votes (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id),
  request_id   uuid not null,
  member_id    uuid not null,
  approve      boolean not null,
  note         text check (char_length(note) <= 200),
  created_by   uuid not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (request_id, member_id),
  foreign key (request_id, workspace_id) references public.sol_requests (id, workspace_id),
  foreign key (member_id, workspace_id)  references public.sol_members (id, workspace_id)
);

create index if not exists sol_funds_ws_upd    on public.sol_funds (workspace_id, updated_at);
create index if not exists sol_members_ws_upd  on public.sol_members (workspace_id, updated_at);
create index if not exists sol_members_client  on public.sol_members (client_id);
create index if not exists sol_req_ws_upd      on public.sol_requests (workspace_id, updated_at);
create index if not exists sol_req_fund        on public.sol_requests (fund_id, status);
create index if not exists sol_req_member      on public.sol_requests (member_id);
create index if not exists sol_votes_ws_upd    on public.sol_votes (workspace_id, updated_at);
create index if not exists sol_votes_member    on public.sol_votes (member_id);

do $$ declare t text; begin
  foreach t in array array['sol_funds','sol_members','sol_requests','sol_votes'] loop
    execute format('drop trigger if exists zzz_touch on public.%I', t);
    execute format('create trigger zzz_touch before insert or update on public.%I for each row execute function public.touch_updated_at()', t);
    execute format('drop trigger if exists audit_%s on public.%I', t, t);
    execute format('create trigger audit_%s after insert or update on public.%I for each row execute function public.audit_row()', t, t);
  end loop;
end $$;

-- server time only (no backdating)
create or replace function public.sol_server_dates() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then new.created_at := now(); else new.created_at := old.created_at; end if;
  if tg_table_name = 'sol_members' and tg_op = 'UPDATE' then new.joined_on := old.joined_on; end if;  -- the waiting period cannot be shortened
  if tg_table_name = 'sol_members' and tg_op = 'INSERT' then new.joined_on := public.haiti_today(); end if;
  return new;
end $$;
drop trigger if exists a_server_dates on public.sol_funds;
drop trigger if exists a_server_dates on public.sol_members;
create trigger a_server_dates before insert or update on public.sol_funds for each row execute function public.sol_server_dates();
create trigger a_server_dates before insert or update on public.sol_members for each row execute function public.sol_server_dates();

-- a closed fund is final (like Ti Kane / Sabotay): only payouts of already approved help stay possible
create or replace function public.sol_lock_closed() returns trigger
language plpgsql as $$
begin
  if old.end_date is not null and public.haiti_today() > old.end_date
     and (new.name, new.rules, new.end_date, new.waiting_days, new.approvals_required, new.max_aid_cents, new.events)
         is distinct from (old.name, old.rules, old.end_date, old.waiting_days, old.approvals_required, old.max_aid_cents, old.events) then
    raise exception 'account_closed';
  end if;
  if (new.currency, new.contribution_cents, new.frequency, new.frequency_days, new.start_date, new.workspace_id)
     is distinct from (old.currency, old.contribution_cents, old.frequency, old.frequency_days, old.start_date, old.workspace_id) then
    raise exception 'field_locked';
  end if;
  return new;
end $$;
drop trigger if exists a_closed_final on public.sol_funds;
create trigger a_closed_final before update on public.sol_funds for each row execute function public.sol_lock_closed();

-- membership: the person and the fund never change on an existing row
create or replace function public.sol_member_locked() returns trigger
language plpgsql as $$
begin
  if (new.fund_id, new.client_id, new.workspace_id) is distinct from (old.fund_id, old.client_id, old.workspace_id) then raise exception 'field_locked'; end if;
  return new;
end $$;
drop trigger if exists a_locked on public.sol_members;
create trigger a_locked before update on public.sol_members for each row execute function public.sol_member_locked();

-- ---------- money: transactions get 2 new types, linked to a fund ------
alter table public.transactions add column if not exists fund_id uuid;
alter table public.transactions add column if not exists sol_request_id uuid;
do $$ declare r record; begin
  for r in select c.conname from pg_constraint c
           where c.conrelid = 'public.transactions'::regclass and c.contype = 'c'
             and (pg_get_constraintdef(c.oid) like '%''deposit''%' ) loop
    execute format('alter table public.transactions drop constraint %I', r.conname);
  end loop;
end $$;
alter table public.transactions add constraint tx_type_ok check (type in ('deposit','withdrawal','contribution','payout','reversal','sol_in','sol_aid'));
alter table public.transactions add constraint tx_shape_ok check (
     (type in ('deposit','withdrawal') and session_id is not null and group_id is null and fund_id is null)
  or (type in ('contribution','payout') and group_id is not null and session_id is null and fund_id is null
      and hand_id is not null and cycle is not null)
  or (type = 'sol_in'  and fund_id is not null and session_id is null and group_id is null)
  or (type = 'sol_aid' and fund_id is not null and session_id is null and group_id is null and sol_request_id is not null)
  or (type = 'reversal' and reverses_id is not null) );
alter table public.transactions drop constraint if exists tx_fund_fk;
alter table public.transactions add constraint tx_fund_fk foreign key (fund_id, workspace_id) references public.sol_funds (id, workspace_id);
create index if not exists tx_fund on public.transactions (fund_id, client_id) where fund_id is not null;
alter table public.sol_requests drop constraint if exists sol_req_paid_fk;
alter table public.sol_requests add constraint sol_req_paid_fk foreign key (paid_tx_id) references public.transactions(id);

-- a reversal of a fund contribution stays in the fund (and the fund can never go below zero);
-- help that was paid out is never reversed (the request is closed as paid).
create or replace function public.sol_reversal() returns trigger
language plpgsql as $$
declare o public.transactions; v_bal bigint; v_end date;
begin
  if new.type <> 'reversal' then return new; end if;
  select * into o from public.transactions where id = new.reverses_id;
  if o.fund_id is null then return new; end if;
  if o.type = 'sol_aid' then raise exception 'aid_cannot_be_reversed'; end if;
  select end_date into v_end from public.sol_funds where id = o.fund_id;
  if v_end is not null and public.haiti_today() > v_end then raise exception 'account_closed'; end if;
  select coalesce(sum(effect_cents), 0) into v_bal from public.transactions where fund_id = o.fund_id;
  if v_bal - o.effect_cents < 0 then raise exception 'balance_too_low'; end if;
  new.fund_id := o.fund_id; new.balance_after_cents := v_bal - o.effect_cents;
  return new;
end $$;
drop trigger if exists b_sol_reversal on public.transactions;
create trigger b_sol_reversal before insert on public.transactions for each row execute function public.sol_reversal();

-- shared receipt numbering (same format as record_transaction)
create or replace function public.sol_insert_tx(p_ws uuid, p_client uuid, p_type text, p_cur text, p_amount bigint, p_effect bigint,
  p_fund uuid, p_request uuid, p_note text, p_at timestamptz, p_ref uuid, p_done int, p_total int) returns public.transactions
language plpgsql security definer set search_path = public as $$
declare v_seq bigint; v_bal bigint; v_tx public.transactions;
begin
  select coalesce(sum(effect_cents), 0) + p_effect into v_bal from public.transactions where fund_id = p_fund;
  if v_bal < 0 then raise exception 'insufficient_balance'; end if;
  update public.workspaces set receipt_seq = receipt_seq + 1 where id = p_ws returning receipt_seq into v_seq;
  insert into public.transactions (workspace_id, client_id, type, currency, amount_cents, effect_cents, fee_cents,
      fund_id, sol_request_id, note, occurred_at, created_by, client_ref, receipt_seq, receipt_no, verify_code,
      balance_after_cents, progress_done, progress_total)
  values (p_ws, p_client, p_type, p_cur, p_amount, p_effect, 0, p_fund, p_request, left(btrim(p_note), 200), p_at, auth.uid(), p_ref, v_seq,
      'BNK-' || to_char(p_at at time zone 'America/Port-au-Prince', 'YYYYMMDD') || '-' || lpad(v_seq::text, 6, '0'),
      upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), v_bal, p_done, p_total)
  returning * into v_tx;
  return v_tx;
end $$;

-- common checks for every Kès Solidarite call; locks the workspace row (serializes money)
create or replace function public.sol_ws() returns uuid
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id();
begin
  if v_ws is null then raise exception 'no_workspace'; end if;
  if not public.ws_is_writable(v_ws) then raise exception 'workspace_readonly'; end if;
  if not public.my_ws_has_module('solidarite') then raise exception 'module_off'; end if;
  perform 1 from public.workspaces where id = v_ws for update;
  return v_ws;
end $$;

-- contribution (works offline: replayed with the same p_client_ref, never counted twice)
create or replace function public.sol_contribute(p_fund uuid, p_member uuid, p_client_ref uuid default null, p_occurred_at timestamptz default null)
returns public.transactions
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.sol_ws(); f public.sol_funds; m public.sol_members; c public.clients; v_tx public.transactions; v_at timestamptz; v_n int;
begin
  if p_client_ref is not null then
    select * into v_tx from public.transactions where workspace_id = v_ws and client_ref = p_client_ref;
    if found then return v_tx; end if;
  end if;
  v_at := coalesce(p_occurred_at, now());
  if v_at > now() + interval '5 minutes' or v_at < now() - interval '14 days' then raise exception 'bad_time'; end if;
  select * into f from public.sol_funds where id = p_fund and workspace_id = v_ws;
  if not found then raise exception 'not_found'; end if;
  if f.end_date is not null and public.haiti_today() > f.end_date then raise exception 'account_closed'; end if;
  select * into m from public.sol_members where id = p_member and fund_id = f.id;
  if not found then raise exception 'not_a_member'; end if;
  if m.status <> 'active' then raise exception 'member_left'; end if;
  select * into c from public.clients where id = m.client_id;
  if c.status <> 'active' then raise exception 'client_suspended'; end if;
  select count(*) into v_n from public.transactions t where t.fund_id = f.id and t.client_id = m.client_id and t.type = 'sol_in'
    and not exists (select 1 from public.transactions r where r.reverses_id = t.id);
  return public.sol_insert_tx(v_ws, m.client_id, 'sol_in', f.currency, f.contribution_cents, f.contribution_cents, f.id, null, null, v_at, p_client_ref, v_n + 1, null);
end $$;

create or replace function public.sol_submit_request(p_member uuid, p_event text, p_event_date date, p_description text,
  p_amount_cents bigint, p_proof_note text default null) returns public.sol_requests
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.sol_ws(); f public.sol_funds; m public.sol_members; r public.sol_requests;
begin
  perform public.rate_limit('sol-req', 30, v_ws::text);
  select * into m from public.sol_members where id = p_member and workspace_id = v_ws;
  if not found then raise exception 'not_a_member'; end if;
  if m.status <> 'active' then raise exception 'member_left'; end if;
  select * into f from public.sol_funds where id = m.fund_id;
  if f.end_date is not null and public.haiti_today() > f.end_date then raise exception 'account_closed'; end if;
  if not (p_event = any(f.events)) then raise exception 'event_not_covered'; end if;
  if public.haiti_today() < m.joined_on + f.waiting_days then raise exception 'waiting_period'; end if;
  if p_event_date is null or p_event_date > public.haiti_today() or p_event_date < public.haiti_today() - 180 then raise exception 'invalid_input'; end if;
  if p_amount_cents is null or p_amount_cents <= 0 then raise exception 'invalid_amount'; end if;
  if f.max_aid_cents is not null and p_amount_cents > f.max_aid_cents then raise exception 'above_max_aid'; end if;
  if exists (select 1 from public.sol_requests x where x.member_id = m.id and x.status in ('submitted','verified','approved')) then
    raise exception 'request_open';
  end if;
  -- enough committee members (other than the person asking) must exist to reach the approvals required
  if (select count(*) from public.sol_members where fund_id = f.id and role <> 'member' and status = 'active' and client_id <> m.client_id)
     < f.approvals_required then raise exception 'committee_too_small'; end if;
  insert into public.sol_requests (workspace_id, fund_id, member_id, client_id, event, event_date, description, amount_requested_cents, proof_note, created_by)
  values (v_ws, f.id, m.id, m.client_id, p_event, p_event_date, btrim(p_description), p_amount_cents, nullif(btrim(coalesce(p_proof_note, '')), ''), auth.uid())
  returning * into r;
  return r;
end $$;

-- proof seen and checked (death certificate, hospital paper, photo of the damage, neighbours' testimony...)
create or replace function public.sol_verify_request(p_request uuid, p_note text) returns public.sol_requests
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.sol_ws(); r public.sol_requests;
begin
  select * into r from public.sol_requests where id = p_request and workspace_id = v_ws for update;
  if not found then raise exception 'not_found'; end if;
  if r.status <> 'submitted' then raise exception 'wrong_status'; end if;
  if char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'proof_note_required'; end if;
  update public.sol_requests set status = 'verified', verified_at = now(), verify_note = left(btrim(p_note), 300)
   where id = r.id returning * into r;
  return r;
end $$;

-- one committee member's vote (entered by the organizer during the committee meeting)
create or replace function public.sol_vote(p_request uuid, p_member uuid, p_approve boolean, p_note text default null) returns public.sol_requests
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.sol_ws(); r public.sol_requests; f public.sol_funds; m public.sol_members; v_yes int; v_no int; v_committee int;
begin
  select * into r from public.sol_requests where id = p_request and workspace_id = v_ws for update;
  if not found then raise exception 'not_found'; end if;
  if r.status <> 'verified' then raise exception 'wrong_status'; end if;
  select * into f from public.sol_funds where id = r.fund_id;
  select * into m from public.sol_members where id = p_member and fund_id = r.fund_id;
  if not found or m.role = 'member' or m.status <> 'active' then raise exception 'not_committee'; end if;
  if m.client_id = r.client_id then raise exception 'conflict_of_interest'; end if;
  if p_approve is null then raise exception 'invalid_input'; end if;
  insert into public.sol_votes (workspace_id, request_id, member_id, approve, note, created_by)
  values (v_ws, r.id, m.id, p_approve, nullif(left(btrim(coalesce(p_note, '')), 200), ''), auth.uid());
  select count(*) filter (where approve), count(*) filter (where not approve) into v_yes, v_no from public.sol_votes where request_id = r.id;
  select count(*) into v_committee from public.sol_members where fund_id = r.fund_id and role <> 'member' and status = 'active' and client_id <> r.client_id;
  if v_yes >= f.approvals_required then
    update public.sol_requests set status = 'approved', decided_at = now(), amount_approved_cents = r.amount_requested_cents
     where id = r.id returning * into r;
  elsif v_committee - v_no < f.approvals_required then
    update public.sol_requests set status = 'rejected', decided_at = now(), decision_note = nullif(left(btrim(coalesce(p_note, '')), 300), '')
     where id = r.id returning * into r;
  else
    select * into r from public.sol_requests where id = r.id;
  end if;
  return r;
end $$;

create or replace function public.sol_cancel_request(p_request uuid, p_note text) returns public.sol_requests
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.sol_ws(); r public.sol_requests;
begin
  select * into r from public.sol_requests where id = p_request and workspace_id = v_ws for update;
  if not found then raise exception 'not_found'; end if;
  if r.status not in ('submitted','verified') then raise exception 'wrong_status'; end if;
  if char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'invalid_input'; end if;
  update public.sol_requests set status = 'cancelled', decided_at = now(), decision_note = left(btrim(p_note), 300)
   where id = r.id returning * into r;
  return r;
end $$;

-- payout of approved help: a receipt, the request becomes "paid". Allowed even after the fund closed (money owed).
create or replace function public.sol_pay_request(p_request uuid) returns public.transactions
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id(); r public.sol_requests; f public.sol_funds; v_tx public.transactions;
begin
  if v_ws is null then raise exception 'no_workspace'; end if;
  if not public.ws_is_writable(v_ws) then raise exception 'workspace_readonly'; end if;
  perform 1 from public.workspaces where id = v_ws for update;
  select * into r from public.sol_requests where id = p_request and workspace_id = v_ws for update;
  if not found then raise exception 'not_found'; end if;
  if r.status <> 'approved' then raise exception 'wrong_status'; end if;
  select * into f from public.sol_funds where id = r.fund_id;
  v_tx := public.sol_insert_tx(v_ws, r.client_id, 'sol_aid', f.currency, r.amount_approved_cents, -r.amount_approved_cents,
            f.id, r.id, null, now(), null, null, null);
  update public.sol_requests set status = 'paid', paid_tx_id = v_tx.id where id = r.id;
  return v_tx;
end $$;

-- ---------- RLS + privileges ------------------------------------------
alter table public.sol_funds    enable row level security;
alter table public.sol_members  enable row level security;
alter table public.sol_requests enable row level security;
alter table public.sol_votes    enable row level security;
revoke all on public.sol_funds, public.sol_members, public.sol_requests, public.sol_votes from anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['sol_funds','sol_members','sol_requests','sol_votes'] loop
    execute format('drop policy if exists %I_sel on public.%I', t, t);
    execute format('create policy %I_sel on public.%I for select to authenticated using (workspace_id = (select public.my_workspace_id()))', t, t);
  end loop;
  -- funds and members are written from the phone (offline queue); requests and votes only through the functions above
  foreach t in array array['sol_funds','sol_members'] loop
    execute format('drop policy if exists %I_ins on public.%I', t, t);
    execute format('drop policy if exists %I_upd on public.%I', t, t);
    execute format('create policy %I_ins on public.%I for insert to authenticated with check (workspace_id = (select public.my_workspace_id())
      and (select public.ws_is_writable(workspace_id)) and (select public.my_ws_has_module(''solidarite'')))', t, t);
    execute format('create policy %I_upd on public.%I for update to authenticated using (workspace_id = (select public.my_workspace_id())
      and (select public.ws_is_writable(workspace_id))) with check (workspace_id = (select public.my_workspace_id()))', t, t);
  end loop;
end $$;

grant select on public.sol_funds, public.sol_members, public.sol_requests, public.sol_votes to authenticated;
grant insert on public.sol_funds, public.sol_members to authenticated;
-- written with upsert (offline replay) like Ti Kane / Sabotay; what may really change is enforced by the triggers above
grant update on public.sol_funds, public.sol_members to authenticated;

revoke all on function public.available_modules(), public.sol_server_dates(), public.sol_lock_closed(),
  public.sol_member_locked(), public.sol_reversal(), public.sol_ws(),
  public.sol_insert_tx(uuid, uuid, text, text, bigint, bigint, uuid, uuid, text, timestamptz, uuid, int, int) from public, anon, authenticated;
revoke all on function public.set_modules(text[]), public.sol_contribute(uuid, uuid, uuid, timestamptz),
  public.sol_submit_request(uuid, text, date, text, bigint, text), public.sol_verify_request(uuid, text),
  public.sol_vote(uuid, uuid, boolean, text), public.sol_cancel_request(uuid, text), public.sol_pay_request(uuid) from public, anon;
grant execute on function public.my_ws_has_module(text), public.set_modules(text[]), public.sol_contribute(uuid, uuid, uuid, timestamptz),
  public.sol_submit_request(uuid, text, date, text, bigint, text), public.sol_verify_request(uuid, text),
  public.sol_vote(uuid, uuid, boolean, text), public.sol_cancel_request(uuid, text), public.sol_pay_request(uuid) to authenticated;
