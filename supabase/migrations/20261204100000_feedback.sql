-- =====================================================================
-- Thank-you + short satisfaction survey when a cycle ends (decided 2026-12-04).
--   * a business, when it closes a Ti Kanè / Sabotay, a loan is fully repaid, a goal is reached...
--   * a client, on their personal page, when their own cycle is complete (Ti Kanè target reached, Sabotay hand received)
-- Answers: overall stars (1-5), would recommend (0-10, NPS), an optional comment. Read only by platform admins.
-- One answer per business (or per client link) and per finished cycle; never anything else about the person.
-- (run AFTER 20261204090000_ekonomi_qr_repair.sql)
-- =====================================================================
create table if not exists public.feedback (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id),
  source        text not null check (source in ('business','client')),
  link_id       uuid references public.participant_links(id),
  trigger       text not null check (trigger in ('tikane_closed','sabotay_closed','loan_paid','goal_reached','fund_closed','epay_closed','client_tikane','client_sabotay','manual')),
  ref_key       text not null default '' check (char_length(ref_key) <= 80),
  rating        integer not null check (rating between 1 and 5),
  recommend     integer check (recommend between 0 and 10),
  comment       text not null default '' check (char_length(comment) <= 1000),
  lang          text not null default 'ht' check (lang in ('ht','fr','en')),
  created_at    timestamptz not null default now(),
  constraint fb_source_ok check ((source = 'client') = (link_id is not null))
);
create unique index if not exists fb_once on public.feedback (workspace_id, source, coalesce(link_id, '00000000-0000-0000-0000-000000000000'::uuid), trigger, ref_key);
create index if not exists fb_created on public.feedback (created_at desc);
alter table public.feedback enable row level security;
revoke all on public.feedback from anon, authenticated;
drop policy if exists fb_admin_read on public.feedback;
create policy fb_admin_read on public.feedback for select to authenticated using ((select public.is_platform_admin()));
grant select on public.feedback to authenticated;

-- business answer (signed-in owner)
create or replace function public.submit_feedback(p_trigger text, p_ref text, p_rating integer, p_recommend integer, p_comment text, p_lang text default 'ht')
returns void language plpgsql security definer set search_path = public as $$
declare v_ws uuid := public.my_workspace_id();
begin
  if v_ws is null then raise exception 'no_workspace'; end if;
  perform public.rate_limit('feedback', 10, v_ws::text);
  if p_trigger not in ('tikane_closed','sabotay_closed','loan_paid','goal_reached','fund_closed','epay_closed','manual')
     or p_rating is null or p_rating not between 1 and 5 or (p_recommend is not null and p_recommend not between 0 and 10)
     or char_length(coalesce(p_comment, '')) > 1000 or char_length(coalesce(p_ref, '')) > 80 then raise exception 'invalid_input'; end if;
  insert into public.feedback (workspace_id, source, trigger, ref_key, rating, recommend, comment, lang)
  values (v_ws, 'business', p_trigger, coalesce(p_ref, ''), p_rating, p_recommend, btrim(coalesce(p_comment, '')),
          case when p_lang in ('ht','fr','en') then p_lang else 'ht' end)
  on conflict do nothing;
end $$;

-- client answer, from the personal page (the link token proves who answers; nothing else is asked)
create or replace function public.submit_client_feedback(p_token text, p_trigger text, p_ref text, p_rating integer, p_recommend integer, p_comment text, p_lang text default 'ht')
returns void language plpgsql security definer set search_path = public as $$
declare l public.participant_links;
begin
  perform public.rate_limit('feedback-ip', 30);
  if p_token is null or length(p_token) <> 64 then raise exception 'invalid_input'; end if;
  select * into l from public.participant_links
   where token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex') and revoked_at is null and expires_at > now();
  if not found then raise exception 'not_found'; end if;
  if p_trigger not in ('client_tikane','client_sabotay') or p_rating is null or p_rating not between 1 and 5
     or (p_recommend is not null and p_recommend not between 0 and 10) or char_length(coalesce(p_comment, '')) > 1000
     or char_length(coalesce(p_ref, '')) > 80 then raise exception 'invalid_input'; end if;
  insert into public.feedback (workspace_id, source, link_id, trigger, ref_key, rating, recommend, comment, lang)
  values (l.workspace_id, 'client', l.id, p_trigger, coalesce(p_ref, ''), p_rating, p_recommend, btrim(coalesce(p_comment, '')),
          case when p_lang in ('ht','fr','en') then p_lang else 'ht' end)
  on conflict do nothing;
end $$;

-- admin: answers with the business name (clients stay anonymous: no name, no phone)
create or replace function public.admin_feedback(p_source text default null, p_limit integer default 200)
returns table (id uuid, created_at timestamptz, business text, source text, trigger text, rating integer, recommend integer, comment text, lang text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return query select f.id, f.created_at, w.business_name, f.source, f.trigger, f.rating, f.recommend, f.comment, f.lang
    from public.feedback f join public.workspaces w on w.id = f.workspace_id
   where p_source is null or f.source = p_source
   order by f.created_at desc limit least(greatest(coalesce(p_limit, 200), 1), 1000);
end $$;

revoke all on function public.submit_feedback(text, text, integer, integer, text, text), public.admin_feedback(text, integer) from public, anon;
grant execute on function public.submit_feedback(text, text, integer, integer, text, text), public.admin_feedback(text, integer) to authenticated;
revoke all on function public.submit_client_feedback(text, text, text, integer, integer, text, text) from public;
grant execute on function public.submit_client_feedback(text, text, text, integer, integer, text, text) to anon, authenticated;
