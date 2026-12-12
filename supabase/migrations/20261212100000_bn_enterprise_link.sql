-- BN Enterprise link: the Biznimerik board app (BN Enterprise) reads totals and runs a few
-- controlled actions on businesses, from its server only, with a secret key.
-- Only the SHA-256 of the key is stored here (bne.keys); the key itself lives in BN Enterprise's server secrets.
-- What BN Enterprise can see: counts, money totals, business name/plan/status. Never clients, members or transactions.

create schema if not exists bne;
revoke all on schema bne from public, anon, authenticated;

create table if not exists bne.keys (
  id         smallint primary key default 1 check (id = 1),
  key_hash   bytea not null check (octet_length(key_hash) = 32),
  rotated_at timestamptz not null default now()
);
revoke all on bne.keys from public, anon, authenticated;

create or replace function bne.check_key(p_key text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_key is null or char_length(p_key) < 40
     or not exists (select 1 from bne.keys k where k.key_hash = extensions.digest(p_key, 'sha256')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end $$;
revoke all on function bne.check_key(text) from public, anon, authenticated;

create or replace function bne.ws_status(w public.workspaces) returns text
language sql stable set search_path = '' as $$
  select case when w.suspended then 'suspended'
              when w.plan = 'free' and w.trial_ends_at > now() then 'trial'
              when w.plan = 'free' then 'trial_over'
              when w.plan_expires_at > now() then 'paid'
              when w.plan_expires_at > now() - interval '7 days' then 'grace'
              else 'expired' end $$;
revoke all on function bne.ws_status(public.workspaces) from public, anon, authenticated;

-- ---------- totals (pulled every hour) ----------
create or replace function public.bne_stats(p_key text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_month date := public.haiti_month(now());
begin
  perform bne.check_key(p_key);
  return jsonb_build_object(
    'businesses',        (select count(*) from public.workspaces),
    'active_users',      (select count(distinct workspace_id) from public.transactions where created_at > now() - interval '30 days'),
    'revenue_htg',       (select coalesce(sum(amount_htg), 0) from public.payment_requests where status = 'approved' and public.haiti_month(reviewed_at) = v_month),
    'revenue_total_htg', (select coalesce(sum(amount_htg), 0) from public.payment_requests where status = 'approved'),
    'paying',            (select count(*) from public.workspaces where plan <> 'free' and plan_expires_at > now() and not suspended),
    'trial',             (select count(*) from public.workspaces where plan = 'free' and trial_ends_at > now()),
    'suspended',         (select count(*) from public.workspaces where suspended),
    'new_month',         (select count(*) from public.workspaces where public.haiti_month(created_at) = v_month),
    'active_7d',         (select count(distinct workspace_id) from public.transactions where created_at > now() - interval '7 days'),
    'pending_payments',  (select count(*) from public.payment_requests where status = 'pending'),
    'by_plan',           (select coalesce(jsonb_object_agg(plan, n), '{}'::jsonb) from (select plan, count(*) n from public.workspaces group by plan) x)
  );
end $$;

-- ---------- business list (name, plan, status only) ----------
create or replace function public.bne_businesses(p_key text, p_search text default '', p_limit integer default 50, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_s text := left(btrim(coalesce(p_search, '')), 60);
begin
  perform bne.check_key(p_key);
  return (select jsonb_build_object('total', (select count(*) from public.workspaces w where v_s = '' or w.business_name ilike '%' || v_s || '%'),
    'items', coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb))
    from (select w.id, w.business_name as name, w.plan, bne.ws_status(w) as status, w.plan_expires_at, w.trial_ends_at, w.created_at,
                 (select max(t.created_at) from public.transactions t where t.workspace_id = w.id) as last_activity,
                 (select count(*) from public.transactions t where t.workspace_id = w.id and t.created_at > now() - interval '30 days') as tx_30d
          from public.workspaces w
          where v_s = '' or w.business_name ilike '%' || v_s || '%'
          order by w.created_at desc
          limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) x);
end $$;

-- ---------- actions ----------
-- p_by: name of the board member, p_ref: resolution number or 'PREZIDAN'. Both are written to the journal.
create or replace function public.bne_action(p_key text, p_action text, p_ws uuid, p_args jsonb default '{}'::jsonb, p_by text default null, p_ref text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare w public.workspaces; v_old jsonb; v_months int; v_days int; v_plan text; v_msg text;
begin
  perform bne.check_key(p_key);
  if char_length(btrim(coalesce(p_by, ''))) < 2 then raise exception 'invalid_input'; end if;
  select * into w from public.workspaces where id = p_ws for update;
  if not found then raise exception 'not_found'; end if;
  v_old := to_jsonb(w) - 'receipt_seq' - 'sav_seq' - 'eko_seq';

  if p_action = 'suspend' then
    update public.workspaces set suspended = true where id = p_ws;
  elsif p_action = 'unsuspend' then
    update public.workspaces set suspended = false where id = p_ws;
  elsif p_action = 'set_plan' then
    v_plan := p_args->>'plan';
    if v_plan is null or not exists (select 1 from public.plans where code = v_plan) then raise exception 'invalid_input'; end if;
    if v_plan = 'free' then
      update public.workspaces set plan = 'free', plan_expires_at = null where id = p_ws;
    else
      v_months := (p_args->>'months')::int;
      if v_months is null or v_months not between 1 and 24 then raise exception 'invalid_input'; end if;
      update public.workspaces
         set plan = v_plan,
             plan_expires_at = greatest(now(), case when w.plan = v_plan then coalesce(w.plan_expires_at, now()) else now() end) + make_interval(months => v_months)
       where id = p_ws;
    end if;
  elsif p_action = 'extend_trial' then
    v_days := (p_args->>'days')::int;
    if v_days is null or v_days not between 1 and 90 then raise exception 'invalid_input'; end if;
    update public.workspaces set trial_ends_at = greatest(now(), trial_ends_at) + make_interval(days => v_days) where id = p_ws;
  elsif p_action = 'message' then
    v_msg := nullif(left(btrim(coalesce(p_args->>'text', '')), 300), '');
    update public.workspaces set admin_message = v_msg where id = p_ws;
  else
    raise exception 'invalid_input';
  end if;

  select * into w from public.workspaces where id = p_ws;
  insert into public.audit_log (workspace_id, actor, action, entity, entity_id, old_data, new_data)
  values (p_ws, null, 'BNE:' || p_action, 'workspaces', p_ws, v_old,
          (to_jsonb(w) - 'receipt_seq' - 'sav_seq' - 'eko_seq') || jsonb_build_object('_bne', jsonb_build_object('by', left(p_by, 80), 'ref', left(coalesce(p_ref, ''), 40))));
  return jsonb_build_object('id', w.id, 'name', w.business_name, 'plan', w.plan, 'status', bne.ws_status(w),
                            'plan_expires_at', w.plan_expires_at, 'trial_ends_at', w.trial_ends_at);
end $$;

revoke all on function public.bne_stats(text), public.bne_businesses(text, text, integer, integer),
  public.bne_action(text, text, uuid, jsonb, text, text) from public;
-- callable over the API, but every call needs the secret key (checked first)
grant execute on function public.bne_stats(text), public.bne_businesses(text, text, integer, integer),
  public.bne_action(text, text, uuid, jsonb, text, text) to anon, authenticated;
