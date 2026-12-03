-- =====================================================================
-- Epay: individual savings accounts (deposits, withdrawals, monthly interest, statement).
-- (run AFTER 20261203140000_pay_link_only.sql)
--
-- Rules (same as src/lib/domain/savings.ts):
--   * one account = one person, one currency, a number EP-000001 given by the server
--   * deposit any amount; withdraw at most the balance (never below zero); no hidden fee
--   * interest (optional, yearly rate set on the account, at most 20 %) is credited for a FINISHED month:
--       average daily balance of the month (Haiti days) x yearly rate x days of the month / 365, rounded to the cent;
--       nothing when the average is below the account's minimum balance for interest.
--     Crediting a month twice is impossible (one row per account and month).
--   * closing: only with a zero balance (withdraw everything first); a closed account is final
-- =====================================================================

create or replace function public.available_modules() returns text[]
language sql immutable as $$ select array['tikane','sabotay','solidarite','kredi','epay'] $$;

alter table public.workspaces add column if not exists sav_seq bigint not null default 0;

create table if not exists public.sav_accounts (
  id                  uuid primary key default gen_random_uuid(),
  workspace_id        uuid not null references public.workspaces(id),
  client_id           uuid not null,
  account_no          text not null,
  currency            text not null check (currency in ('HTG','USD')),
  rate_bp             integer not null default 0 check (rate_bp between 0 and 2000),        -- yearly, 400 = 4 % per year
  min_interest_cents  bigint not null default 0 check (min_interest_cents >= 0),
  status              text not null default 'active' check (status in ('active','closed')),
  note                text not null default '' check (char_length(note) <= 200),
  opened_at           timestamptz not null default now(),
  closed_at           timestamptz,
  created_by          uuid not null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (id, workspace_id),
  unique (workspace_id, account_no),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id)
);
create table if not exists public.sav_interest (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id),
  account_id    uuid not null,
  month         text not null check (month ~ '^\d{4}-\d{2}$'),
  avg_cents     bigint not null,
  amount_cents  bigint not null check (amount_cents >= 0),
  tx_id         uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (account_id, month),
  foreign key (account_id, workspace_id) references public.sav_accounts (id, workspace_id)
);
create index if not exists sav_acc_ws_upd on public.sav_accounts (workspace_id, updated_at);
create index if not exists sav_acc_client on public.sav_accounts (client_id);
create index if not exists sav_int_ws_upd on public.sav_interest (workspace_id, updated_at);
do $$ declare t text; begin
  foreach t in array array['sav_accounts','sav_interest'] loop
    execute format('drop trigger if exists zzz_touch on public.%I', t);
    execute format('create trigger zzz_touch before insert or update on public.%I for each row execute function public.touch_updated_at()', t);
    execute format('drop trigger if exists audit_%s on public.%I', t, t);
    execute format('create trigger audit_%s after insert or update on public.%I for each row execute function public.audit_row()', t, t);
  end loop;
end $$;

-- ---------- money: 3 new transaction types ----------
alter table public.transactions add column if not exists sav_account_id uuid;
alter table public.transactions drop constraint if exists tx_type_ok;
alter table public.transactions add constraint tx_type_ok check (type in ('deposit','withdrawal','contribution','payout','reversal','sol_in','sol_aid','loan_out','loan_in','sav_in','sav_out','sav_int'));
alter table public.transactions drop constraint if exists tx_shape_ok;
alter table public.transactions add constraint tx_shape_ok check (
     (type in ('deposit','withdrawal') and session_id is not null and group_id is null and fund_id is null and loan_id is null and sav_account_id is null)
  or (type in ('contribution','payout') and group_id is not null and session_id is null and fund_id is null and loan_id is null and sav_account_id is null
      and hand_id is not null and cycle is not null)
  or (type = 'sol_in'  and fund_id is not null and session_id is null and group_id is null and loan_id is null and sav_account_id is null)
  or (type = 'sol_aid' and fund_id is not null and session_id is null and group_id is null and loan_id is null and sav_account_id is null and sol_request_id is not null)
  or (type in ('loan_out','loan_in') and loan_id is not null and session_id is null and group_id is null and fund_id is null and sav_account_id is null)
  or (type in ('sav_in','sav_out','sav_int') and sav_account_id is not null and session_id is null and group_id is null and fund_id is null and loan_id is null)
  or (type = 'reversal' and reverses_id is not null) );
alter table public.transactions drop constraint if exists tx_sav_fk;
alter table public.transactions add constraint tx_sav_fk foreign key (sav_account_id, workspace_id) references public.sav_accounts (id, workspace_id);
create index if not exists tx_sav on public.transactions (sav_account_id, occurred_at) where sav_account_id is not null;

