-- =====================================================================
-- Security hardening + scale (run AFTER the two previous migrations)
--  1. created_at is set by the SERVER (a client could backdate rows and
--     bypass the monthly plan quota) ; financial terms are frozen once created
--  2. quota trigger is idempotent (an offline replay never fails)
--  3. RLS policies cache my_workspace_id() once per query (fast at scale)
--  4. missing indexes (every table is filtered by workspace)
--  5. updated_at on every editable table -> incremental sync (less DB load)
--  6. per-IP rate limit on the public endpoints (portal, receipt check)
-- =====================================================================

-- ---------- 1. server timestamps + frozen terms ------------------------
create or replace function public.force_created_at() returns trigger
language plpgsql as $$ begin new.created_at := now(); return new; end $$;

create trigger aa_created_at before insert on public.clients         for each row execute function public.force_created_at();
create trigger aa_created_at before insert on public.tikane_sessions for each row execute function public.force_created_at();
create trigger aa_created_at before insert on public.tikane_members  for each row execute function public.force_created_at();
create trigger aa_created_at before insert on public.sabotay_groups  for each row execute function public.force_created_at();

-- id / workspace / created_at never change; money terms of a Ti Kane or a Sabotay never change
-- (only name, rules, end date and withdrawal date can be edited, with history)
create or replace function public.protect_row() returns trigger
language plpgsql as $$
begin
  new.id := old.id; new.workspace_id := old.workspace_id; new.created_at := old.created_at;
  if tg_table_name = 'tikane_sessions' then
    if (new.kind, new.base_cents, new.currency, new.deposits_target, new.frequency, new.frequency_days,
        new.start_date, new.withdrawal_policy, new.fee_kind, new.fee_value)
       is distinct from
       (old.kind, old.base_cents, old.currency, old.deposits_target, old.frequency, old.frequency_days,
        old.start_date, old.withdrawal_policy, old.fee_kind, old.fee_value) then
      raise exception 'field_locked';
    end if;
  elsif tg_table_name = 'sabotay_groups' then
    if (new.amount_cents, new.currency, new.frequency, new.frequency_days, new.start_date, new.fee_kind, new.fee_value)
       is distinct from
       (old.amount_cents, old.currency, old.frequency, old.frequency_days, old.start_date, old.fee_kind, old.fee_value) then
      raise exception 'field_locked';
    end if;
  end if;
  return new;
end $$;

-- ---------- organizer fee (chosen when the Ti Kane / Sabotay is created) --
-- none | fixed (cents, total per member / per payout) | percent (basis points, 100 = 1 %)
-- | deposits (Ti Kane: the first N deposits go to the organizer; Sabotay: N contributions per payout)
alter table public.tikane_sessions
  add column fee_kind  text   not null default 'none' check (fee_kind in ('none','fixed','percent','deposits')),
  add column fee_value bigint not null default 0      check (fee_value >= 0);
alter table public.tikane_sessions add constraint tikane_fee_ok check (
     (fee_kind = 'none' and fee_value = 0)
  or (fee_kind = 'fixed' and fee_value > 0)
  or (fee_kind = 'percent' and fee_value between 1 and 5000)
  or (fee_kind = 'deposits' and fee_value >= 1 and fee_value < deposits_target));

alter table public.sabotay_groups
  add column fee_kind  text   not null default 'none' check (fee_kind in ('none','fixed','percent','deposits')),
  add column fee_value bigint not null default 0      check (fee_value >= 0);
alter table public.sabotay_groups add constraint sabotay_fee_ok check (
     (fee_kind = 'none' and fee_value = 0)
  or (fee_kind = 'fixed' and fee_value > 0)
  or (fee_kind = 'percent' and fee_value between 1 and 5000)
  or (fee_kind = 'deposits' and fee_value between 1 and 50));

alter table public.transactions
  add column fee_cents bigint not null default 0;
alter table public.transactions add constraint tx_fee_ok check (fee_cents >= 0 and fee_cents <= amount_cents);

create trigger zz_protect before update on public.clients         for each row execute function public.protect_row();
create trigger zz_protect before update on public.tikane_sessions for each row execute function public.protect_row();
create trigger zz_protect before update on public.sabotay_groups  for each row execute function public.protect_row();

-- ---------- 2. idempotent quota ----------------------------------------
create or replace function public.enforce_quota() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_max int; v_n int;
begin
  -- replay of a row the server already has (offline sync retry): let ON CONFLICT handle it
  if tg_table_name = 'tikane_sessions' and exists (select 1 from public.tikane_sessions where id = new.id) then return new; end if;
  if tg_table_name = 'sabotay_groups'  and exists (select 1 from public.sabotay_groups  where id = new.id) then return new; end if;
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

