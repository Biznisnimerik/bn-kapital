-- =====================================================================
-- Account deletion request (Google Play rule, 2026-12-09)
--   Any signed-in user can ask, from inside the app (Paramèt > Efase kont mwen),
--   that their account and data be deleted. The request reaches the platform admins
--   as a message in their inbox (with a push). The public page #/legal/delete explains
--   the same steps for people without the app.
--     owner  : the whole business is marked (workspaces.deletion_requested_at) and can cancel.
--     member : only their own access; the owner can also remove them in Ekip.
-- (run AFTER 20261205120000_mfa_client_erase.sql; safe to run more than once)
-- =====================================================================

alter table public.workspaces add column if not exists deletion_requested_at timestamptz;

create or replace function public.request_account_deletion(p_reason text default null) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id(); v_role text := public.my_role(); v_name text; v_email text; v_at timestamptz := now();
        v_reason text := left(btrim(coalesce(p_reason, '')), 500);
begin
  if auth.uid() is null or v_ws is null then raise exception 'no_workspace'; end if;
  perform public.rate_limit('acct_del', 3, auth.uid()::text);
  v_email := coalesce(auth.jwt() ->> 'email', '?');
  if v_role = 'owner' then
    update public.workspaces set deletion_requested_at = v_at where id = v_ws returning business_name into v_name;
    insert into public.messages (workspace_id, channel, sender_kind, sender_user, sender_name, body)
    values (v_ws, 'admin', 'staff', auth.uid(), left(coalesce(v_name, '?'), 120),
            left('[EFASE KONT] Pwopriyetè a (' || v_email || ') mande pou efase kont biznis la ak tout done li.'
                 || case when v_reason <> '' then ' Rezon: ' || v_reason else '' end, 2000));
  else
    select name into v_name from public.workspace_members where user_id = auth.uid();
    insert into public.messages (workspace_id, channel, sender_kind, sender_user, sender_name, body)
    values (v_ws, 'admin', 'staff', auth.uid(), left(coalesce(v_name, '?'), 120),
            left('[EFASE KONT] Manm ekip ' || coalesce(v_name, '?') || ' (' || v_email || ') mande pou efase kont pa li.'
                 || case when v_reason <> '' then ' Rezon: ' || v_reason else '' end, 2000));
  end if;
  return v_at;
end $$;
revoke all on function public.request_account_deletion(text) from public, anon;
grant execute on function public.request_account_deletion(text) to authenticated;

create or replace function public.cancel_account_deletion() returns void
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id(); v_name text;
begin
  if v_ws is null or public.my_role() is distinct from 'owner' then raise exception 'role_forbidden'; end if;
  update public.workspaces set deletion_requested_at = null where id = v_ws and deletion_requested_at is not null returning business_name into v_name;
  if found then
    insert into public.messages (workspace_id, channel, sender_kind, sender_user, sender_name, body)
    values (v_ws, 'admin', 'staff', auth.uid(), left(coalesce(v_name, '?'), 120), '[EFASE KONT] Pwopriyetè a anile demann efase kont lan.');
  end if;
end $$;
revoke all on function public.cancel_account_deletion() from public, anon;
grant execute on function public.cancel_account_deletion() to authenticated;
