-- =====================================================================
-- Mikwo-kredi: loans, repayment schedule, repayments, late penalties, portfolio quality.
-- (run AFTER 20261203120000_module_gates_sol_proofs.sql)
--
-- Responsible-lending rules (client protection; same rules as src/lib/domain/loans.ts):
--   * the schedule is computed and stored by the SERVER when the loan is disbursed (no one can type it)
--   * interest: 'declining' (on the remaining balance, equal installments) or 'flat' (on the first amount);
--     the app always shows the real yearly cost (APR / TEG) including the opening fee
--   * monthly rate at most 10 %, opening fee at most 10 % of the loan, 1 to 104 installments, at most 3 years
--   * a repayment pays, in order: penalties, then each installment (its interest, then its principal)
--   * a late penalty is a fixed amount set on the loan, at most once per installment, only after the grace days
--   * only the LAST repayment can be reversed (a mistake); a disbursement is undone only by cancelling a loan
--     that has no repayment; a write-off needs a reason
-- =====================================================================

-- ---------- the module becomes available ----------
create or replace function public.available_modules() returns text[]
language sql immutable as $$ select array['tikane','sabotay','solidarite','kredi'] $$;

-- ---------- tables ----------
create table if not exists public.loans (
  id                  uuid primary key default gen_random_uuid(),
  workspace_id        uuid not null references public.workspaces(id),
  client_id           uuid not null,
  guarantor_client_id uuid,
  group_name          text check (char_length(group_name) <= 60),
  currency            text not null check (currency in ('HTG','USD')),
  principal_cents     bigint not null check (principal_cents > 0 and principal_cents <= 10000000000),
  fee_cents           bigint not null default 0 check (fee_cents >= 0),
  rate_bp             integer not null check (rate_bp between 0 and 1000),          -- monthly rate, 300 = 3 % per month
  method              text not null check (method in ('declining','flat')),
  frequency           text not null check (frequency in ('weekly','biweekly','monthly')),
  installments        integer not null check (installments between 1 and 104),
  first_due           date not null,
  grace_days          integer not null default 0 check (grace_days between 0 and 30),
  late_fee_cents      bigint not null default 0 check (late_fee_cents >= 0),
  purpose             text not null default '' check (char_length(purpose) <= 300),
  capacity_cents      bigint check (capacity_cents is null or capacity_cents >= 0),  -- client's free cash per month, declared
  status              text not null default 'active' check (status in ('active','paid','written_off','cancelled')),
  closed_at           timestamptz,
  close_note          text check (char_length(close_note) <= 300),
  created_by          uuid not null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (id, workspace_id),
  constraint loan_fee_ok check (fee_cents * 10 <= principal_cents),
  constraint loan_guarantor_ok check (guarantor_client_id is null or guarantor_client_id <> client_id),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id),
  foreign key (guarantor_client_id, workspace_id) references public.clients (id, workspace_id)
);
create table if not exists public.loan_installments (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id),
  loan_id         uuid not null,
  n               integer not null check (n >= 1),
  due_date        date not null,
  principal_cents bigint not null check (principal_cents >= 0),
  interest_cents  bigint not null check (interest_cents >= 0),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (loan_id, n),
  foreign key (loan_id, workspace_id) references public.loans (id, workspace_id)
);
create table if not exists public.loan_penalties (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id),
  loan_id      uuid not null,
  n            integer not null,
  amount_cents bigint not null check (amount_cents > 0),
  created_by   uuid not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (loan_id, n),
  foreign key (loan_id, workspace_id) references public.loans (id, workspace_id)
);
create index if not exists loans_ws_upd   on public.loans (workspace_id, updated_at);
create index if not exists loans_client   on public.loans (client_id);
create index if not exists loans_guar     on public.loans (guarantor_client_id) where guarantor_client_id is not null;
create index if not exists linst_ws_upd   on public.loan_installments (workspace_id, updated_at);
create index if not exists lpen_ws_upd    on public.loan_penalties (workspace_id, updated_at);

