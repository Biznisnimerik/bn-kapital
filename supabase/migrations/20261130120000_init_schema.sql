-- =====================================================================
-- Biznis Nimerik Kapital - Supabase schema v1
-- Run once in: Supabase Dashboard > SQL Editor > New query.
-- Rules enforced IN THE DATABASE (not only in the app):
--   * every organizer sees only their own workspace (RLS)
--   * money transactions are append-only (no update / delete, ever)
--   * mistakes are fixed with a reversal entry, never by editing
--   * plan limits (Ti Kane / Sabotay per Haiti calendar month) and
--     the 30-day free trial are checked by triggers
--   * receipts are numbered by the server
-- Amounts are integers in cents (HTG and USD kept separate).
-- =====================================================================

-- ---------- helpers -------------------------------------------------
create or replace function public.haiti_today() returns date
language sql stable as $$ select (now() at time zone 'America/Port-au-Prince')::date $$;

create or replace function public.haiti_month(ts timestamptz) returns date
language sql stable as $$ select date_trunc('month', ts at time zone 'America/Port-au-Prince')::date $$;

-- ---------- plans (editable data, not code) -------------------------
create table public.plans (
  code              text primary key check (code in ('free','basic','plus')),
  name              text not null,
  price_htg         integer not null check (price_htg >= 0),
  max_tikane_month  integer not null check (max_tikane_month >= 0),
  max_sabotay_month integer not null check (max_sabotay_month >= 0),
  offline_enabled   boolean not null,
  participant_links boolean not null
);
insert into public.plans values
  ('free',  'Free',  0,   1, 1, false, false),
  ('basic', 'Basic', 250, 3, 3, true,  true),
  ('plus',  'Plus',  500, 5, 5, true,  true);

-- ---------- tenants -------------------------------------------------
create table public.workspaces (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null unique references auth.users(id) on delete restrict,
  business_name  text not null check (char_length(btrim(business_name)) between 2 and 60),
  plan           text not null default 'free' references public.plans(code),
  trial_ends_at  timestamptz not null default now() + interval '30 days',
  plan_expires_at timestamptz,
  receipt_seq    bigint not null default 0,
  created_at     timestamptz not null default now()
);

create table public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

-- ---------- who can do what -----------------------------------------
create or replace function public.my_workspace_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.workspaces where owner_id = auth.uid() limit 1 $$;

create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid()) $$;

-- Free: writable during the 30-day trial, then read-only.
-- Paid: writable until plan_expires_at + 7 days of grace, then read-only.
create or replace function public.ws_is_writable(p_ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case when w.plan = 'free' then now() < w.trial_ends_at
                else now() < coalesce(w.plan_expires_at, '-infinity'::timestamptz) + interval '7 days' end
    from public.workspaces w where w.id = p_ws), false) $$;

-- ---------- people (one record per person, shared by both services) --
create table public.clients (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id),
  name         text not null check (char_length(btrim(name)) between 2 and 60),
  phone        text check (char_length(phone) <= 20),
  note         text check (char_length(note) <= 300),
  status       text not null default 'active' check (status in ('active','suspended')),
  created_at   timestamptz not null default now(),
  unique (id, workspace_id)
);
create unique index clients_unique_name on public.clients (workspace_id, lower(btrim(name)));

-- ---------- Ti Kane --------------------------------------------------
create table public.tikane_sessions (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null references public.workspaces(id),
  name              text not null check (char_length(btrim(name)) between 2 and 60),
  kind              text not null check (kind in ('fixed','increasing')),
  base_cents        bigint not null check (base_cents > 0),
  currency          text not null check (currency in ('HTG','USD')),
  deposits_target   integer not null check (deposits_target between 1 and 366),
  frequency         text not null check (frequency in ('daily','weekly','monthly','custom')),
  frequency_days    integer check (frequency_days between 1 and 365),
  start_date        date not null default public.haiti_today(),
  end_date          date,
  withdrawal_policy text not null default 'any' check (withdrawal_policy in ('any','completed','date')),
  withdrawal_date   date,
  rules             text not null default '' check (char_length(rules) <= 2000),
  created_at        timestamptz not null default now(),
  unique (id, workspace_id),
  check ((frequency = 'custom') = (frequency_days is not null)),
  check ((withdrawal_policy = 'date') = (withdrawal_date is not null)),
  check (end_date is null or end_date >= start_date)
);

