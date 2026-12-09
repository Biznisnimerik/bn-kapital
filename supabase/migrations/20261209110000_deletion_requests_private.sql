-- =====================================================================
-- Account deletion requests: private, and open to every signed-in account (review 2026-12-09)
--   * Before: the request was a message in the business's "admin" thread, which every member of the
--     business can read (email and free-text reason included), and an account with no business yet
--     (still in Onboarding) or a removed member could not ask at all ('no_workspace').
--   * Now: each request is a row of deletion_requests that only platform admins (and the person) can read.
--     Platform admins get a push with no personal detail. One open request per account: asking again
--     returns the first date (no flood of pushes). The owner's request still marks the business
--     (workspaces.deletion_requested_at) so the Settings banner and "cancel" keep working.
-- (run AFTER 20261209100000_audit_purge.sql; safe to run more than once)
-- =====================================================================

create table if not exists public.deletion_requests (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null,
  email         text not null default '',
  workspace_id  uuid,
  business_name text,
  role          text,
  reason        text not null default '' check (char_length(reason) <= 500),
  created_at    timestamptz not null default now(),
  closed_at     timestamptz,
  closed_how    text check (closed_how in ('done','cancelled'))
);
create unique index if not exists del_one_open on public.deletion_requests (user_id) where closed_at is null;
create index if not exists del_created on public.deletion_requests (created_at desc);
alter table public.deletion_requests enable row level security;
revoke all on public.deletion_requests from anon, authenticated;
drop policy if exists del_read on public.deletion_requests;
create policy del_read on public.deletion_requests for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_platform_admin()));
grant select on public.deletion_requests to authenticated;

create or replace function public.request_account_deletion(p_reason text default null) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id(); v_role text := public.my_role(); v_name text; v_at timestamptz;
        v_reason text := left(btrim(coalesce(p_reason, '')), 500); v_admins uuid[];
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select created_at into v_at from public.deletion_requests where user_id = auth.uid() and closed_at is null;
  if found then return v_at; end if;                          -- already asked: same date, no new push
  perform public.rate_limit('acct_del', 3, auth.uid()::text);
  if v_ws is not null then
    select business_name into v_name from public.workspaces where id = v_ws;
  end if;
  insert into public.deletion_requests (user_id, email, workspace_id, business_name, role, reason)
  values (auth.uid(), left(coalesce(auth.jwt() ->> 'email', ''), 200), v_ws, v_name, v_role, v_reason)
  returning created_at into v_at;
  if v_role = 'owner' then update public.workspaces set deletion_requested_at = v_at where id = v_ws; end if;
  select coalesce(array_agg(user_id), '{}') into v_admins from public.platform_admins;
  perform public.push_notify(v_admins, null, 'BN Kapital', '[EFASE KONT] Nouvo demann efase kont.', '/#/admin');
  return v_at;
end $$;
revoke all on function public.request_account_deletion(text) from public, anon;
grant execute on function public.request_account_deletion(text) to authenticated;

create or replace function public.cancel_account_deletion() returns void
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id();
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  update public.deletion_requests set closed_at = now(), closed_how = 'cancelled' where user_id = auth.uid() and closed_at is null;
  if v_ws is not null and public.my_role() = 'owner' then
    update public.workspaces set deletion_requested_at = null where id = v_ws;
  end if;
end $$;
revoke all on function public.cancel_account_deletion() from public, anon;
grant execute on function public.cancel_account_deletion() to authenticated;

-- the person's own open request (members and accounts without a business have no workspace flag)
create or replace function public.my_deletion_request() returns timestamptz
language sql stable security definer set search_path = public as $$
  select created_at from public.deletion_requests where user_id = auth.uid() and closed_at is null $$;
revoke all on function public.my_deletion_request() from public, anon;
grant execute on function public.my_deletion_request() to authenticated;

-- platform admin: list and close
create or replace function public.admin_deletion_requests(p_open_only boolean default true)
returns setof public.deletion_requests
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return query select * from public.deletion_requests
   where not coalesce(p_open_only, true) or closed_at is null order by created_at desc limit 500;
end $$;
create or replace function public.admin_close_deletion_request(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  update public.deletion_requests set closed_at = now(), closed_how = 'done' where id = p_id and closed_at is null;
end $$;
revoke all on function public.admin_deletion_requests(boolean), public.admin_close_deletion_request(uuid) from public, anon;
grant execute on function public.admin_deletion_requests(boolean), public.admin_close_deletion_request(uuid) to authenticated;

-- old requests sent as thread messages move to the private table (their text leaves the shared thread)
insert into public.deletion_requests (user_id, email, workspace_id, business_name, role, reason, created_at)
select m.sender_user, '', m.workspace_id, w.business_name, null, '', m.created_at
  from public.messages m left join public.workspaces w on w.id = m.workspace_id
 where m.channel = 'admin' and m.body like '[EFASE KONT]%' and m.body not like '%anile%' and m.sender_user is not null
   and not exists (select 1 from public.deletion_requests d where d.user_id = m.sender_user)
on conflict do nothing;
delete from public.messages where channel = 'admin' and body like '[EFASE KONT]%';
