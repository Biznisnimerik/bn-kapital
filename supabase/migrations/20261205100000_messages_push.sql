-- =====================================================================
-- Mailbox + push notifications (decided 2026-12-04)
--   Three conversations, all inside the app:
--     admin  : Biznis Nimerik <-> a business (plan reminders, support). Owner and managers write.
--     team   : the business team among themselves (owner + members).
--     client : the business <-> one client (the client answers from their personal link page).
--   Push: a phone gets the notification even when the app is closed (Web Push, VAPID).
--     The database decides WHO is told; the Edge Function "push" only delivers.
--     Payments also notify: new payment -> platform admins, payment reviewed -> the owner.
--   Plan reminders: every day, a message (and a push) before a plan or a trial ends, and when it ended.
-- (run AFTER 20261205090000_team_roles.sql; safe to run more than once)
-- =====================================================================

create table if not exists public.messages (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  channel      text not null check (channel in ('admin','team','client')),
  client_id    uuid references public.clients(id) on delete cascade,
  sender_kind  text not null check (sender_kind in ('admin','staff','client','system')),
  sender_user  uuid references auth.users(id) on delete set null,
  sender_name  text not null check (char_length(sender_name) between 1 and 120),
  body         text not null check (char_length(btrim(body)) between 1 and 2000),
  ref          text,                                     -- automatic reminders: one per (business, ref)
  created_at   timestamptz not null default now(),
  constraint msg_client_ok check ((channel = 'client') = (client_id is not null))
);
create index if not exists msg_ws on public.messages (workspace_id, created_at desc);
create index if not exists msg_client on public.messages (client_id, created_at desc) where client_id is not null;
create index if not exists msg_admin on public.messages (created_at desc) where channel = 'admin';
create unique index if not exists msg_ref on public.messages (workspace_id, ref) where ref is not null;

alter table public.messages enable row level security;
revoke all on public.messages from anon, authenticated;
grant select on public.messages to authenticated;
drop policy if exists msg_read on public.messages;
create policy msg_read on public.messages for select to authenticated
  using (workspace_id = (select public.my_workspace_id()) or (channel = 'admin' and (select public.is_platform_admin())));

create table if not exists public.push_subs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid references auth.users(id) on delete cascade,
  link_id    uuid references public.participant_links(id) on delete cascade,
  endpoint   text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh     text not null check (char_length(p256dh) between 20 and 200),
  auth       text not null check (char_length(auth) between 8 and 100),
  open_url   text check (open_url is null or (open_url ~ '^https://' and char_length(open_url) <= 300)),
  created_at timestamptz not null default now(),
  constraint push_owner check ((user_id is null) <> (link_id is null))
);
create index if not exists push_user on public.push_subs (user_id);
create index if not exists push_link on public.push_subs (link_id);
alter table public.push_subs enable row level security;
revoke all on public.push_subs from anon, authenticated;

-- ---------- delivery (Edge Function "push", called by the database) -----
-- the function URL and its shared secret live in Vault ('push_url', 'push_secret'); without them nothing is sent
create or replace function public.push_notify(p_users uuid[], p_links uuid[], p_title text, p_body text, p_url text default '/#/messages')
returns void language plpgsql security definer set search_path = public as $$
declare v_url text; v_secret text;
begin
  if coalesce(array_length(p_users, 1), 0) + coalesce(array_length(p_links, 1), 0) = 0 then return; end if;
  if to_regnamespace('net') is null or to_regnamespace('vault') is null then return; end if;
  execute $q$select (select decrypted_secret from vault.decrypted_secrets where name = 'push_url'),
                    (select decrypted_secret from vault.decrypted_secrets where name = 'push_secret')$q$ into v_url, v_secret;
  if v_url is null or v_secret is null then return; end if;
  execute 'select net.http_post(url := $1, headers := $2, body := $3)'
    using v_url, jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
          jsonb_build_object('users', coalesce(p_users, '{}'), 'links', coalesce(p_links, '{}'), 'title', left(p_title, 80), 'body', left(p_body, 180), 'url', p_url);