create table public.tikane_members (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  session_id   uuid not null,
  client_id    uuid not null,
  created_at   timestamptz not null default now(),
  unique (session_id, client_id),
  foreign key (session_id, workspace_id) references public.tikane_sessions (id, workspace_id),
  foreign key (client_id,  workspace_id) references public.clients (id, workspace_id)
);

-- ---------- Sabotay --------------------------------------------------
create table public.sabotay_groups (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.workspaces(id),
  name           text not null check (char_length(btrim(name)) between 2 and 60),
  amount_cents   bigint not null check (amount_cents > 0),   -- per hand, per round
  currency       text not null check (currency in ('HTG','USD')),
  frequency      text not null check (frequency in ('daily','weekly','monthly','custom')),
  frequency_days integer check (frequency_days between 1 and 365),
  start_date     date not null default public.haiti_today(),
  end_date       date,
  rules          text not null default '' check (char_length(rules) <= 2000),
  created_at     timestamptz not null default now(),
  unique (id, workspace_id),
  check ((frequency = 'custom') = (frequency_days is not null)),
  check (end_date is null or end_date >= start_date)
);

-- position = payout order: hand #1 is paid in round 1 ("manman sol" decides)
create table public.sabotay_hands (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  group_id     uuid not null,
  client_id    uuid not null,
  position     integer not null check (position >= 1),
  created_at   timestamptz not null default now(),
  foreign key (group_id,  workspace_id) references public.sabotay_groups (id, workspace_id),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id),
  constraint sabotay_hands_pos unique (group_id, position) deferrable initially deferred
);

-- ---------- the ledger (append-only) --------------------------------
create table public.transactions (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id),
  client_id    uuid not null,
  type         text not null check (type in ('deposit','withdrawal','contribution','payout','reversal')),
  currency     text not null check (currency in ('HTG','USD')),
  amount_cents bigint not null check (amount_cents > 0),
  effect_cents bigint not null,                 -- signed effect on the money held
  session_id   uuid,
  group_id     uuid,
  hand_id      uuid references public.sabotay_hands(id),
  cycle        integer,
  reverses_id  uuid references public.transactions(id),
  note         text check (char_length(note) <= 200),
  occurred_at  timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  created_by   uuid not null,
  client_ref   uuid,                            -- idempotency key for offline sync
  receipt_seq  bigint not null,
  receipt_no   text not null,
  verify_code  text not null,
  -- snapshot printed on the bank-style receipt
  balance_after_cents bigint,
  progress_done  integer,                       -- e.g. deposit 3 ...
  progress_total integer,                       -- ... of 31
  foreign key (client_id,  workspace_id) references public.clients (id, workspace_id),
  foreign key (session_id, workspace_id) references public.tikane_sessions (id, workspace_id),
  foreign key (group_id,   workspace_id) references public.sabotay_groups (id, workspace_id),
  unique (workspace_id, receipt_no),
  unique (workspace_id, client_ref),
  check ( (type in ('deposit','withdrawal') and session_id is not null and group_id is null)
       or (type in ('contribution','payout') and group_id is not null and session_id is null
           and hand_id is not null and cycle is not null)
       or (type = 'reversal' and reverses_id is not null) )
);
create index tx_client   on public.transactions (workspace_id, client_id, occurred_at desc);
create index tx_session  on public.transactions (session_id, client_id);
create index tx_group    on public.transactions (group_id, cycle);
create index tx_reverses on public.transactions (reverses_id) where reverses_id is not null;

create or replace function public.tx_immutable() returns trigger
language plpgsql as $$ begin raise exception 'transactions_are_immutable: use a reversal'; end $$;
create trigger tx_no_change before update or delete on public.transactions
  for each row execute function public.tx_immutable();
create trigger tx_no_truncate before truncate on public.transactions
  for each statement execute function public.tx_immutable();

-- ---------- audit trail ---------------------------------------------
create table public.audit_log (
  id           bigint generated always as identity primary key,
  workspace_id uuid,
  actor        uuid,
  action       text not null,
  entity       text not null,
  entity_id    uuid,
  old_data     jsonb,
  new_data     jsonb,
  at           timestamptz not null default now()
);
create index audit_ws on public.audit_log (workspace_id, at desc);

