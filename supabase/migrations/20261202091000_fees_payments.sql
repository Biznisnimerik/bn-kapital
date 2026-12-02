-- =====================================================================
-- Organizer fees, participant portal v2, subscription payments
-- (run AFTER 20261202090000_security_scale.sql)
--
-- FEE (chosen by the organizer when creating the Ti Kane / Sabotay, then frozen):
--   Ti Kane, on each deposit:   none | fixed X total per member (taken from the first deposits)
--                               | percent of each deposit | deposits = the first N deposits
--   Sabotay, on each payout:    none | fixed X per payout | percent of the pot
--                               | deposits = N contributions (N x amount per hand)
-- The member's balance only receives (deposit - fee); the receiver of a pot gets (pot - fee).
-- Same formulas in src/lib/domain/fees.ts (integer cents, no floats).
-- =====================================================================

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
  v_made int; v_expected bigint; v_bal bigint; v_n int; v_paid int; v_fee bigint := 0; v_fee_so_far bigint;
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
      if v_bal - v_orig.effect_cents < 0 then raise exception 'balance_too_low'; end if;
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
    select count(*), coalesce(sum(t.fee_cents), 0) into v_made, v_fee_so_far from public.transactions t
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
      v_amount := v_expected;
      v_fee := case v_s.fee_kind
                 when 'deposits' then case when v_made + 1 <= v_s.fee_value then v_amount else 0 end
                 when 'percent'  then (v_amount * v_s.fee_value + 5000) / 10000
                 when 'fixed'    then least(v_amount, greatest(0, v_s.fee_value - v_fee_so_far))
                 else 0 end;
      v_effect := v_amount - v_fee; v_done := v_made + 1; v_total := v_s.deposits_target;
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
      v_fee := case v_g.fee_kind
                 when 'deposits' then least(v_amount, v_g.fee_value * v_g.amount_cents)
                 when 'percent'  then (v_amount * v_g.fee_value + 5000) / 10000
                 when 'fixed'    then least(v_amount, v_g.fee_value)
                 else 0 end;
      v_done := v_cyc; v_total := v_n;
    end if;
  else
    raise exception 'invalid_type';
  end if;

  if v_sid is not null then
    select coalesce(sum(effect_cents), 0) + v_effect into v_bal from public.transactions
      where workspace_id = v_ws and session_id = v_sid and client_id = v_cid;
  else
    select coalesce(sum(effect_cents), 0) + v_effect into v_bal from public.transactions
      where workspace_id = v_ws and group_id = v_gid;
  end if;
  if p_type = 'reversal' then v_done := null; v_total := null; end if;

  update public.workspaces set receipt_seq = receipt_seq + 1 where id = v_ws returning receipt_seq into v_seq;

  insert into public.transactions (workspace_id, client_id, type, currency, amount_cents, effect_cents, fee_cents,
      session_id, group_id, hand_id, cycle, reverses_id, note, occurred_at, created_by, client_ref,
      receipt_seq, receipt_no, verify_code, balance_after_cents, progress_done, progress_total)
  values (v_ws, v_cid, p_type, v_cur, v_amount, v_effect, v_fee, v_sid, v_gid, v_hid, v_cyc, p_reverses_id,
      left(btrim(p_note), 200), v_at, auth.uid(), p_client_ref, v_seq,
      'BNK-' || to_char(v_at at time zone 'America/Port-au-Prince', 'YYYYMMDD') || '-' || lpad(v_seq::text, 6, '0'),
      upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
      v_bal, v_done, v_total)
  returning * into v_tx;
  return v_tx;
end $$;