exception when others then
  return;                                                -- a notification must never block a message or a payment
end $$;
revoke all on function public.push_notify(uuid[], uuid[], text, text, text) from public, anon, authenticated;

-- people of a business: the owner + members (optionally without viewers / without someone)
create or replace function public.ws_people(p_ws uuid, p_roles text[] default array['owner','manager','agent','viewer'], p_except uuid default null)
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(u), '{}') from (
    select owner_id u from public.workspaces where id = p_ws and 'owner' = any(p_roles)
    union select user_id from public.workspace_members where workspace_id = p_ws and role = any(p_roles)) x
  where u is distinct from p_except $$;
revoke all on function public.ws_people(uuid, text[], uuid) from public, anon, authenticated;

create or replace function public.msg_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_biz text; v_users uuid[]; v_links uuid[];
begin
  select business_name into v_biz from public.workspaces where id = new.workspace_id;
  if new.channel = 'admin' then
    if new.sender_kind in ('admin','system') then v_users := public.ws_people(new.workspace_id, array['owner','manager']);
    else select coalesce(array_agg(user_id), '{}') into v_users from public.platform_admins; end if;
    perform public.push_notify(v_users, null, case when new.sender_kind in ('admin','system') then 'Biznis Nimerik' else v_biz end, new.sender_name || ': ' || new.body,
                               case when new.sender_kind in ('admin','system') then '/#/messages' else '/#/admin' end);
  elsif new.channel = 'team' then
    perform public.push_notify(public.ws_people(new.workspace_id, array['owner','manager','agent','viewer'], new.sender_user), null, v_biz, new.sender_name || ': ' || new.body);
  else
    if new.sender_kind = 'client' then
      perform public.push_notify(public.ws_people(new.workspace_id, array['owner','manager','agent']), null, v_biz, new.sender_name || ': ' || new.body, '/#/messages/c/' || new.client_id);
    else
      select coalesce(array_agg(id), '{}') into v_links from public.participant_links where client_id = new.client_id and revoked_at is null and expires_at > now();
      perform public.push_notify(null, v_links, v_biz, new.body, null);
    end if;
  end if;
  return new;
end $$;
revoke all on function public.msg_after_insert() from public, anon, authenticated;
drop trigger if exists a_msg_push on public.messages;
create trigger a_msg_push after insert on public.messages for each row execute function public.msg_after_insert();

-- ---------- sending -------------------------------------------------------
create or replace function public.msg_send(p_channel text, p_client uuid, p_body text) returns public.messages
language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id(); v_role text := public.my_role(); v_name text; m public.messages;
begin
  if v_ws is null then raise exception 'no_workspace'; end if;
  if p_channel not in ('admin','team','client') or char_length(btrim(coalesce(p_body, ''))) not between 1 and 2000 then raise exception 'invalid_input'; end if;
  if p_channel = 'admin' and v_role not in ('owner','manager') then raise exception 'role_forbidden'; end if;
  if p_channel = 'client' then
    if v_role = 'viewer' then raise exception 'role_forbidden'; end if;
    if not exists (select 1 from public.clients where id = p_client and workspace_id = v_ws) then raise exception 'not_found'; end if;
  end if;
  perform public.rate_limit('msg', 30, auth.uid()::text);
  select case when v_role = 'owner' then w.business_name else (select name from public.workspace_members where user_id = auth.uid()) end
    into v_name from public.workspaces w where w.id = v_ws;
  insert into public.messages (workspace_id, channel, client_id, sender_kind, sender_user, sender_name, body)
  values (v_ws, p_channel, case when p_channel = 'client' then p_client end, 'staff', auth.uid(), left(coalesce(v_name, '?'), 120), btrim(p_body))
  returning * into m;
  return m;
end $$;

create or replace function public.admin_msg_send(p_ws uuid, p_body text) returns public.messages
language plpgsql security definer set search_path = public as $$
declare m public.messages;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 2000 then raise exception 'invalid_input'; end if;
  if not exists (select 1 from public.workspaces where id = p_ws) then raise exception 'not_found'; end if;
  insert into public.messages (workspace_id, channel, sender_kind, sender_user, sender_name, body)
  values (p_ws, 'admin', 'admin', auth.uid(), 'Biznis Nimerik', btrim(p_body)) returning * into m;
  return m;