create or replace function public.sav_balance(p_account uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(sum(effect_cents), 0)::bigint from public.transactions where sav_account_id = p_account $$;

create or replace function public.sav_ws() returns uuid
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id();
begin
  if v_ws is null then raise exception 'no_workspace'; end if;
  if not public.ws_is_writable(v_ws) then raise exception 'workspace_readonly'; end if;
  perform 1 from public.workspaces where id = v_ws for update;
  return v_ws;
end $$;

create or replace function public.sav_insert_tx(p_ws uuid, a public.sav_accounts, p_type text, p_amount bigint, p_effect bigint, p_at timestamptz, p_ref uuid, p_note text)
returns public.transactions
language plpgsql security definer set search_path = public as $$
declare v_seq bigint; v_tx public.transactions; v_bal bigint := public.sav_balance(a.id) + p_effect;
begin
  if v_bal < 0 then raise exception 'insufficient_balance'; end if;
  update public.workspaces set receipt_seq = receipt_seq + 1 where id = p_ws returning receipt_seq into v_seq;
  insert into public.transactions (workspace_id, client_id, type, currency, amount_cents, effect_cents, fee_cents, sav_account_id, note, occurred_at, created_by, client_ref,
      receipt_seq, receipt_no, verify_code, balance_after_cents)
  values (p_ws, a.client_id, p_type, a.currency, p_amount, p_effect, 0, a.id, left(btrim(p_note), 200), p_at, auth.uid(), p_ref, v_seq,
      'BNK-' || to_char(p_at at time zone 'America/Port-au-Prince', 'YYYYMMDD') || '-' || lpad(v_seq::text, 6, '0'),
      upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), v_bal)
  returning * into v_tx;
  return v_tx;
end $$;

-- ---------- open an account (online, the number comes from the server) ----------
create or replace function public.sav_open(p_id uuid, p_client uuid, p_currency text, p_rate_bp integer, p_min_interest bigint, p_note text default '')
returns public.sav_accounts
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.sav_ws(); c public.clients; a public.sav_accounts; v_n bigint;
begin
  if not public.my_ws_has_module('epay') then raise exception 'module_off'; end if;
  perform public.rate_limit('sav-open', 60, v_ws::text);
  select * into a from public.sav_accounts where id = p_id and workspace_id = v_ws;
  if found then return a; end if;
  select * into c from public.clients where id = p_client and workspace_id = v_ws;
  if not found then raise exception 'client_not_found'; end if;
  if c.status <> 'active' then raise exception 'client_suspended'; end if;
  if p_currency not in ('HTG','USD') or p_rate_bp is null or p_rate_bp not between 0 and 2000 or p_min_interest is null or p_min_interest < 0 then raise exception 'invalid_input'; end if;
  update public.workspaces set sav_seq = sav_seq + 1 where id = v_ws returning sav_seq into v_n;
  insert into public.sav_accounts (id, workspace_id, client_id, account_no, currency, rate_bp, min_interest_cents, note, created_by)
  values (p_id, v_ws, c.id, 'EP-' || lpad(v_n::text, 6, '0'), p_currency, p_rate_bp, p_min_interest, btrim(coalesce(p_note, '')), auth.uid())
  returning * into a;
  return a;
end $$;

-- ---------- deposit / withdrawal (work offline: replayed with the same client_ref) ----------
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
    if c.status <> 'active' then raise exception 'client_suspended'; end if;      -- money owed can always leave, new money only for active people
  end if;
  return public.sav_insert_tx(v_ws, a, p_type, p_amount, case when p_type = 'sav_in' then p_amount else -p_amount end, v_at, p_client_ref, p_note);
end $$;

-- average of the end-of-day balances of a month (Haiti days)
create or replace function public.sav_avg_balance(p_account uuid, p_month text) returns bigint
language sql stable security definer set search_path = public as $$
  with d as (select generate_series(to_date(p_month || '-01', 'YYYY-MM-DD'), (to_date(p_month || '-01', 'YYYY-MM-DD') + interval '1 month - 1 day')::date, interval '1 day')::date as dd)
  select round(avg((select coalesce(sum(t.effect_cents), 0) from public.transactions t
                    where t.sav_account_id = p_account and (t.occurred_at at time zone 'America/Port-au-Prince')::date <= d.dd)))::bigint
  from d $$;