do $$ declare t text; begin
  foreach t in array array['loans','loan_installments','loan_penalties'] loop
    execute format('drop trigger if exists zzz_touch on public.%I', t);
    execute format('create trigger zzz_touch before insert or update on public.%I for each row execute function public.touch_updated_at()', t);
    execute format('drop trigger if exists audit_%s on public.%I', t, t);
    execute format('create trigger audit_%s after insert or update on public.%I for each row execute function public.audit_row()', t, t);
  end loop;
end $$;

-- ---------- money: 2 new transaction types ----------
alter table public.transactions add column if not exists loan_id uuid;
alter table public.transactions add column if not exists loan_principal_cents bigint;
alter table public.transactions add column if not exists loan_interest_cents bigint;
alter table public.transactions add column if not exists loan_penalty_cents bigint;
alter table public.transactions drop constraint if exists tx_type_ok;
alter table public.transactions add constraint tx_type_ok check (type in ('deposit','withdrawal','contribution','payout','reversal','sol_in','sol_aid','loan_out','loan_in'));
alter table public.transactions drop constraint if exists tx_shape_ok;
alter table public.transactions add constraint tx_shape_ok check (
     (type in ('deposit','withdrawal') and session_id is not null and group_id is null and fund_id is null and loan_id is null)
  or (type in ('contribution','payout') and group_id is not null and session_id is null and fund_id is null and loan_id is null
      and hand_id is not null and cycle is not null)
  or (type = 'sol_in'  and fund_id is not null and session_id is null and group_id is null and loan_id is null)
  or (type = 'sol_aid' and fund_id is not null and session_id is null and group_id is null and loan_id is null and sol_request_id is not null)
  or (type in ('loan_out','loan_in') and loan_id is not null and session_id is null and group_id is null and fund_id is null)
  or (type = 'reversal' and reverses_id is not null) );
alter table public.transactions drop constraint if exists tx_loan_fk;
alter table public.transactions add constraint tx_loan_fk foreign key (loan_id, workspace_id) references public.loans (id, workspace_id);
create index if not exists tx_loan on public.transactions (loan_id, occurred_at) where loan_id is not null;

-- ---------- schedule (the only place it is computed) ----------
create or replace function public.loan_periods_per_year(p_freq text) returns integer
language sql immutable as $$ select case p_freq when 'weekly' then 52 when 'biweekly' then 26 else 12 end $$;

create or replace function public.loan_build_schedule(p_loan public.loans) returns void
language plpgsql security definer set search_path = public as $$
declare
  r numeric := p_loan.rate_bp::numeric / 10000 * 12 / public.loan_periods_per_year(p_loan.frequency);
  n int := p_loan.installments; p bigint := p_loan.principal_cents; bal bigint := p_loan.principal_cents;
  pmt bigint; i int; v_int bigint; v_pr bigint; v_due date;
begin
  if p_loan.method = 'declining' then
    pmt := case when r = 0 then ceil(p::numeric / n)::bigint else round(p * r / (1 - power(1 + r, -n)))::bigint end;
  end if;
  for i in 1..n loop
    v_due := case p_loan.frequency when 'weekly' then p_loan.first_due + (i - 1) * 7
                                   when 'biweekly' then p_loan.first_due + (i - 1) * 14
                                   else (p_loan.first_due + make_interval(months => i - 1))::date end;
    if p_loan.method = 'declining' then
      v_int := round(bal * r)::bigint;
      v_pr := case when i = n then bal else least(bal, greatest(0, pmt - v_int)) end;
    else
      v_int := round(p * r)::bigint;
      v_pr := case when i = n then bal else p / n end;
    end if;
    bal := bal - v_pr;
    insert into public.loan_installments (workspace_id, loan_id, n, due_date, principal_cents, interest_cents)
    values (p_loan.workspace_id, p_loan.id, i, v_due, v_pr, v_int);
  end loop;
end $$;

-- what has been paid so far (repayments not reversed)
create or replace function public.loan_paid(p_loan uuid, out principal bigint, out interest bigint, out penalty bigint)
language sql stable security definer set search_path = public as $$
  select coalesce(sum(t.loan_principal_cents), 0)::bigint, coalesce(sum(t.loan_interest_cents), 0)::bigint, coalesce(sum(t.loan_penalty_cents), 0)::bigint
  from public.transactions t
  where t.loan_id = p_loan and t.type = 'loan_in' and not exists (select 1 from public.transactions x where x.reverses_id = t.id) $$;