create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare v jsonb := to_jsonb(coalesce(new, old));
begin
  insert into public.audit_log (workspace_id, actor, action, entity, entity_id, old_data, new_data)
  values (case when tg_table_name = 'workspaces' then (v->>'id')::uuid else (v->>'workspace_id')::uuid end,
          auth.uid(), tg_op, tg_table_name, (v->>'id')::uuid,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

create trigger audit_clients  after insert or update or delete on public.clients         for each row execute function public.audit_row();
create trigger audit_sessions after insert or update or delete on public.tikane_sessions for each row execute function public.audit_row();
create trigger audit_members  after insert or update or delete on public.tikane_members  for each row execute function public.audit_row();
create trigger audit_groups   after insert or update or delete on public.sabotay_groups  for each row execute function public.audit_row();
create trigger audit_hands    after insert or update or delete on public.sabotay_hands   for each row execute function public.audit_row();
create trigger audit_ws       after update of business_name, plan, plan_expires_at, trial_ends_at
  on public.workspaces for each row execute function public.audit_row();

-- every change of the rules / end date keeps the previous version
create table public.rule_history (
  id            bigint generated always as identity primary key,
  workspace_id  uuid not null,
  ref_type      text not null,
  ref_id        uuid not null,
  old_rules     text,
  old_end_date  date,
  changed_by    uuid,
  changed_at    timestamptz not null default now()
);
create or replace function public.rules_history() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.rules is distinct from old.rules or new.end_date is distinct from old.end_date then
    insert into public.rule_history (workspace_id, ref_type, ref_id, old_rules, old_end_date, changed_by)
    values (old.workspace_id, tg_table_name, old.id, old.rules, old.end_date, auth.uid());
  end if;
  return new;
end $$;
create trigger rules_hist_s before update on public.tikane_sessions for each row execute function public.rules_history();
create trigger rules_hist_g before update on public.sabotay_groups  for each row execute function public.rules_history();

-- ---------- plan limits ---------------------------------------------
create or replace function public.enforce_quota() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_max int; v_n int;
begin
  perform 1 from public.workspaces where id = new.workspace_id for update;
  if not public.ws_is_writable(new.workspace_id) then raise exception 'workspace_readonly'; end if;
  if tg_table_name = 'tikane_sessions' then
    select p.max_tikane_month into v_max from public.workspaces w join public.plans p on p.code = w.plan where w.id = new.workspace_id;
    select count(*) into v_n from public.tikane_sessions
      where workspace_id = new.workspace_id and public.haiti_month(created_at) = public.haiti_month(now());
  else
    select p.max_sabotay_month into v_max from public.workspaces w join public.plans p on p.code = w.plan where w.id = new.workspace_id;
    select count(*) into v_n from public.sabotay_groups
      where workspace_id = new.workspace_id and public.haiti_month(created_at) = public.haiti_month(now());
  end if;
  if v_n >= v_max then raise exception 'quota_exceeded'; end if;
  return new;
end $$;
create trigger quota_s before insert on public.tikane_sessions for each row execute function public.enforce_quota();
create trigger quota_g before insert on public.sabotay_groups  for each row execute function public.enforce_quota();

-- a person can join a Ti Kane only if active and the session has not ended
create or replace function public.check_member() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_end date; v_status text;
begin
  select end_date into v_end from public.tikane_sessions where id = new.session_id;
  select status into v_status from public.clients where id = new.client_id;
  if v_status <> 'active' then raise exception 'client_suspended'; end if;
  if v_end is not null and public.haiti_today() > v_end then raise exception 'session_ended'; end if;
  return new;
end $$;
create trigger member_check before insert on public.tikane_members for each row execute function public.check_member();

-- ---------- workspace creation --------------------------------------
create or replace function public.create_workspace(p_business_name text) returns public.workspaces
language plpgsql security definer set search_path = public as $$
declare w public.workspaces;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  insert into public.workspaces (owner_id, business_name) values (auth.uid(), btrim(p_business_name))
  returning * into w;
  return w;
end $$;

-- platform administration (Biznis Nimerik only)
create or replace function public.admin_set_plan(p_ws uuid, p_plan text, p_expires timestamptz) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  update public.workspaces set plan = p_plan, plan_expires_at = p_expires where id = p_ws;
end $$;

-- ---------- Sabotay helpers -----------------------------------------
-- current round = first position that has not been paid out (null = finished)
create or replace function public.sabotay_current_cycle(p_group uuid) returns integer
language sql stable security definer set search_path = public as $$
  select min(h.position) from public.sabotay_hands h
  where h.group_id = p_group
    and not exists (select 1 from public.transactions t
                    where t.group_id = p_group and t.type = 'payout' and t.cycle = h.position
                      and not exists (select 1 from public.transactions r where r.reverses_id = t.id)) $$;

create or replace function public.sabotay_add_hands(p_group uuid, p_client uuid, p_count integer, p_position integer default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id(); g public.sabotay_groups; v_n int; v_pos int; c public.clients;
begin
  if v_ws is null then raise exception 'no_workspace'; end if;
  if not public.ws_is_writable(v_ws) then raise exception 'workspace_readonly'; end if;
  select * into g from public.sabotay_groups where id = p_group and workspace_id = v_ws;
  if not found then raise exception 'group_not_found'; end if;
  select * into c from public.clients where id = p_client and workspace_id = v_ws;
  if not found then raise exception 'client_not_found'; end if;
  if c.status <> 'active' then raise exception 'client_suspended'; end if;
  if p_count not between 1 and 20 then raise exception 'invalid_count'; end if;
  if g.end_date is not null and public.haiti_today() > g.end_date then raise exception 'group_ended'; end if;
  if exists (select 1 from public.transactions where group_id = p_group and type = 'contribution') then
    raise exception 'group_started';
  end if;
  select count(*) into v_n from public.sabotay_hands where group_id = p_group;
  v_pos := coalesce(p_position, v_n + 1);
  if v_pos not between 1 and v_n + 1 then raise exception 'invalid_position'; end if;
  update public.sabotay_hands set position = position + p_count where group_id = p_group and position >= v_pos;
  insert into public.sabotay_hands (workspace_id, group_id, client_id, position)
  select v_ws, p_group, p_client, v_pos + i from generate_series(0, p_count - 1) i;
end $$;

-- p_dir = -1 (earlier) or +1 (later); already-paid positions are locked
create or replace function public.sabotay_move_hand(p_hand uuid, p_dir integer) returns void
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id(); h public.sabotay_hands; v_n int; v_cur int; v_paid int; v_to int;
begin
  if v_ws is null then raise exception 'no_workspace'; end if;
  if not public.ws_is_writable(v_ws) then raise exception 'workspace_readonly'; end if;
  if p_dir not in (-1, 1) then raise exception 'invalid_direction'; end if;
  select * into h from public.sabotay_hands where id = p_hand and workspace_id = v_ws;
  if not found then raise exception 'hand_not_found'; end if;
  select count(*) into v_n from public.sabotay_hands where group_id = h.group_id;
  v_cur := public.sabotay_current_cycle(h.group_id);
  v_paid := coalesce(v_cur - 1, v_n);
  v_to := h.position + p_dir;
  if h.position <= v_paid or v_to <= v_paid or v_to > v_n then raise exception 'position_locked'; end if;
  update public.sabotay_hands set position = case when id = p_hand then v_to
                                                  when position = v_to then h.position end
  where group_id = h.group_id and (id = p_hand or position = v_to);
end $$;

-- ---------- THE way to write money (all rules live here) ------------
create or replace function public.record_transaction(
  p_type text, p_client_id uuid,
  p_session_id uuid default null, p_group_id uuid default null, p_hand_id uuid default null,
  p_amount_cents bigint default null, p_note text default null,
  p_client_ref uuid default null, p_occurred_at timestamptz default null,
  p_reverses_id uuid default null)
returns public.transactions
language plpgsql security definer set search_path = public as $$
declare
  v_ws uuid := public.my_workspace_id();
  v_today date := public.haiti_today();
  v_tx public.transactions; v_cl public.clients; v_s public.tikane_sessions; v_g public.sabotay_groups;
  v_orig public.transactions; v_h public.sabotay_hands;
  v_made int; v_expected bigint; v_bal bigint; v_n int; v_paid int;
  v_cid uuid := p_client_id; v_sid uuid; v_gid uuid; v_hid uuid; v_cyc int;
  v_cur text; v_amount bigint; v_effect bigint; v_done int; v_total int; v_seq bigint; v_at timestamptz;
begin
  if v_ws is null then raise exception 'no_workspace'; end if;
  if not public.ws_is_writable(v_ws) then raise exception 'workspace_readonly'; end if;

  perform 1 from public.workspaces where id = v_ws for update;           -- serialize this workspace
  if p_client_ref is not null then                                        -- offline sync: idempotent
    select * into v_tx from public.transactions where workspace_id = v_ws and client_ref = p_client_ref;
    if found then return v_tx; end if;
  end if;

  v_at := coalesce(p_occurred_at, now());
  if v_at > now() + interval '5 minutes' or v_at < now() - interval '14 days' then raise exception 'bad_time'; end if;

  if p_type = 'reversal' then
    select * into v_orig from public.transactions where id = p_reverses_id and workspace_id = v_ws;
    if not found then raise exception 'original_not_found'; end if;
    if v_orig.type = 'reversal' then raise exception 'cannot_reverse_a_reversal'; end if;
    if exists (select 1 from public.transactions where reverses_id = v_orig.id) then raise exception 'already_reversed'; end if;
    if v_orig.type = 'contribution' and exists (
         select 1 from public.transactions t
         where t.group_id = v_orig.group_id and t.type = 'payout' and t.cycle = v_orig.cycle
           and not exists (select 1 from public.transactions r where r.reverses_id = t.id)) then
      raise exception 'reverse_payout_first';
    end if;
    if v_orig.type = 'deposit' then
      select coalesce(sum(effect_cents), 0) into v_bal from public.transactions
        where workspace_id = v_ws and session_id = v_orig.session_id and client_id = v_orig.client_id;
      if v_bal - v_orig.amount_cents < 0 then raise exception 'balance_too_low'; end if;
    end if;
    v_cid := v_orig.client_id; v_sid := v_orig.session_id; v_gid := v_orig.group_id;
    v_hid := v_orig.hand_id; v_cyc := v_orig.cycle; v_cur := v_orig.currency;
    v_amount := v_orig.amount_cents; v_effect := -v_orig.effect_cents;

  elsif p_type = 'deposit' or p_type = 'withdrawal' then
    select * into v_cl from public.clients where id = p_client_id and workspace_id = v_ws;
    if not found then raise exception 'client_not_found'; end if;
    select * into v_s from public.tikane_sessions where id = p_session_id and workspace_id = v_ws;
    if not found then raise exception 'session_not_found'; end if;
    if not exists (select 1 from public.tikane_members where session_id = v_s.id and client_id = v_cl.id) then
      raise exception 'not_a_member';
    end if;
    select count(*) into v_made from public.transactions t
      where t.workspace_id = v_ws and t.session_id = v_s.id and t.client_id = v_cl.id and t.type = 'deposit'
        and not exists (select 1 from public.transactions r where r.reverses_id = t.id);
    select coalesce(sum(effect_cents), 0) into v_bal from public.transactions
      where workspace_id = v_ws and session_id = v_s.id and client_id = v_cl.id;
    v_sid := v_s.id; v_cur := v_s.currency;
    if p_type = 'deposit' then
      if v_cl.status <> 'active' then raise exception 'client_suspended'; end if;
      if v_s.end_date is not null and v_today > v_s.end_date then raise exception 'session_ended'; end if;
      if v_made >= v_s.deposits_target then raise exception 'deposits_complete'; end if;
      v_expected := case when v_s.kind = 'fixed' then v_s.base_cents else v_s.base_cents * (v_made + 1) end;
      if p_amount_cents is not null and p_amount_cents <> v_expected then raise exception 'wrong_amount'; end if;
      v_amount := v_expected; v_effect := v_amount; v_done := v_made + 1; v_total := v_s.deposits_target;
    else
      if v_s.withdrawal_policy = 'completed' and v_made < v_s.deposits_target then raise exception 'withdrawal_not_allowed'; end if;
      if v_s.withdrawal_policy = 'date' and v_today < v_s.withdrawal_date then raise exception 'withdrawal_not_allowed'; end if;
      if p_amount_cents is null or p_amount_cents <= 0 then raise exception 'invalid_amount'; end if;
      if p_amount_cents > v_bal then raise exception 'insufficient_balance'; end if;
      v_amount := p_amount_cents; v_effect := -v_amount; v_done := v_made; v_total := v_s.deposits_target;
    end if;

  elsif p_type = 'contribution' or p_type = 'payout' then
    select * into v_g from public.sabotay_groups where id = p_group_id and workspace_id = v_ws;
    if not found then raise exception 'group_not_found'; end if;
    v_cyc := public.sabotay_current_cycle(v_g.id);
    if v_cyc is null then raise exception 'group_finished'; end if;
    v_gid := v_g.id; v_cur := v_g.currency;
    select count(*) into v_n from public.sabotay_hands where group_id = v_g.id;
    if p_type = 'contribution' then
      if v_g.end_date is not null and v_today > v_g.end_date then raise exception 'group_ended'; end if;
      select * into v_h from public.sabotay_hands where id = p_hand_id and group_id = v_g.id and client_id = p_client_id;
      if not found then raise exception 'hand_not_found'; end if;
      select * into v_cl from public.clients where id = p_client_id and workspace_id = v_ws;
      if v_cl.status <> 'active' then raise exception 'client_suspended'; end if;
      if exists (select 1 from public.transactions t where t.group_id = v_g.id and t.type = 'contribution'
                   and t.hand_id = v_h.id and t.cycle = v_cyc
                   and not exists (select 1 from public.transactions r where r.reverses_id = t.id)) then
        raise exception 'already_paid';
      end if;
      select count(distinct t.hand_id) into v_paid from public.transactions t
        where t.group_id = v_g.id and t.type = 'contribution' and t.cycle = v_cyc
          and not exists (select 1 from public.transactions r where r.reverses_id = t.id);
      v_hid := v_h.id; v_amount := v_g.amount_cents; v_effect := v_amount; v_done := v_paid + 1; v_total := v_n;
    else
      select count(distinct t.hand_id) into v_paid from public.transactions t
        where t.group_id = v_g.id and t.type = 'contribution' and t.cycle = v_cyc
          and not exists (select 1 from public.transactions r where r.reverses_id = t.id);
      if v_paid < v_n then raise exception 'contributions_missing'; end if;
      select * into v_h from public.sabotay_hands where group_id = v_g.id and position = v_cyc;
      v_hid := v_h.id; v_cid := v_h.client_id; v_amount := v_g.amount_cents * v_n; v_effect := -v_amount;
      v_done := v_cyc; v_total := v_n;
    end if;
  else
    raise exception 'invalid_type';
  end if;

  -- balance after this entry (per person in a Ti Kane, per group in a Sabotay)
  if v_sid is not null then
    select coalesce(sum(effect_cents), 0) + v_effect into v_bal from public.transactions
      where workspace_id = v_ws and session_id = v_sid and client_id = v_cid;
  else
    select coalesce(sum(effect_cents), 0) + v_effect into v_bal from public.transactions
      where workspace_id = v_ws and group_id = v_gid;
  end if;
  if p_type = 'reversal' then v_done := null; v_total := null; end if;

  update public.workspaces set receipt_seq = receipt_seq + 1 where id = v_ws returning receipt_seq into v_seq;

  insert into public.transactions (workspace_id, client_id, type, currency, amount_cents, effect_cents,
      session_id, group_id, hand_id, cycle, reverses_id, note, occurred_at, created_by, client_ref,
      receipt_seq, receipt_no, verify_code, balance_after_cents, progress_done, progress_total)
  values (v_ws, v_cid, p_type, v_cur, v_amount, v_effect, v_sid, v_gid, v_hid, v_cyc, p_reverses_id,
      left(btrim(p_note), 200), v_at, auth.uid(), p_client_ref, v_seq,
      'BNK-' || to_char(v_at at time zone 'America/Port-au-Prince', 'YYYYMMDD') || '-' || lpad(v_seq::text, 6, '0'),
      upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
      v_bal, v_done, v_total)
  returning * into v_tx;
  return v_tx;
end $$;

-- ---------- statement of an account (what the client follows) --------
create or replace function public.client_statement(p_client uuid, p_session uuid default null, p_group uuid default null)
returns table (occurred_at timestamptz, type text, currency text, amount_cents bigint, effect_cents bigint,
               balance_after_cents bigint, progress_done int, progress_total int, receipt_no text, reversed boolean)
language sql stable security invoker as $$
  select t.occurred_at, t.type, t.currency, t.amount_cents, t.effect_cents, t.balance_after_cents,
         t.progress_done, t.progress_total, t.receipt_no,
         exists (select 1 from public.transactions r where r.reverses_id = t.id)
  from public.transactions t
  where t.client_id = p_client
    and (p_session is null or t.session_id = p_session)
    and (p_group   is null or t.group_id   = p_group)
  order by t.occurred_at, t.created_at $$;

-- ---------- private links for participants --------------------------
create table public.participant_links (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id    uuid not null,
  token_hash   text not null unique,          -- only a hash is stored
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  revoked_at   timestamptz,
  last_seen_at timestamptz,
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id)
);

-- returns the secret link token ONCE; it cannot be read again
create or replace function public.create_participant_link(p_client uuid, p_days integer default 365) returns text
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id(); v_token text;
begin
  if v_ws is null then raise exception 'no_workspace'; end if;
  if not public.ws_is_writable(v_ws) then raise exception 'workspace_readonly'; end if;
  if not exists (select 1 from public.workspaces w join public.plans p on p.code = w.plan
                 where w.id = v_ws and p.participant_links) then raise exception 'links_not_in_plan'; end if;
  if not exists (select 1 from public.clients where id = p_client and workspace_id = v_ws) then raise exception 'client_not_found'; end if;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.participant_links (workspace_id, client_id, token_hash, expires_at)
  values (v_ws, p_client, encode(sha256(convert_to(v_token, 'utf8')), 'hex'), now() + make_interval(days => least(greatest(p_days, 1), 730)));
  return v_token;
end $$;

create or replace function public.revoke_participant_link(p_link uuid) returns void
language sql security definer set search_path = public as $$
  update public.participant_links set revoked_at = now()
  where id = p_link and workspace_id = public.my_workspace_id() and revoked_at is null $$;

-- public, read-only view for the participant (anon key + secret token)
create or replace function public.participant_portal(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l public.participant_links; c public.clients; w public.workspaces; v_ok boolean;
begin
  select * into l from public.participant_links
    where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'utf8')), 'hex')
      and revoked_at is null and expires_at > now();
  if not found then return null; end if;
  select * into w from public.workspaces where id = l.workspace_id;
  select p.participant_links into v_ok from public.plans p where p.code = w.plan;
  if not v_ok then return jsonb_build_object('error', 'links_not_in_plan'); end if;
  select * into c from public.clients where id = l.client_id;
  update public.participant_links set last_seen_at = now() where id = l.id;

  return jsonb_build_object(
    'business', w.business_name, 'client', c.name, 'as_of', now(),
    'tikane', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', s.name, 'kind', s.kind, 'currency', s.currency, 'target', s.deposits_target,
        'start_date', s.start_date, 'end_date', s.end_date, 'rules', s.rules,
        'done', (select count(*) from public.transactions t where t.session_id = s.id and t.client_id = c.id
                  and t.type = 'deposit' and not exists (select 1 from public.transactions r where r.reverses_id = t.id)),
        'balance_cents', (select coalesce(sum(t.effect_cents), 0) from public.transactions t where t.session_id = s.id and t.client_id = c.id),
        'transactions', (select coalesce(jsonb_agg(jsonb_build_object('at', x.occurred_at, 'type', x.type,
                'amount_cents', x.amount_cents, 'receipt_no', x.receipt_no, 'balance_after_cents', x.balance_after_cents,
                'done', x.progress_done, 'total', x.progress_total,
                'reversed', exists (select 1 from public.transactions r where r.reverses_id = x.id)) order by x.occurred_at desc), '[]'::jsonb)
              from (select * from public.transactions t where t.session_id = s.id and t.client_id = c.id
                    order by t.occurred_at desc limit 100) x)
      ) order by s.created_at)
      from public.tikane_members m join public.tikane_sessions s on s.id = m.session_id
      where m.client_id = c.id), '[]'::jsonb),
    'sabotay', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', g.name, 'currency', g.currency, 'amount_cents', g.amount_cents,
        'start_date', g.start_date, 'end_date', g.end_date, 'rules', g.rules,
        'round', public.sabotay_current_cycle(g.id),
        'total_hands', (select count(*) from public.sabotay_hands h2 where h2.group_id = g.id),
        'hands', (select coalesce(jsonb_agg(jsonb_build_object('position', h.position,
                'received', exists (select 1 from public.transactions t where t.group_id = g.id and t.type = 'payout'
                  and t.cycle = h.position and not exists (select 1 from public.transactions r where r.reverses_id = t.id))) order by h.position), '[]'::jsonb)
              from public.sabotay_hands h where h.group_id = g.id and h.client_id = c.id),
        'transactions', (select coalesce(jsonb_agg(jsonb_build_object('at', x.occurred_at, 'type', x.type,
                'amount_cents', x.amount_cents, 'receipt_no', x.receipt_no, 'cycle', x.cycle,
                'reversed', exists (select 1 from public.transactions r where r.reverses_id = x.id)) order by x.occurred_at desc), '[]'::jsonb)
              from (select * from public.transactions t where t.group_id = g.id and t.client_id = c.id
                    order by t.occurred_at desc limit 100) x)
      ) order by g.created_at)
      from public.sabotay_groups g
      where exists (select 1 from public.sabotay_hands h where h.group_id = g.id and h.client_id = c.id)), '[]'::jsonb));
