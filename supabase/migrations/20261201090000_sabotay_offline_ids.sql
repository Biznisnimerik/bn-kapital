-- =====================================================================
-- Sabotay offline support (run AFTER 20261130120000_init_schema.sql)
--  * hands can be created with client-generated ids (needed so a contribution
--    recorded offline can reference the hand before the server has seen it)
--  * adding hands and moving a hand are IDEMPOTENT: replaying them after a
--    network failure never duplicates hands or swaps the order back
-- =====================================================================
drop function if exists public.sabotay_add_hands(uuid, uuid, integer, integer);
drop function if exists public.sabotay_move_hand(uuid, integer);

create or replace function public.sabotay_add_hands(
  p_group uuid, p_client uuid, p_count integer, p_position integer default null, p_ids uuid[] default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id(); g public.sabotay_groups; v_n int; v_pos int; c public.clients;
begin
  if v_ws is null then raise exception 'no_workspace'; end if;
  if not public.ws_is_writable(v_ws) then raise exception 'workspace_readonly'; end if;
  select * into g from public.sabotay_groups where id = p_group and workspace_id = v_ws;
  if not found then raise exception 'group_not_found'; end if;
  if p_ids is not null then
    if coalesce(array_length(p_ids, 1), 0) <> p_count then raise exception 'invalid_count'; end if;
    -- replay of a request the server already applied: nothing to do
    if exists (select 1 from public.sabotay_hands where id = any(p_ids) and group_id = p_group) then return; end if;
  end if;
  select * into c from public.clients where id = p_client and workspace_id = v_ws;
  if not found then raise exception 'client_not_found'; end if;
  if c.status <> 'active' then raise exception 'client_suspended'; end if;
  if p_count not between 1 and 20 then raise exception 'invalid_count'; end if;
  if g.end_date is not null and public.haiti_today() > g.end_date then raise exception 'group_ended'; end if;
  if exists (select 1 from public.transactions where group_id = p_group and type = 'contribution') then
    raise exception 'group_started';
  end if;
  select count(*) into v_n from public.sabotay_hands where group_id = p_group;
  v_pos := coalesce(p_position, v_n + 1);
  if v_pos not between 1 and v_n + 1 then raise exception 'invalid_position'; end if;
  update public.sabotay_hands set position = position + p_count where group_id = p_group and position >= v_pos;
  insert into public.sabotay_hands (id, workspace_id, group_id, client_id, position)
  select coalesce(p_ids[i + 1], gen_random_uuid()), v_ws, p_group, p_client, v_pos + i from generate_series(0, p_count - 1) i;
end $$;

-- move a hand to the NEXT or PREVIOUS position (swap with its neighbour). Paid positions are locked.
-- Idempotent: if the hand is already at p_to the call does nothing.
create or replace function public.sabotay_move_hand(p_hand uuid, p_to integer) returns void
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id(); h public.sabotay_hands; v_n int; v_cur int; v_paid int;
begin
  if v_ws is null then raise exception 'no_workspace'; end if;
  if not public.ws_is_writable(v_ws) then raise exception 'workspace_readonly'; end if;
  select * into h from public.sabotay_hands where id = p_hand and workspace_id = v_ws;
  if not found then raise exception 'hand_not_found'; end if;
  if h.position = p_to then return; end if;
  select count(*) into v_n from public.sabotay_hands where group_id = h.group_id;
  v_cur := public.sabotay_current_cycle(h.group_id);
  v_paid := coalesce(v_cur - 1, v_n);
  if abs(p_to - h.position) <> 1 or p_to < 1 or p_to > v_n then raise exception 'invalid_position'; end if;
  if h.position <= v_paid or p_to <= v_paid then raise exception 'position_locked'; end if;
  update public.sabotay_hands set position = case when id = p_hand then p_to else h.position end
  where group_id = h.group_id and (id = p_hand or position = p_to);
end $$;

revoke all on function public.sabotay_add_hands(uuid, uuid, integer, integer, uuid[]) from public, anon, authenticated;
revoke all on function public.sabotay_move_hand(uuid, integer) from public, anon, authenticated;
grant execute on function public.sabotay_add_hands(uuid, uuid, integer, integer, uuid[]) to authenticated;
grant execute on function public.sabotay_move_hand(uuid, integer) to authenticated;