-- total still owed (installments + penalties - paid)
create or replace function public.loan_remaining(p_loan uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select (select coalesce(sum(principal_cents + interest_cents), 0) from public.loan_installments where loan_id = p_loan)
       + (select coalesce(sum(amount_cents), 0) from public.loan_penalties where loan_id = p_loan)
       - (select principal + interest + penalty from public.loan_paid(p_loan)) $$;

create or replace function public.kredi_ws() returns uuid
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id();
begin
  if v_ws is null then raise exception 'no_workspace'; end if;
  if not public.ws_is_writable(v_ws) then raise exception 'workspace_readonly'; end if;
  perform 1 from public.workspaces where id = v_ws for update;
  return v_ws;
end $$;

-- ---------- disburse a loan (online): loan + schedule + disbursement receipt, all or nothing ----------
create or replace function public.loan_create(p_id uuid, p_client uuid, p_guarantor uuid, p_group_name text, p_currency text,
  p_principal bigint, p_fee bigint, p_rate_bp integer, p_method text, p_frequency text, p_installments integer,
  p_first_due date, p_grace_days integer, p_late_fee bigint, p_purpose text, p_capacity bigint) returns public.loans
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.kredi_ws(); c public.clients; g public.clients; l public.loans; v_seq bigint; v_last date;
begin
  if not public.my_ws_has_module('kredi') then raise exception 'module_off'; end if;
  perform public.rate_limit('loan', 30, v_ws::text);
  select * into l from public.loans where id = p_id and workspace_id = v_ws;            -- offline-safe replay
  if found then return l; end if;
  select * into c from public.clients where id = p_client and workspace_id = v_ws;
  if not found then raise exception 'client_not_found'; end if;
  if c.status <> 'active' then raise exception 'client_suspended'; end if;
  if p_guarantor is not null then
    select * into g from public.clients where id = p_guarantor and workspace_id = v_ws;
    if not found or g.status <> 'active' or g.id = c.id then raise exception 'invalid_guarantor'; end if;
  end if;
  if p_currency not in ('HTG','USD') or p_principal is null or p_principal <= 0 or p_fee is null or p_fee < 0 or p_fee * 10 > p_principal
     or p_rate_bp is null or p_rate_bp not between 0 and 1000 or p_method not in ('declining','flat') or p_frequency not in ('weekly','biweekly','monthly')
     or p_installments is null or p_installments not between 1 and 104 or p_grace_days is null or p_grace_days not between 0 and 30
     or p_late_fee is null or p_late_fee < 0 then raise exception 'invalid_input'; end if;
  if p_first_due is null or p_first_due < public.haiti_today() or p_first_due > public.haiti_today() + 92 then raise exception 'invalid_date'; end if;
  v_last := case p_frequency when 'weekly' then p_first_due + (p_installments - 1) * 7 when 'biweekly' then p_first_due + (p_installments - 1) * 14
                             else (p_first_due + make_interval(months => p_installments - 1))::date end;
  if v_last > public.haiti_today() + 1100 then raise exception 'term_too_long'; end if;
  insert into public.loans (id, workspace_id, client_id, guarantor_client_id, group_name, currency, principal_cents, fee_cents, rate_bp, method, frequency,
                            installments, first_due, grace_days, late_fee_cents, purpose, capacity_cents, created_by)
  values (p_id, v_ws, c.id, p_guarantor, nullif(btrim(coalesce(p_group_name, '')), ''), p_currency, p_principal, p_fee, p_rate_bp, p_method, p_frequency,
          p_installments, p_first_due, p_grace_days, p_late_fee, btrim(coalesce(p_purpose, '')), p_capacity, auth.uid())
  returning * into l;
  perform public.loan_build_schedule(l);
  -- disbursement receipt: the client receives the loan minus the opening fee
  update public.workspaces set receipt_seq = receipt_seq + 1 where id = v_ws returning receipt_seq into v_seq;
  insert into public.transactions (workspace_id, client_id, type, currency, amount_cents, effect_cents, fee_cents, loan_id, occurred_at, created_by,
      receipt_seq, receipt_no, verify_code, balance_after_cents, progress_done, progress_total)
  values (v_ws, c.id, 'loan_out', p_currency, p_principal, -(p_principal - p_fee), p_fee, l.id, now(), auth.uid(), v_seq,
      'BNK-' || to_char(now() at time zone 'America/Port-au-Prince', 'YYYYMMDD') || '-' || lpad(v_seq::text, 6, '0'),
      upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), public.loan_remaining(l.id), 0, p_installments);
  return l;