-- ---------- participant portal v2 (fees shown, rate limited) -----------
create or replace function public.participant_portal(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l public.participant_links; c public.clients; w public.workspaces; v_ok boolean;
begin
  perform public.rate_limit('portal-ip', 240);                                -- shared carrier IPs stay usable
  if p_token is null or length(p_token) <> 64 then return null; end if;
  perform public.rate_limit('portal-tk', 30, left(p_token, 16));             -- one link: 30 views / minute
  select * into l from public.participant_links
    where token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex')
      and revoked_at is null and expires_at > now();
  if not found then return null; end if;
  select * into w from public.workspaces where id = l.workspace_id;
  select p.participant_links into v_ok from public.plans p where p.code = w.plan;
  if not v_ok or not public.ws_is_writable(w.id) then return jsonb_build_object('error', 'links_not_in_plan'); end if;
  select * into c from public.clients where id = l.client_id;
  update public.participant_links set last_seen_at = now() where id = l.id;

  return jsonb_build_object(
    'business', w.business_name, 'client', c.name, 'as_of', now(),
    'premium', w.plan = 'plus',
    'tikane', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', s.name, 'kind', s.kind, 'currency', s.currency, 'target', s.deposits_target, 'base_cents', s.base_cents,
        'frequency', s.frequency, 'frequency_days', s.frequency_days,
        'start_date', s.start_date, 'end_date', s.end_date, 'rules', s.rules,
        'fee_kind', s.fee_kind, 'fee_value', s.fee_value, 'withdrawal_policy', s.withdrawal_policy, 'withdrawal_date', s.withdrawal_date,
        'done', (select count(*) from public.transactions t where t.session_id = s.id and t.client_id = c.id
                  and t.type = 'deposit' and not exists (select 1 from public.transactions r where r.reverses_id = t.id)),
        'fees_cents', (select coalesce(sum(t.fee_cents), 0) from public.transactions t where t.session_id = s.id and t.client_id = c.id
                  and t.type = 'deposit' and not exists (select 1 from public.transactions r where r.reverses_id = t.id)),
        'balance_cents', (select coalesce(sum(t.effect_cents), 0) from public.transactions t where t.session_id = s.id and t.client_id = c.id),
        'transactions', (select coalesce(jsonb_agg(jsonb_build_object('at', x.occurred_at, 'type', x.type,
                'amount_cents', x.amount_cents, 'fee_cents', x.fee_cents, 'receipt_no', x.receipt_no, 'balance_after_cents', x.balance_after_cents,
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
        'frequency', g.frequency, 'frequency_days', g.frequency_days,
        'start_date', g.start_date, 'end_date', g.end_date, 'rules', g.rules,
        'fee_kind', g.fee_kind, 'fee_value', g.fee_value,
        'round', public.sabotay_current_cycle(g.id),
        'total_hands', (select count(*) from public.sabotay_hands h2 where h2.group_id = g.id),
        'hands', (select coalesce(jsonb_agg(jsonb_build_object('position', h.position,
                'received', exists (select 1 from public.transactions t where t.group_id = g.id and t.type = 'payout'
                  and t.cycle = h.position and not exists (select 1 from public.transactions r where r.reverses_id = t.id))) order by h.position), '[]'::jsonb)
              from public.sabotay_hands h where h.group_id = g.id and h.client_id = c.id),
        'transactions', (select coalesce(jsonb_agg(jsonb_build_object('at', x.occurred_at, 'type', x.type,
                'amount_cents', x.amount_cents, 'fee_cents', x.fee_cents, 'receipt_no', x.receipt_no, 'cycle', x.cycle,
                'reversed', exists (select 1 from public.transactions r where r.reverses_id = x.id)) order by x.occurred_at desc), '[]'::jsonb)
              from (select * from public.transactions t where t.group_id = g.id and t.client_id = c.id
                    order by t.occurred_at desc limit 100) x)
      ) order by g.created_at)
      from public.sabotay_groups g
      where exists (select 1 from public.sabotay_hands h where h.group_id = g.id and h.client_id = c.id)), '[]'::jsonb));
end $$;
revoke all on function public.participant_portal(text) from public;
grant execute on function public.participant_portal(text) to anon, authenticated;

-- ---------- plans: Free = 15-day trial (new accounts), no client links; Basic = client page; Plus = premium client page
alter table public.workspaces alter column trial_ends_at set default now() + interval '15 days';
update public.plans set participant_links = false where code = 'free';
update public.plans set participant_links = true  where code in ('basic','plus');

-- ---------- subscription payments (MonCash / NatCash, verified by an admin) ----
create table public.payment_methods (
  code           text primary key check (code in ('moncash','natcash')),
  label          text not null,
  account_number text not null default '' check (char_length(account_number) <= 30),
  account_name   text not null default '' check (char_length(account_name) <= 60),
  instructions   text not null default '' check (char_length(instructions) <= 500),  -- free text written by the admin, shown to payers
  active         boolean not null default false,
  sort           integer not null default 0
);
insert into public.payment_methods (code, label, sort) values ('moncash', 'MonCash', 1), ('natcash', 'NatCash', 2);

create table public.payment_requests (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id),
  plan            text not null references public.plans(code) check (plan in ('basic','plus')),
  months          integer not null check (months in (1, 3, 6, 12)),
  amount_htg      integer not null check (amount_htg > 0),
  method          text not null references public.payment_methods(code),
  sender_phone    text not null check (char_length(btrim(sender_phone)) between 8 and 20),
  transaction_ref text not null check (char_length(btrim(transaction_ref)) between 4 and 40),
  proof_path      text not null check (char_length(proof_path) between 10 and 200),   -- photo of the MonCash/NatCash receipt (private bucket)
  status          text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note      text check (char_length(admin_note) <= 200),
  created_by      uuid not null,
  created_at      timestamptz not null default now(),
  reviewed_by     uuid,
  reviewed_at     timestamptz,
  unique (method, transaction_ref)                       -- one MonCash/NatCash transfer = one payment
);
create index pay_ws     on public.payment_requests (workspace_id, created_at desc);
create index pay_status on public.payment_requests (status, created_at);

alter table public.payment_methods  enable row level security;
alter table public.payment_requests enable row level security;
create policy pm_read  on public.payment_methods  for select to authenticated using (active or (select public.is_platform_admin()));
create policy pay_read on public.payment_requests for select to authenticated
  using (workspace_id = (select public.my_workspace_id()) or (select public.is_platform_admin()));
grant select on public.payment_methods, public.payment_requests to authenticated;

