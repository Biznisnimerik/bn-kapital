-- =====================================================================
-- 1. Two-step verification (TOTP, Google Authenticator style)
--    An account that turned it on must prove the code (session aal2) before the server
--    shows it a business or the admin panel: a stolen password alone opens nothing.
-- 2. Erase a client for good (the client asked for it): personal data is wiped,
--    the money history stays (anonymous) because the books must still add up.
-- =====================================================================

create or replace function public.mfa_ok() returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then return true; end if;
  if coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2' then return true; end if;
  if to_regclass('auth.mfa_factors') is null then return true; end if;     -- test database without Supabase Auth
  return not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified');
end $$;
revoke all on function public.mfa_ok() from public, anon;
grant execute on function public.mfa_ok() to authenticated;

create or replace function public.my_workspace_id() returns uuid
language sql stable security definer set search_path = public as $$
  select case when public.mfa_ok() then
    coalesce((select id from public.workspaces where owner_id = auth.uid() limit 1),
             (select workspace_id from public.workspace_members where user_id = auth.uid())) end $$;

create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select public.mfa_ok() and exists (select 1 from public.platform_admins where user_id = auth.uid()) $$;

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select case when not public.mfa_ok() then null
              when exists (select 1 from public.workspaces where owner_id = auth.uid()) then 'owner'
              else (select role from public.workspace_members where user_id = auth.uid()) end $$;

-- ---------------------------------------------------------------------
alter table public.clients add column if not exists erased_at timestamptz;

create or replace function public.client_erase(p_client uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id(); v_role text := public.my_role(); v_open text;
begin
  if v_ws is null then raise exception 'no_workspace'; end if;
  if v_role not in ('owner', 'manager') then raise exception 'role_forbidden'; end if;
  if not public.ws_is_writable(v_ws) then raise exception 'workspace_read_only'; end if;
  perform 1 from public.clients where id = p_client and workspace_id = v_ws and erased_at is null for update;
  if not found then raise exception 'not_found'; end if;

  -- money still in play: settle it first (nobody's savings or debt disappears with the name)
  select case
    when exists (select 1 from public.loans where workspace_id = v_ws and status = 'active'
                   and (client_id = p_client or guarantor_client_id = p_client)) then 'erase_open_loan'
    when exists (select 1 from public.sav_accounts where workspace_id = v_ws and client_id = p_client and status = 'active') then 'erase_open_account'
    when exists (select 1 from public.tikane_members m join public.tikane_sessions s on s.id = m.session_id
                  where m.client_id = p_client and (s.end_date is null or public.haiti_today() <= s.end_date)) then 'erase_open_cycle'
    when exists (select 1 from public.sabotay_hands h join public.sabotay_groups g on g.id = h.group_id
                  where h.client_id = p_client and (g.end_date is null or public.haiti_today() <= g.end_date)) then 'erase_open_cycle'
    when exists (select 1 from public.sol_members m join public.sol_funds f on f.id = m.fund_id
                  where m.client_id = p_client and m.status = 'active' and (f.end_date is null or public.haiti_today() <= f.end_date)) then 'erase_open_cycle'
    when exists (select 1 from public.sol_requests where client_id = p_client and status in ('submitted', 'verified', 'approved')) then 'erase_open_cycle'
  end into v_open;
  if v_open is not null then raise exception '%', v_open; end if;

  -- personal data out (the name becomes a neutral label so receipts and reports still balance)
  update public.clients
     set name = 'Kliyan efase ' || upper(left(replace(id::text, '-', ''), 6)),
         phone = null, note = null, address = null, status = 'suspended', erased_at = now()
   where id = p_client;
  -- the history of that row no longer keeps the old name / phone
  update public.audit_log set old_data = jsonb_build_object('id', p_client, 'erased', true),
                              new_data = jsonb_build_object('id', p_client, 'erased', true)
   where entity = 'clients' and entity_id = p_client;
  -- personal page closed, notifications to that phone stopped, conversation deleted
  delete from public.push_subs where link_id in (select id from public.participant_links where client_id = p_client);
  update public.participant_links set revoked_at = coalesce(revoked_at, now()) where client_id = p_client;
  delete from public.messages where client_id = p_client;
  insert into public.audit_log (workspace_id, actor, action, entity, entity_id, new_data)
  values (v_ws, auth.uid(), 'ERASE', 'clients', p_client, jsonb_build_object('erased', true));
end $$;
revoke all on function public.client_erase(uuid) from public, anon;
grant execute on function public.client_erase(uuid) to authenticated;

-- an erased client cannot be renamed back or reactivated by a plain update
create or replace function public.client_erased_lock() returns trigger
language plpgsql as $$
begin
  if old.erased_at is not null then raise exception 'client_erased'; end if;
  return new;
end $$;
drop trigger if exists a_erased_lock on public.clients;
create trigger a_erased_lock before update on public.clients for each row execute function public.client_erased_lock();