end $$;

-- ---------- repayment (works offline: replayed with the same client_ref) ----------
create or replace function public.loan_pay(p_loan uuid, p_amount bigint, p_client_ref uuid default null, p_occurred_at timestamptz default null)
returns public.transactions
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.kredi_ws(); l public.loans; v_tx public.transactions; v_at timestamptz; v_seq bigint;
  pd record; v_pen_due bigint; v_left bigint; v_pen bigint := 0; v_int bigint := 0; v_pr bigint := 0;
  v_applied bigint; v_need bigint; i record; v_take bigint; v_done int := 0; v_remaining bigint;
begin
  if p_client_ref is not null then
    select * into v_tx from public.transactions where workspace_id = v_ws and client_ref = p_client_ref;
    if found then return v_tx; end if;
  end if;
  v_at := coalesce(p_occurred_at, now());
  if v_at > now() + interval '5 minutes' or v_at < now() - interval '14 days' then raise exception 'bad_time'; end if;
  select * into l from public.loans where id = p_loan and workspace_id = v_ws for update;
  if not found then raise exception 'not_found'; end if;
  if l.status <> 'active' then raise exception 'loan_closed'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'invalid_amount'; end if;
  v_remaining := public.loan_remaining(l.id);
  if p_amount > v_remaining then raise exception 'above_balance'; end if;
  select * into pd from public.loan_paid(l.id);
  v_left := p_amount;
  -- 1. penalties
  v_pen_due := (select coalesce(sum(amount_cents), 0) from public.loan_penalties where loan_id = l.id) - pd.penalty;
  v_pen := least(v_left, greatest(v_pen_due, 0)); v_left := v_left - v_pen;
  -- 2. installments in order: interest then principal of each
  v_applied := pd.principal + pd.interest;
  for i in select * from public.loan_installments where loan_id = l.id order by n loop
    -- interest of this installment
    v_need := i.interest_cents;
    if v_applied >= v_need then v_applied := v_applied - v_need;
    else v_need := v_need - v_applied; v_applied := 0; v_take := least(v_left, v_need); v_int := v_int + v_take; v_left := v_left - v_take; end if;
    -- principal of this installment
    v_need := i.principal_cents;
    if v_applied >= v_need then v_applied := v_applied - v_need;
    else v_need := v_need - v_applied; v_applied := 0; v_take := least(v_left, v_need); v_pr := v_pr + v_take; v_left := v_left - v_take; end if;
    exit when v_left = 0;
  end loop;
  if v_left <> 0 then raise exception 'above_balance'; end if;
  -- installments fully paid after this repayment (for the receipt)
  select count(*) into v_done from (
    select n, sum(principal_cents + interest_cents) over (order by n) cum from public.loan_installments where loan_id = l.id) s
    where s.cum <= pd.principal + pd.interest + v_int + v_pr;
  update public.workspaces set receipt_seq = receipt_seq + 1 where id = v_ws returning receipt_seq into v_seq;
  insert into public.transactions (workspace_id, client_id, type, currency, amount_cents, effect_cents, fee_cents, loan_id, occurred_at, created_by, client_ref,
      receipt_seq, receipt_no, verify_code, balance_after_cents, progress_done, progress_total, loan_principal_cents, loan_interest_cents, loan_penalty_cents)
  values (v_ws, l.client_id, 'loan_in', l.currency, p_amount, p_amount, 0, l.id, v_at, auth.uid(), p_client_ref, v_seq,
      'BNK-' || to_char(v_at at time zone 'America/Port-au-Prince', 'YYYYMMDD') || '-' || lpad(v_seq::text, 6, '0'),
      upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), v_remaining - p_amount, v_done, l.installments, v_pr, v_int, v_pen)
  returning * into v_tx;
  if v_remaining - p_amount = 0 then update public.loans set status = 'paid', closed_at = now() where id = l.id; end if;
  return v_tx;