end $$;

-- anyone holding a receipt can check it is real (receipt number + code)
create or replace function public.verify_receipt(p_receipt_no text, p_code text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('valid', true, 'business', w.business_name, 'receipt_no', t.receipt_no,
         'at', t.occurred_at, 'type', t.type, 'amount_cents', t.amount_cents, 'currency', t.currency,
         'client', split_part(c.name, ' ', 1))
  from public.transactions t
  join public.workspaces w on w.id = t.workspace_id
  join public.clients c on c.id = t.client_id
  where t.receipt_no = p_receipt_no and t.verify_code = upper(btrim(p_code)) limit 1 $$;

-- ---------- row level security --------------------------------------
alter table public.plans             enable row level security;
alter table public.workspaces        enable row level security;
alter table public.platform_admins   enable row level security;
alter table public.clients           enable row level security;
alter table public.tikane_sessions   enable row level security;
alter table public.tikane_members    enable row level security;
alter table public.sabotay_groups    enable row level security;
alter table public.sabotay_hands     enable row level security;
alter table public.transactions      enable row level security;
alter table public.audit_log         enable row level security;
alter table public.rule_history      enable row level security;
alter table public.participant_links enable row level security;

create policy plans_read on public.plans for select to anon, authenticated using (true);
create policy ws_read    on public.workspaces for select to authenticated
  using (owner_id = auth.uid() or public.is_platform_admin());
create policy ws_update  on public.workspaces for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

do $$ declare t text; begin
  foreach t in array array['clients','tikane_sessions','tikane_members','sabotay_groups'] loop
    execute format('create policy %I_sel on public.%I for select to authenticated using (workspace_id = public.my_workspace_id())', t, t);
    execute format('create policy %I_ins on public.%I for insert to authenticated with check (workspace_id = public.my_workspace_id() and public.ws_is_writable(workspace_id))', t, t);
  end loop;
  foreach t in array array['clients','tikane_sessions','sabotay_groups'] loop
    execute format('create policy %I_upd on public.%I for update to authenticated using (workspace_id = public.my_workspace_id() and public.ws_is_writable(workspace_id)) with check (workspace_id = public.my_workspace_id())', t, t);
  end loop;
  foreach t in array array['sabotay_hands','transactions','audit_log','rule_history','participant_links'] loop
    execute format('create policy %I_sel on public.%I for select to authenticated using (workspace_id = public.my_workspace_id())', t, t);
  end loop;
end $$;
-- note: there is NO delete policy anywhere: nothing is silently deleted.

-- ---------- privileges ----------------------------------------------
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
do $$ declare r record; begin
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f' loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end $$;

grant select on public.plans to anon, authenticated;
grant select on public.workspaces, public.clients, public.tikane_sessions, public.tikane_members,
                public.sabotay_groups, public.sabotay_hands, public.transactions,
                public.audit_log, public.rule_history to authenticated;
grant select (id, workspace_id, client_id, created_at, expires_at, revoked_at, last_seen_at)
  on public.participant_links to authenticated;               -- token_hash is never exposed
grant update (business_name) on public.workspaces to authenticated;
grant insert, update on public.clients to authenticated;
grant insert, update on public.tikane_sessions, public.sabotay_groups to authenticated;
grant insert on public.tikane_members to authenticated;

grant execute on function public.my_workspace_id(), public.is_platform_admin(), public.ws_is_writable(uuid),
  public.haiti_today(), public.haiti_month(timestamptz),
  public.create_workspace(text), public.record_transaction(text, uuid, uuid, uuid, uuid, bigint, text, uuid, timestamptz, uuid),
  public.sabotay_add_hands(uuid, uuid, integer, integer), public.sabotay_move_hand(uuid, integer),
  public.client_statement(uuid, uuid, uuid), public.create_participant_link(uuid, integer),
  public.revoke_participant_link(uuid), public.admin_set_plan(uuid, text, timestamptz),
  public.sabotay_current_cycle(uuid)
  to authenticated;
grant execute on function public.participant_portal(text), public.verify_receipt(text, text) to anon, authenticated;