-- ---------- credit the interest of a finished month for every active account ----------
create or replace function public.sav_post_interest(p_month text) returns integer
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.sav_ws(); a public.sav_accounts; v_avg bigint; v_days int; v_int bigint; v_n int := 0; v_tx public.transactions; v_at timestamptz;
begin
  if p_month !~ '^\d{4}-\d{2}$' or p_month >= to_char(public.haiti_month(now()), 'YYYY-MM') then raise exception 'month_not_finished'; end if;
  v_days := extract(day from (to_date(p_month || '-01', 'YYYY-MM-DD') + interval '1 month - 1 day'))::int;
  -- the credit is dated at the very end of that month (Haiti time), so statements stay in order
  v_at := ((to_date(p_month || '-01', 'YYYY-MM-DD') + interval '1 month')::timestamp - interval '1 second') at time zone 'America/Port-au-Prince';
  for a in select * from public.sav_accounts where workspace_id = v_ws and status = 'active' and rate_bp > 0
             and opened_at < (to_date(p_month || '-01', 'YYYY-MM-DD') + interval '1 month')::timestamp at time zone 'America/Port-au-Prince' loop
    continue when exists (select 1 from public.sav_interest where account_id = a.id and month = p_month);
    v_avg := public.sav_avg_balance(a.id, p_month);
    v_int := case when v_avg >= a.min_interest_cents and v_avg > 0 then round(v_avg::numeric * a.rate_bp / 10000 * v_days / 365)::bigint else 0 end;
    v_tx := null;
    if v_int > 0 then v_tx := public.sav_insert_tx(v_ws, a, 'sav_int', v_int, v_int, v_at, null, p_month); end if;
    insert into public.sav_interest (workspace_id, account_id, month, avg_cents, amount_cents, tx_id) values (v_ws, a.id, p_month, v_avg, v_int, v_tx.id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create or replace function public.sav_close(p_account uuid) returns public.sav_accounts
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.sav_ws(); a public.sav_accounts;
begin
  select * into a from public.sav_accounts where id = p_account and workspace_id = v_ws for update;
  if not found then raise exception 'not_found'; end if;
  if a.status <> 'active' then raise exception 'account_closed'; end if;
  if public.sav_balance(a.id) <> 0 then raise exception 'balance_not_zero'; end if;
  update public.sav_accounts set status = 'closed', closed_at = now() where id = a.id returning * into a;
  return a;
end $$;

-- reversal of a deposit / withdrawal (mistake): stays on the account, never below zero, not on a closed account; interest is never reversed
create or replace function public.sav_reversal() returns trigger
language plpgsql as $$
declare o public.transactions; a public.sav_accounts; v_bal bigint;
begin
  if new.type <> 'reversal' then return new; end if;
  select * into o from public.transactions where id = new.reverses_id;
  if o.sav_account_id is null then return new; end if;
  if o.type = 'sav_int' then raise exception 'interest_cannot_be_reversed'; end if;
  select * into a from public.sav_accounts where id = o.sav_account_id;
  if a.status <> 'active' then raise exception 'account_closed'; end if;
  v_bal := public.sav_balance(o.sav_account_id) - o.effect_cents;
  if v_bal < 0 then raise exception 'balance_too_low'; end if;
  new.sav_account_id := o.sav_account_id; new.balance_after_cents := v_bal;
  return new;
end $$;
drop trigger if exists b_sav_reversal on public.transactions;
create trigger b_sav_reversal before insert on public.transactions for each row execute function public.sav_reversal();

-- ---------- RLS + privileges ----------
alter table public.sav_accounts enable row level security;
alter table public.sav_interest enable row level security;
revoke all on public.sav_accounts, public.sav_interest from anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['sav_accounts','sav_interest'] loop
    execute format('drop policy if exists %I_sel on public.%I', t, t);
    execute format('create policy %I_sel on public.%I for select to authenticated using (workspace_id = (select public.my_workspace_id()))', t, t);
  end loop;
end $$;
grant select on public.sav_accounts, public.sav_interest to authenticated;

revoke all on function public.sav_balance(uuid), public.sav_ws(), public.sav_insert_tx(uuid, public.sav_accounts, text, bigint, bigint, timestamptz, uuid, text),
  public.sav_avg_balance(uuid, text), public.sav_reversal() from public, anon, authenticated;
revoke all on function public.sav_open(uuid, uuid, text, integer, bigint, text), public.sav_move(uuid, text, bigint, uuid, timestamptz, text),
  public.sav_post_interest(text), public.sav_close(uuid) from public, anon;
grant execute on function public.sav_open(uuid, uuid, text, integer, bigint, text), public.sav_move(uuid, text, bigint, uuid, timestamptz, text),
  public.sav_post_interest(text), public.sav_close(uuid) to authenticated;