end $$;

-- ---------- late penalty: fixed amount of the loan, once per late installment, after the grace days ----------
create or replace function public.loan_add_penalty(p_loan uuid, p_n integer) returns public.loan_penalties
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.kredi_ws(); l public.loans; i public.loan_installments; pd record; v_cum bigint; p public.loan_penalties;
begin
  select * into l from public.loans where id = p_loan and workspace_id = v_ws for update;
  if not found then raise exception 'not_found'; end if;
  if l.status <> 'active' then raise exception 'loan_closed'; end if;
  if l.late_fee_cents <= 0 then raise exception 'no_late_fee'; end if;
  select * into i from public.loan_installments where loan_id = l.id and n = p_n;
  if not found then raise exception 'not_found'; end if;
  if public.haiti_today() <= i.due_date + l.grace_days then raise exception 'not_late'; end if;
  select * into pd from public.loan_paid(l.id);
  select sum(principal_cents + interest_cents) into v_cum from public.loan_installments where loan_id = l.id and n <= p_n;
  if pd.principal + pd.interest >= v_cum then raise exception 'installment_paid'; end if;
  if exists (select 1 from public.loan_penalties where loan_id = l.id and n = p_n) then raise exception 'already_penalized'; end if;
  insert into public.loan_penalties (workspace_id, loan_id, n, amount_cents, created_by) values (v_ws, l.id, p_n, l.late_fee_cents, auth.uid())
  returning * into p;
  return p;
end $$;

-- ---------- close a loan without cash: write-off (loss) or cancel (no repayment yet) ----------
create or replace function public.loan_write_off(p_loan uuid, p_note text) returns public.loans
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.kredi_ws(); l public.loans;
begin
  select * into l from public.loans where id = p_loan and workspace_id = v_ws for update;
  if not found then raise exception 'not_found'; end if;
  if l.status <> 'active' then raise exception 'loan_closed'; end if;
  if char_length(btrim(coalesce(p_note, ''))) < 5 then raise exception 'reason_required'; end if;
  update public.loans set status = 'written_off', closed_at = now(), close_note = left(btrim(p_note), 300) where id = l.id returning * into l;
  return l;
end $$;

create or replace function public.loan_cancel(p_loan uuid, p_note text) returns public.loans
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.kredi_ws(); l public.loans; o public.transactions; v_seq bigint;
begin
  select * into l from public.loans where id = p_loan and workspace_id = v_ws for update;
  if not found then raise exception 'not_found'; end if;
  if l.status <> 'active' then raise exception 'loan_closed'; end if;
  if char_length(btrim(coalesce(p_note, ''))) < 5 then raise exception 'reason_required'; end if;
  if exists (select 1 from public.transactions t where t.loan_id = l.id and t.type = 'loan_in' and not exists (select 1 from public.transactions x where x.reverses_id = t.id)) then
    raise exception 'loan_has_payments'; end if;
  select * into o from public.transactions where loan_id = l.id and type = 'loan_out';
  update public.workspaces set receipt_seq = receipt_seq + 1 where id = v_ws returning receipt_seq into v_seq;
  insert into public.transactions (workspace_id, client_id, type, currency, amount_cents, effect_cents, fee_cents, loan_id, reverses_id, note, occurred_at, created_by,
      receipt_seq, receipt_no, verify_code, balance_after_cents)
  values (v_ws, l.client_id, 'reversal', l.currency, o.amount_cents, -o.effect_cents, 0, l.id, o.id, left(btrim(p_note), 200), now(), auth.uid(), v_seq,
      'BNK-' || to_char(now() at time zone 'America/Port-au-Prince', 'YYYYMMDD') || '-' || lpad(v_seq::text, 6, '0'),
      upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), 0);
  update public.loans set status = 'cancelled', closed_at = now(), close_note = left(btrim(p_note), 300) where id = l.id returning * into l;
  return l;