end $$;

-- admin inbox: one line per business that has a conversation (latest first)
create or replace function public.admin_inbox(p_limit integer default 200) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return coalesce((select jsonb_agg(to_jsonb(y) order by y.at desc) from (
    select * from (
      select distinct on (m.workspace_id) m.workspace_id ws, w.business_name biz, w.plan, m.body, m.sender_kind, m.created_at at
      from public.messages m join public.workspaces w on w.id = m.workspace_id
      where m.channel = 'admin' order by m.workspace_id, m.created_at desc) x
    order by x.at desc limit greatest(1, least(coalesce(p_limit, 200), 500))) y), '[]');
end $$;

-- ---------- the client side (personal link page, no account) --------------
create or replace function public.portal_link(p_token text) returns public.participant_links
language plpgsql security definer set search_path = public as $$
declare l public.participant_links; w public.workspaces; v_ok boolean;
begin
  if p_token is null or length(p_token) <> 64 then raise exception 'not_found'; end if;
  perform public.rate_limit('portal-tk', 30, left(p_token, 16));
  select * into l from public.participant_links where token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex') and revoked_at is null and expires_at > now();
  if not found then raise exception 'not_found'; end if;
  select * into w from public.workspaces where id = l.workspace_id;
  select p.participant_links into v_ok from public.plans p where p.code = w.plan;
  if not coalesce(v_ok, false) or not public.ws_is_writable(w.id) then raise exception 'links_not_in_plan'; end if;
  return l;
end $$;
revoke all on function public.portal_link(text) from public, anon, authenticated;

create or replace function public.portal_messages(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l public.participant_links := public.portal_link(p_token);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'mine', sender_kind = 'client', 'name', sender_name, 'body', body, 'at', created_at) order by created_at)
    from (select * from public.messages where client_id = l.client_id and channel = 'client' order by created_at desc limit 100) x), '[]');
end $$;