create trigger audit_payments after insert or update on public.payment_requests for each row execute function public.audit_row();

create or replace function public.submit_payment(p_plan text, p_months integer, p_method text, p_phone text, p_ref text, p_proof text)
returns public.payment_requests
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id(); v_price int; r public.payment_requests; v_ok boolean;
begin
  if v_ws is null then raise exception 'no_workspace'; end if;
  perform public.rate_limit('pay', 5, v_ws::text);
  if p_plan not in ('basic','plus') or p_months not in (1, 3, 6, 12) then raise exception 'invalid_input'; end if;
  if not exists (select 1 from public.payment_methods where code = p_method and active) then raise exception 'method_unavailable'; end if;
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
  values (v_ws, p_plan, p_months, v_price * p_months, p_method, btrim(p_phone), upper(btrim(p_ref)), p_proof, auth.uid())
  returning * into r;
  return r;
end $$;

-- approve: plan is activated / extended (from the current expiry when renewing the same plan)
create or replace function public.admin_review_payment(p_id uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r public.payment_requests; w public.workspaces; v_from timestamptz;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  select * into r from public.payment_requests where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if r.status <> 'pending' then raise exception 'already_reviewed'; end if;
  update public.payment_requests set status = case when p_approve then 'approved' else 'rejected' end,
         admin_note = left(btrim(p_note), 200), reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_id;
  if p_approve then
    select * into w from public.workspaces where id = r.workspace_id for update;
    if w.plan <> 'free' and w.plan <> r.plan and w.plan_expires_at > now()
       and (select price_htg from public.plans where code = w.plan) > (select price_htg from public.plans where code = r.plan) then
      -- paid a LOWER plan while a higher one is still running: keep the higher plan, add the same value in days
      update public.workspaces set plan_expires_at = w.plan_expires_at + make_interval(days => (r.amount_htg * 30)
             / (select price_htg from public.plans where code = w.plan)) where id = r.workspace_id;
    else
      -- same plan: extend from the current expiry; expired: start now;
      -- upgrade while a cheaper plan runs: the unused days are converted at the new price (nothing paid is lost)
      v_from := case when w.plan = r.plan and w.plan_expires_at > now() then w.plan_expires_at
                     when w.plan <> 'free' and w.plan_expires_at > now() then now() + make_interval(secs =>
                          extract(epoch from (w.plan_expires_at - now())) * (select price_htg from public.plans where code = w.plan)
                          / (select price_htg from public.plans where code = r.plan))
                     else now() end;
      update public.workspaces set plan = r.plan, plan_expires_at = v_from + make_interval(months => r.months) where id = r.workspace_id;
    end if;
  end if;
end $$;

create or replace function public.admin_set_payment_method(p_code text, p_number text, p_name text, p_active boolean, p_instructions text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_active and char_length(btrim(coalesce(p_number, ''))) < 8 then raise exception 'invalid_input'; end if;
  update public.payment_methods set account_number = btrim(coalesce(p_number, '')), account_name = btrim(coalesce(p_name, '')), active = p_active,
         instructions = left(btrim(coalesce(p_instructions, '')), 500)
   where code = p_code;
  if not found then raise exception 'not_found'; end if;
end $$;

-- admin overview of businesses (read only)
create or replace function public.admin_workspaces(p_search text default '') returns table (
  id uuid, business_name text, plan text, trial_ends_at timestamptz, plan_expires_at timestamptz, created_at timestamptz,
  clients bigint, transactions bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return query
    select w.id, w.business_name, w.plan, w.trial_ends_at, w.plan_expires_at, w.created_at,
           (select count(*) from public.clients c where c.workspace_id = w.id),
           (select count(*) from public.transactions t where t.workspace_id = w.id)
    from public.workspaces w
    where coalesce(p_search, '') = '' or w.business_name ilike '%' || p_search || '%'
    order by w.created_at desc limit 200;
end $$;

revoke all on function public.submit_payment(text, integer, text, text, text, text), public.admin_review_payment(uuid, boolean, text),
  public.admin_set_payment_method(text, text, text, boolean, text), public.admin_workspaces(text) from public, anon;
grant execute on function public.submit_payment(text, integer, text, text, text, text), public.admin_review_payment(uuid, boolean, text),
  public.admin_set_payment_method(text, text, text, boolean, text), public.admin_workspaces(text) to authenticated;

-- ---------- private storage for payment proof photos (Supabase Storage) ----------
-- path = <workspace id>/<random>.jpg : a business writes and reads only its own folder; the platform admin reads all.
do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('payment-proofs', 'payment-proofs', false, 3145728, array['image/jpeg','image/png','image/webp'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
    execute $p$create policy pay_proof_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'payment-proofs' and (storage.foldername(name))[1] = (select public.my_workspace_id())::text)$p$;
    execute $p$create policy pay_proof_read on storage.objects for select to authenticated
      using (bucket_id = 'payment-proofs' and ((storage.foldername(name))[1] = (select public.my_workspace_id())::text or (select public.is_platform_admin())))$p$;
  end if;
end $$;
