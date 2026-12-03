-- =====================================================================
-- 1. The server also enforces the module menu for Ti Kane and Sabotay:
--    a business that did not choose a module cannot OPEN a new account of it.
--    Existing accounts keep working (deposits, withdrawals, payouts: money owed to people).
-- 2. Kès Solidarite: optional proof photo on a help request (private storage, own folder only).
-- (run AFTER 20261203110000_usd_binance_meru.sql; safe to run more than once)
-- =====================================================================

create or replace function public.require_module() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_mods text[]; v_need text := case tg_table_name when 'tikane_sessions' then 'tikane' else 'sabotay' end;
begin
  -- an offline replay of an account that already exists is not a new account
  if tg_table_name = 'tikane_sessions' and exists (select 1 from public.tikane_sessions where id = new.id) then return new; end if;
  if tg_table_name = 'sabotay_groups'  and exists (select 1 from public.sabotay_groups  where id = new.id) then return new; end if;
  select modules into v_mods from public.workspaces where id = new.workspace_id;
  if v_mods is not null and not (v_need = any(v_mods)) then raise exception 'module_off'; end if;
  return new;
end $$;
drop trigger if exists a_require_module on public.tikane_sessions;
drop trigger if exists a_require_module on public.sabotay_groups;
create trigger a_require_module before insert on public.tikane_sessions for each row execute function public.require_module();
create trigger a_require_module before insert on public.sabotay_groups  for each row execute function public.require_module();
revoke all on function public.require_module() from public, anon, authenticated;

-- ---------- proof photo on a help request ----------
alter table public.sol_requests add column if not exists proof_path text check (proof_path is null or char_length(proof_path) between 10 and 200);

drop function if exists public.sol_submit_request(uuid, text, date, text, bigint, text);
create or replace function public.sol_submit_request(p_member uuid, p_event text, p_event_date date, p_description text,
  p_amount_cents bigint, p_proof_note text default null, p_proof_path text default null) returns public.sol_requests
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.sol_ws(); f public.sol_funds; m public.sol_members; r public.sol_requests; v_ok boolean;
begin
  perform public.rate_limit('sol-req', 30, v_ws::text);
  select * into m from public.sol_members where id = p_member and workspace_id = v_ws;
  if not found then raise exception 'not_a_member'; end if;
  if m.status <> 'active' then raise exception 'member_left'; end if;
  select * into f from public.sol_funds where id = m.fund_id;
  if f.end_date is not null and public.haiti_today() > f.end_date then raise exception 'account_closed'; end if;
  if not (p_event = any(f.events)) then raise exception 'event_not_covered'; end if;
  if public.haiti_today() < m.joined_on + f.waiting_days then raise exception 'waiting_period'; end if;
  if p_event_date is null or p_event_date > public.haiti_today() or p_event_date < public.haiti_today() - 180 then raise exception 'invalid_input'; end if;
  if p_amount_cents is null or p_amount_cents <= 0 then raise exception 'invalid_amount'; end if;
  if f.max_aid_cents is not null and p_amount_cents > f.max_aid_cents then raise exception 'above_max_aid'; end if;
  if exists (select 1 from public.sol_requests x where x.member_id = m.id and x.status in ('submitted','verified','approved')) then
    raise exception 'request_open';
  end if;
  if (select count(*) from public.sol_members where fund_id = f.id and role <> 'member' and status = 'active' and client_id <> m.client_id)
     < f.approvals_required then raise exception 'committee_too_small'; end if;
  -- the photo must be one this business uploaded into its own private folder
  if p_proof_path is not null then
    if p_proof_path !~ ('^' || v_ws::text || '/[A-Za-z0-9._-]{4,120}$') then raise exception 'invalid_input'; end if;
    if to_regclass('storage.objects') is not null then
      execute 'select exists (select 1 from storage.objects where bucket_id = ''sol-proofs'' and name = $1)' into v_ok using p_proof_path;
      if not v_ok then raise exception 'upload_failed'; end if;
    end if;
  end if;
  insert into public.sol_requests (workspace_id, fund_id, member_id, client_id, event, event_date, description, amount_requested_cents, proof_note, proof_path, created_by)
  values (v_ws, f.id, m.id, m.client_id, p_event, p_event_date, btrim(p_description), p_amount_cents, nullif(btrim(coalesce(p_proof_note, '')), ''), p_proof_path, auth.uid())
  returning * into r;
  return r;
end $$;
revoke all on function public.sol_submit_request(uuid, text, date, text, bigint, text, text) from public, anon;
grant execute on function public.sol_submit_request(uuid, text, date, text, bigint, text, text) to authenticated;

-- private bucket: path = <workspace id>/<random>.jpg, each business reads and writes only its own folder
do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('sol-proofs', 'sol-proofs', false, 3145728, array['image/jpeg','image/png','image/webp'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
    execute 'drop policy if exists sol_proof_insert on storage.objects';
    execute 'drop policy if exists sol_proof_read on storage.objects';
    execute $p$create policy sol_proof_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'sol-proofs' and (storage.foldername(name))[1] = (select public.my_workspace_id())::text)$p$;
    execute $p$create policy sol_proof_read on storage.objects for select to authenticated
      using (bucket_id = 'sol-proofs' and (storage.foldername(name))[1] = (select public.my_workspace_id())::text)$p$;
  end if;
end $$;