-- ---------- 3. faster RLS (function evaluated once per statement) --------
do $$ declare t text; begin
  foreach t in array array['clients','tikane_sessions','tikane_members','sabotay_groups'] loop
    execute format('drop policy if exists %I_sel on public.%I', t, t);
    execute format('drop policy if exists %I_ins on public.%I', t, t);
    execute format('create policy %I_sel on public.%I for select to authenticated using (workspace_id = (select public.my_workspace_id()))', t, t);
    execute format('create policy %I_ins on public.%I for insert to authenticated with check (workspace_id = (select public.my_workspace_id()) and public.ws_is_writable(workspace_id))', t, t);
  end loop;
  foreach t in array array['clients','tikane_sessions','sabotay_groups'] loop
    execute format('drop policy if exists %I_upd on public.%I', t, t);
    execute format('create policy %I_upd on public.%I for update to authenticated using (workspace_id = (select public.my_workspace_id()) and public.ws_is_writable(workspace_id)) with check (workspace_id = (select public.my_workspace_id()))', t, t);
  end loop;
  foreach t in array array['sabotay_hands','transactions','audit_log','rule_history','participant_links'] loop
    execute format('drop policy if exists %I_sel on public.%I', t, t);
    execute format('create policy %I_sel on public.%I for select to authenticated using (workspace_id = (select public.my_workspace_id()))', t, t);
  end loop;
end $$;
drop policy if exists ws_read on public.workspaces;
drop policy if exists ws_update on public.workspaces;
create policy ws_read   on public.workspaces for select to authenticated using (owner_id = (select auth.uid()) or (select public.is_platform_admin()));
create policy ws_update on public.workspaces for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- ---------- 4 + 5. indexes and incremental sync ------------------------
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;

do $$ declare t text; begin
  foreach t in array array['clients','tikane_sessions','tikane_members','sabotay_groups','sabotay_hands'] loop
    execute format('alter table public.%I add column if not exists updated_at timestamptz not null default now()', t);
    execute format('create trigger zzz_touch before insert or update on public.%I for each row execute function public.touch_updated_at()', t);
    execute format('create index if not exists %I on public.%I (workspace_id, updated_at)', t || '_ws_upd', t);
  end loop;
end $$;
create index if not exists tx_ws_created   on public.transactions (workspace_id, created_at);
create index if not exists tx_hand         on public.transactions (hand_id) where hand_id is not null;
create index if not exists hands_group     on public.sabotay_hands (group_id, position);
create index if not exists hands_client    on public.sabotay_hands (client_id);
create index if not exists members_client  on public.tikane_members (client_id);
create index if not exists links_client    on public.participant_links (workspace_id, client_id);
create index if not exists rule_hist_ref   on public.rule_history (ref_id, changed_at desc);

-- ---------- 6. rate limit for anonymous endpoints -----------------------
create table public.api_rate (
  key          text not null,
  window_start timestamptz not null,
  hits         integer not null default 1,
  primary key (key, window_start)
);
alter table public.api_rate enable row level security;   -- no policy: only security-definer code touches it

-- Client IP as seen by the platform proxy: cf-connecting-ip, else the RIGHT-most x-forwarded-for hop
-- (the left-most one is written by the client and can be spoofed).
create or replace function public.client_ip() returns text
language plpgsql stable security definer set search_path = public as $$
declare h json := nullif(current_setting('request.headers', true), '')::json;
begin
  return left(coalesce(nullif(btrim(h->>'cf-connecting-ip'), ''),
                       nullif(btrim(reverse(split_part(reverse(coalesce(h->>'x-forwarded-for', '')), ',', 1))), ''),
                       'none'), 45);
end $$;

-- p_key null = per client IP. Callers also limit per resource (receipt, link) so that many people
-- behind one carrier IP (CGNAT, common in Haiti) are not locked out together.
create or replace function public.rate_limit(p_scope text, p_max integer, p_key text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_win timestamptz := date_trunc('minute', now()); v_hits int;
begin
  insert into public.api_rate (key, window_start) values (p_scope || ':' || left(coalesce(p_key, public.client_ip()), 64), v_win)
  on conflict (key, window_start) do update set hits = api_rate.hits + 1
  returning hits into v_hits;
  if random() < 0.05 then delete from public.api_rate where window_start < now() - interval '5 minutes'; end if;
  if v_hits > p_max then raise exception 'rate_limited'; end if;
end $$;
revoke all on function public.client_ip() from public, anon, authenticated;
revoke all on function public.rate_limit(text, integer, text) from public, anon, authenticated;

-- receipt check: now rate limited (brute force of the 8-char code becomes useless)
create or replace function public.verify_receipt(p_receipt_no text, p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  perform public.rate_limit('verify-ip', 120);                                -- one network: generous
  perform public.rate_limit('verify-no', 10, upper(btrim(coalesce(p_receipt_no, ''))));  -- one receipt: guessing its code is hopeless
  select jsonb_build_object('valid', true, 'business', w.business_name, 'receipt_no', t.receipt_no,
         'at', t.occurred_at, 'type', t.type, 'amount_cents', t.amount_cents, 'fee_cents', t.fee_cents, 'currency', t.currency,
         'client', split_part(c.name, ' ', 1),
         'reversed', exists (select 1 from public.transactions x where x.reverses_id = t.id))
  into r
  from public.transactions t
  join public.workspaces w on w.id = t.workspace_id
  join public.clients c on c.id = t.client_id
  where t.receipt_no = btrim(p_receipt_no) and t.verify_code = upper(btrim(p_code)) limit 1;
  return coalesce(r, jsonb_build_object('valid', false));
end $$;
revoke all on function public.verify_receipt(text, text) from public;
grant execute on function public.verify_receipt(text, text) to anon, authenticated;