end $$;

-- reversal of a repayment (through record_transaction): only the last one, it stays on the loan, a paid loan reopens
create or replace function public.loan_reversal() returns trigger
language plpgsql as $$
declare o public.transactions; l public.loans;
begin
  if new.type <> 'reversal' then return new; end if;
  select * into o from public.transactions where id = new.reverses_id;
  if o.loan_id is null then return new; end if;
  if new.loan_id is not null and o.type = 'loan_out' then return new; end if;     -- loan_cancel() itself
  if o.type = 'loan_out' then raise exception 'cancel_loan_instead'; end if;
  select * into l from public.loans where id = o.loan_id for update;
  if l.status in ('written_off','cancelled') then raise exception 'loan_closed'; end if;
  if exists (select 1 from public.transactions t where t.loan_id = o.loan_id and t.type = 'loan_in' and t.receipt_seq > o.receipt_seq
               and not exists (select 1 from public.transactions x where x.reverses_id = t.id)) then raise exception 'reverse_last_payment_first'; end if;
  new.loan_id := o.loan_id;
  new.loan_principal_cents := -o.loan_principal_cents; new.loan_interest_cents := -o.loan_interest_cents; new.loan_penalty_cents := -o.loan_penalty_cents;
  new.balance_after_cents := public.loan_remaining(o.loan_id) + o.amount_cents;
  if l.status = 'paid' then update public.loans set status = 'active', closed_at = null where id = l.id; end if;
  return new;
end $$;
drop trigger if exists b_loan_reversal on public.transactions;
create trigger b_loan_reversal before insert on public.transactions for each row execute function public.loan_reversal();

-- loan_paid() must ignore the reversal rows themselves (they carry negative splits only for the record)
create or replace function public.loan_paid(p_loan uuid, out principal bigint, out interest bigint, out penalty bigint)
language sql stable security definer set search_path = public as $$
  select coalesce(sum(t.loan_principal_cents), 0)::bigint, coalesce(sum(t.loan_interest_cents), 0)::bigint, coalesce(sum(t.loan_penalty_cents), 0)::bigint
  from public.transactions t
  where t.loan_id = p_loan and t.type = 'loan_in' and not exists (select 1 from public.transactions x where x.reverses_id = t.id) $$;

-- ---------- RLS + privileges: everything is written by the functions above ----------
alter table public.loans             enable row level security;
alter table public.loan_installments enable row level security;
alter table public.loan_penalties    enable row level security;
revoke all on public.loans, public.loan_installments, public.loan_penalties from anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['loans','loan_installments','loan_penalties'] loop
    execute format('drop policy if exists %I_sel on public.%I', t, t);
    execute format('create policy %I_sel on public.%I for select to authenticated using (workspace_id = (select public.my_workspace_id()))', t, t);
  end loop;
end $$;
grant select on public.loans, public.loan_installments, public.loan_penalties to authenticated;

revoke all on function public.loan_periods_per_year(text), public.loan_build_schedule(public.loans), public.loan_paid(uuid), public.loan_remaining(uuid),
  public.kredi_ws(), public.loan_reversal() from public, anon, authenticated;
revoke all on function public.loan_create(uuid, uuid, uuid, text, text, bigint, bigint, integer, text, text, integer, date, integer, bigint, text, bigint),
  public.loan_pay(uuid, bigint, uuid, timestamptz), public.loan_add_penalty(uuid, integer), public.loan_write_off(uuid, text), public.loan_cancel(uuid, text) from public, anon;
grant execute on function public.loan_create(uuid, uuid, uuid, text, text, bigint, bigint, integer, text, text, integer, date, integer, bigint, text, bigint),
  public.loan_pay(uuid, bigint, uuid, timestamptz), public.loan_add_penalty(uuid, integer), public.loan_write_off(uuid, text), public.loan_cancel(uuid, text) to authenticated;
