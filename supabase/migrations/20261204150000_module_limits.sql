-- =====================================================================
-- Limits inside every module, per plan (decided 2026-12-04): a reasonable number that is enough
-- to start, and a clear reason to move to the next plan as the business grows.
--   Counted = what is OPEN now (not per month): active Kès, running loans, open Epay accounts, open goals.
--   null = no limit (Antrepriz, set by the platform admin). The free trial keeps "one of each".
--
--                     Basic   Pro   Plus
--   Ti Kanè / month      3      8     20    (raised only if the admin never changed the old 3/4/5)
--   Sabotay / month      3      8     20
--   Kès Solidarite        1      3     10    (open funds)
--   Mikwo-kredi          15     50    200    (running loans)
--   Epay                 25    100    400    (open accounts)
--   Kès Ekonomi          25    100    400    (open goals)
-- (run AFTER 20261204140000_pay_photo_only.sql; safe to run more than once)
-- =====================================================================
alter table public.plans add column if not exists max_sol_funds integer check (max_sol_funds between 0 and 100000);
alter table public.plans add column if not exists max_loans     integer check (max_loans between 0 and 100000);
alter table public.plans add column if not exists max_epay      integer check (max_epay between 0 and 100000);
alter table public.plans add column if not exists max_goals     integer check (max_goals between 0 and 100000);

-- first values (only where still empty, so a value the admin set is kept)
update public.plans set max_sol_funds = coalesce(max_sol_funds, v.k), max_loans = coalesce(max_loans, v.l),
                        max_epay = coalesce(max_epay, v.e), max_goals = coalesce(max_goals, v.g)
  from (values ('free', 1, 1, 1, 1), ('basic', 1, 15, 25, 25), ('pro', 3, 50, 100, 100), ('plus', 10, 200, 400, 400)) v(code, k, l, e, g)
 where plans.code = v.code;
update public.plans set max_tikane_month = 8,  max_sabotay_month = 8  where code = 'pro'  and max_tikane_month = 4 and max_sabotay_month = 4;
update public.plans set max_tikane_month = 20, max_sabotay_month = 20 where code = 'plus' and max_tikane_month = 5 and max_sabotay_month = 5;

-- the server keeps the limit, whatever the app does (offline sync included)
create or replace function public.enforce_module_cap() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_plan text; v_max int; v_n int; v_dup boolean; v_today date := (now() at time zone 'America/Port-au-Prince')::date;
begin
  if tg_op = 'UPDATE' then
    -- a closed Kès that opens again takes a place too (else: close, create another, reopen = limit bypassed)
    if (old.end_date is null or old.end_date >= v_today) or not (new.end_date is null or new.end_date >= v_today) then return new; end if;
  else
    -- replay of a row this business already has (offline sync retry): let ON CONFLICT handle it
    execute format('select exists (select 1 from public.%I where id = $1 and workspace_id = $2)', tg_table_name) into v_dup using new.id, new.workspace_id;
    if v_dup then return new; end if;
  end if;
  perform 1 from public.workspaces where id = new.workspace_id for update;   -- two devices cannot both pass the last free place
  select w.plan into v_plan from public.workspaces w where w.id = new.workspace_id;
  if v_plan = 'free' then return new; end if;                               -- the trial keeps its own rule: one of each (trial_one_each)
  if tg_table_name = 'sol_funds' then
    select p.max_sol_funds into v_max from public.plans p where p.code = v_plan;
    select count(*) into v_n from public.sol_funds where workspace_id = new.workspace_id and id <> new.id and (end_date is null or end_date >= v_today);
  elsif tg_table_name = 'loans' then
    select p.max_loans into v_max from public.plans p where p.code = v_plan;
    select count(*) into v_n from public.loans where workspace_id = new.workspace_id and status = 'active';
  elsif coalesce(to_jsonb(new)->>'kind', 'epay') = 'goal' then
    select p.max_goals into v_max from public.plans p where p.code = v_plan;
    select count(*) into v_n from public.sav_accounts where workspace_id = new.workspace_id and status = 'active' and kind = 'goal';
  else
    select p.max_epay into v_max from public.plans p where p.code = v_plan;
    select count(*) into v_n from public.sav_accounts where workspace_id = new.workspace_id and status = 'active' and coalesce(kind, 'epay') = 'epay';
  end if;
  if v_max is not null and v_n >= v_max then raise exception 'plan_limit'; end if;
  return new;
end $$;
revoke all on function public.enforce_module_cap() from public, anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['sol_funds','loans','sav_accounts'] loop
    execute format('drop trigger if exists b_module_cap on public.%I', t);
    execute format('create trigger b_module_cap before insert on public.%I for each row execute function public.enforce_module_cap()', t);
  end loop;
  drop trigger if exists b_module_cap_reopen on public.sol_funds;
  create trigger b_module_cap_reopen before update of end_date on public.sol_funds for each row execute function public.enforce_module_cap();
end $$;

-- the platform admin edits these limits (null = no limit)
create or replace function public.admin_set_plan_caps(p_code text, p_sol_funds integer, p_loans integer, p_epay integer, p_goals integer) returns void
language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if coalesce(p_sol_funds, 0) not between 0 and 100000 or coalesce(p_loans, 0) not between 0 and 100000
     or coalesce(p_epay, 0) not between 0 and 100000 or coalesce(p_goals, 0) not between 0 and 100000 then raise exception 'invalid_input'; end if;
  select to_jsonb(p) into v_old from public.plans p where code = p_code;
  if v_old is null then raise exception 'not_found'; end if;
  update public.plans set max_sol_funds = p_sol_funds, max_loans = p_loans, max_epay = p_epay, max_goals = p_goals
   where code = p_code returning to_jsonb(plans) into v_new;
  insert into public.audit_log (actor, action, entity, old_data, new_data) values (auth.uid(), 'PLAN', 'plans', v_old, v_new);
end $$;
revoke all on function public.admin_set_plan_caps(text, integer, integer, integer, integer) from public, anon;
grant execute on function public.admin_set_plan_caps(text, integer, integer, integer, integer) to authenticated;

notify pgrst, 'reload schema';
