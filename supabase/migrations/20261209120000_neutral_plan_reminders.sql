-- =====================================================================
-- Plan reminders and payment pushes without payment instructions (Google Play rule, review 2026-12-09)
--   The same messages reach the website and the Google Play app. The Play app hides the subscription page
--   (no in-app payment for digital goods), so the texts no longer say "pay in Settings > Billing":
--   they only say the plan ends and must be renewed. The website still opens Billing from the push.
-- (run AFTER 20261209110000_deletion_requests_private.sql; safe to run more than once)
-- =====================================================================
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
      case when new.status = 'approved' then 'Peman ou an apwouve. Plan ' || upper(new.plan) || ' aktive.' else 'Peman ou an pa t apwouve. Ekri nou nan bwat mesaj la si w bezwen èd.' end, '/#/billing');
  end if;
  return new;
end $$;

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
        then 'Esè gratis ou a ap fini nan ' || v_days || ' jou (' || to_char(v_end at time zone 'America/Port-au-Prince', 'DD/MM/YYYY') || '). Chwazi yon plan pou kontinye travay san rete.'
        else 'Plan ' || upper(w.plan) || ' ou a ap fini nan ' || v_days || ' jou (' || to_char(v_end at time zone 'America/Port-au-Prince', 'DD/MM/YYYY') || '). Renouvle l pou pa pèdi aksè.' end;
    elsif v_days = -1 then
      v_ref := 'ended-' || to_char(v_end, 'YYYYMMDD');
      v_body := case when w.plan = 'free'
        then 'Esè gratis ou a fini. Done ou yo an sekirite: chwazi yon plan pou kontinye anrejistre.'
        else 'Plan ' || upper(w.plan) || ' ou a fini. Ou gen 7 jou gras pou renouvle l anvan app la pase an lekti sèlman.' end;
    else continue;
    end if;
    insert into public.messages (workspace_id, channel, sender_kind, sender_name, body, ref)
    values (w.id, 'admin', 'system', 'Biznis Nimerik', v_body, v_ref) on conflict do nothing;
    if found then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;