create or replace function public.portal_send(p_token text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare l public.participant_links := public.portal_link(p_token); v_name text;
begin
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 1000 then raise exception 'invalid_input'; end if;
  perform public.rate_limit('portal-msg', 6, left(p_token, 16));
  select name into v_name from public.clients where id = l.client_id;
  insert into public.messages (workspace_id, channel, client_id, sender_kind, sender_name, body)
  values (l.workspace_id, 'client', l.client_id, 'client', left(coalesce(v_name, '?'), 120), btrim(p_body));
end $$;

-- ---------- push subscriptions ------------------------------------------
create or replace function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  perform public.rate_limit('push-sub', 10, auth.uid()::text);
  insert into public.push_subs (user_id, endpoint, p256dh, auth) values (auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, link_id = null, p256dh = excluded.p256dh, auth = excluded.auth, open_url = null;
end $$;

create or replace function public.push_unsubscribe(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from public.push_subs where endpoint = p_endpoint and user_id = auth.uid() $$;

create or replace function public.portal_push_subscribe(p_token text, p_endpoint text, p_p256dh text, p_auth text, p_open_url text) returns void
language plpgsql security definer set search_path = public as $$
declare l public.participant_links := public.portal_link(p_token);
begin
  insert into public.push_subs (link_id, endpoint, p256dh, auth, open_url) values (l.id, p_endpoint, p_p256dh, p_auth, p_open_url)
  on conflict (endpoint) do update set link_id = excluded.link_id, user_id = null, p256dh = excluded.p256dh, auth = excluded.auth, open_url = excluded.open_url;
end $$;

revoke all on function public.msg_send(text, uuid, text), public.admin_msg_send(uuid, text), public.admin_inbox(integer),
  public.portal_messages(text), public.portal_send(text, text), public.push_subscribe(text, text, text), public.push_unsubscribe(text),
  public.portal_push_subscribe(text, text, text, text, text) from public, anon;
grant execute on function public.msg_send(text, uuid, text), public.admin_msg_send(uuid, text), public.admin_inbox(integer),
  public.push_subscribe(text, text, text), public.push_unsubscribe(text) to authenticated;
grant execute on function public.portal_messages(text), public.portal_send(text, text), public.portal_push_subscribe(text, text, text, text, text) to anon, authenticated;

-- ---------- payments notify --------------------------------------------
create or replace function public.pay_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_biz text; v_users uuid[];
begin
  select business_name into v_biz from public.workspaces where id = new.workspace_id;
  if tg_op = 'INSERT' then
    select coalesce(array_agg(user_id), '{}') into v_users from public.platform_admins;
    perform public.push_notify(v_users, null, 'Nouvo peman', v_biz || ': ' || upper(new.plan) || ' · ' || new.months || ' mwa · ' || new.amount_htg || ' HTG', '/#/admin');
  elsif new.status is distinct from old.status and new.status in ('approved','rejected') then
    perform public.push_notify(public.ws_people(new.workspace_id, array['owner']), null, 'Biznis Nimerik',
      case when new.status = 'approved' then 'Peman ou an apwouve. Plan ' || upper(new.plan) || ' aktive.' else 'Peman ou an pa t apwouve. Gade detay la nan Abònman.' end, '/#/billing');
  end if;
  return new;
end $$;
revoke all on function public.pay_notify() from public, anon, authenticated;
drop trigger if exists a_pay_notify on public.payment_requests;
create trigger a_pay_notify after insert or update of status on public.payment_requests for each row execute function public.pay_notify();

-- ---------- plan reminders (every day) ----------------------------------
create or replace function public.plan_reminders() returns integer
language plpgsql security definer set search_path = public as $$
declare w record; v_n int := 0; v_ref text; v_body text; v_end timestamptz; v_days int;
begin
  for w in select * from public.workspaces where not suspended loop
    v_end := case when w.plan = 'free' then w.trial_ends_at else w.plan_expires_at end;
    if v_end is null then continue; end if;
    v_days := ((v_end at time zone 'America/Port-au-Prince')::date - (now() at time zone 'America/Port-au-Prince')::date);
    if v_days in (3, 1) then
      v_ref := 'end-' || to_char(v_end, 'YYYYMMDD') || '-' || v_days;
      v_body := case when w.plan = 'free'
        then 'Esè gratis ou a ap fini nan ' || v_days || ' jou (' || to_char(v_end at time zone 'America/Port-au-Prince', 'DD/MM/YYYY') || '). Chwazi yon plan nan Paramèt > Abònman pou kontinye travay san rete.'
        else 'Plan ' || upper(w.plan) || ' ou a ap fini nan ' || v_days || ' jou (' || to_char(v_end at time zone 'America/Port-au-Prince', 'DD/MM/YYYY') || '). Peye nan Paramèt > Abònman pou pa pèdi aksè.' end;
    elsif v_days = -1 then
      v_ref := 'ended-' || to_char(v_end, 'YYYYMMDD');
      v_body := case when w.plan = 'free'
        then 'Esè gratis ou a fini. Done ou yo an sekirite: chwazi yon plan nan Paramèt > Abònman pou kontinye anrejistre.'
        else 'Plan ' || upper(w.plan) || ' ou a fini. Ou gen 7 jou gras pou peye nan Paramèt > Abònman anvan app la pase an lekti sèlman.' end;
    else continue;
    end if;
    insert into public.messages (workspace_id, channel, sender_kind, sender_name, body, ref)
    values (w.id, 'admin', 'system', 'Biznis Nimerik', v_body, v_ref) on conflict do nothing;
    if found then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;
revoke all on function public.plan_reminders() from public, anon, authenticated;

do $$ begin
  if to_regnamespace('cron') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'bn-plan-reminders';
    perform cron.schedule('bn-plan-reminders', '0 13 * * *', 'select public.plan_reminders()');   -- 9:00 Haiti (UTC-4)
  end if;
end $$;

notify pgrst, 'reload schema';
