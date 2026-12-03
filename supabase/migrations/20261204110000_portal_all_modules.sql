-- =====================================================================
-- Personal page v3: the client also sees their loans (Mikwo-kredi), Epay accounts, Kes Ekonomi goals
-- and Kes Solidarite memberships, not only Ti Kane and Sabotay (decided 2026-12-04).
-- Read-only, same token / plan / rate-limit rules as before, and only the rows of that client.
-- (run AFTER 20261204105000_business_logo.sql)
-- =====================================================================
create or replace function public.participant_portal(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l public.participant_links; c public.clients; w public.workspaces; v_ok boolean;
begin
  perform public.rate_limit('portal-ip', 240);                                -- shared carrier IPs stay usable
  if p_token is null or length(p_token) <> 64 then return null; end if;
  perform public.rate_limit('portal-tk', 30, left(p_token, 16));             -- one link: 30 views / minute
  select * into l from public.participant_links
    where token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex')
      and revoked_at is null and expires_at > now();
  if not found then return null; end if;
  select * into w from public.workspaces where id = l.workspace_id;
  select p.participant_links into v_ok from public.plans p where p.code = w.plan;
  if not v_ok or not public.ws_is_writable(w.id) then return jsonb_build_object('error', 'links_not_in_plan'); end if;
  select * into c from public.clients where id = l.client_id;
  update public.participant_links set last_seen_at = now() where id = l.id;

  return jsonb_build_object(
    'business', w.business_name, 'logo', w.logo_path, 'client', c.name, 'as_of', now(),
    'premium', w.plan = 'plus',
    'tikane', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', s.name, 'kind', s.kind, 'currency', s.currency, 'target', s.deposits_target, 'base_cents', s.base_cents,
        'frequency', s.frequency, 'frequency_days', s.frequency_days,
        'start_date', s.start_date, 'end_date', s.end_date, 'rules', s.rules,
        'fee_kind', s.fee_kind, 'fee_value', s.fee_value, 'withdrawal_policy', s.withdrawal_policy, 'withdrawal_date', s.withdrawal_date,
        'done', (select count(*) from public.transactions t where t.session_id = s.id and t.client_id = c.id
                  and t.type = 'deposit' and not exists (select 1 from public.transactions r where r.reverses_id = t.id)),
        'fees_cents', (select coalesce(sum(t.fee_cents), 0) from public.transactions t where t.session_id = s.id and t.client_id = c.id
                  and t.type = 'deposit' and not exists (select 1 from public.transactions r where r.reverses_id = t.id)),
        'balance_cents', (select coalesce(sum(t.effect_cents), 0) from public.transactions t where t.session_id = s.id and t.client_id = c.id),
        'transactions', (select coalesce(jsonb_agg(jsonb_build_object('at', x.occurred_at, 'type', x.type,
                'amount_cents', x.amount_cents, 'fee_cents', x.fee_cents, 'receipt_no', x.receipt_no, 'balance_after_cents', x.balance_after_cents,
                'done', x.progress_done, 'total', x.progress_total,
                'reversed', exists (select 1 from public.transactions r where r.reverses_id = x.id)) order by x.occurred_at desc), '[]'::jsonb)
              from (select * from public.transactions t where t.session_id = s.id and t.client_id = c.id
                    order by t.occurred_at desc limit 100) x)
      ) order by s.created_at)
      from public.tikane_members m join public.tikane_sessions s on s.id = m.session_id
      where m.client_id = c.id), '[]'::jsonb),
    'sabotay', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', g.name, 'currency', g.currency, 'amount_cents', g.amount_cents,
        'frequency', g.frequency, 'frequency_days', g.frequency_days,
        'start_date', g.start_date, 'end_date', g.end_date, 'rules', g.rules,
        'fee_kind', g.fee_kind, 'fee_value', g.fee_value,
        'round', public.sabotay_current_cycle(g.id),
        'total_hands', (select count(*) from public.sabotay_hands h2 where h2.group_id = g.id),
        'hands', (select coalesce(jsonb_agg(jsonb_build_object('position', h.position,
                'received', exists (select 1 from public.transactions t where t.group_id = g.id and t.type = 'payout'
                  and t.cycle = h.position and not exists (select 1 from public.transactions r where r.reverses_id = t.id))) order by h.position), '[]'::jsonb)
              from public.sabotay_hands h where h.group_id = g.id and h.client_id = c.id),
        'transactions', (select coalesce(jsonb_agg(jsonb_build_object('at', x.occurred_at, 'type', x.type,
                'amount_cents', x.amount_cents, 'fee_cents', x.fee_cents, 'receipt_no', x.receipt_no, 'cycle', x.cycle,
                'reversed', exists (select 1 from public.transactions r where r.reverses_id = x.id)) order by x.occurred_at desc), '[]'::jsonb)
              from (select * from public.transactions t where t.group_id = g.id and t.client_id = c.id
                    order by t.occurred_at desc limit 100) x)
      ) order by g.created_at)
      from public.sabotay_groups g
      where exists (select 1 from public.sabotay_hands h where h.group_id = g.id and h.client_id = c.id)), '[]'::jsonb)
  ) || jsonb_build_object(
    'loans', coalesce((
      select jsonb_agg(jsonb_build_object(
        'currency', ln.currency, 'principal_cents', ln.principal_cents, 'status', ln.status, 'frequency', ln.frequency,
        'installments', ln.installments, 'first_due', ln.first_due, 'purpose', ln.purpose,
        'remaining_cents', public.loan_remaining(ln.id),
        'paid_cents', (select coalesce(sum(t.amount_cents), 0) from public.transactions t where t.loan_id = ln.id and t.type = 'loan_in'
                        and not exists (select 1 from public.transactions r where r.reverses_id = t.id)),
        'schedule', (select coalesce(jsonb_agg(jsonb_build_object('n', i.n, 'due', i.due_date, 'amount_cents', i.principal_cents + i.interest_cents) order by i.n), '[]'::jsonb)
                       from public.loan_installments i where i.loan_id = ln.id),
        'transactions', (select coalesce(jsonb_agg(jsonb_build_object('at', x.occurred_at, 'type', x.type, 'amount_cents', x.amount_cents,
                'receipt_no', x.receipt_no, 'reversed', exists (select 1 from public.transactions r where r.reverses_id = x.id)) order by x.occurred_at desc), '[]'::jsonb)
              from (select * from public.transactions t where t.loan_id = ln.id and t.type in ('loan_out','loan_in') order by t.occurred_at desc limit 50) x)
      ) order by ln.created_at)
      from public.loans ln where ln.client_id = c.id and ln.status <> 'cancelled'), '[]'::jsonb),
    'savings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'account_no', a.account_no, 'currency', a.currency, 'kind', a.kind, 'status', a.status, 'rate_bp', a.rate_bp,
        'goal_name', a.goal_name, 'target_cents', a.target_cents, 'target_date', a.target_date, 'locked', a.locked,
        'balance_cents', public.sav_balance(a.id),
        'transactions', (select coalesce(jsonb_agg(jsonb_build_object('at', x.occurred_at, 'type', x.type, 'amount_cents', x.amount_cents,
                'receipt_no', x.receipt_no, 'balance_after_cents', x.balance_after_cents,
                'reversed', exists (select 1 from public.transactions r where r.reverses_id = x.id)) order by x.occurred_at desc), '[]'::jsonb)
              from (select * from public.transactions t where t.sav_account_id = a.id order by t.occurred_at desc limit 50) x)
      ) order by a.opened_at)
      from public.sav_accounts a where a.client_id = c.id), '[]'::jsonb),
    'funds', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', f.name, 'currency', f.currency, 'contribution_cents', f.contribution_cents, 'frequency', f.frequency,
        'frequency_days', f.frequency_days, 'start_date', f.start_date, 'end_date', f.end_date, 'rules', f.rules,
        'role', m.role, 'member_status', m.status, 'joined_on', m.joined_on,
        'paid_cents', (select coalesce(sum(t.amount_cents), 0) from public.transactions t where t.fund_id = f.id and t.client_id = c.id
                        and t.type = 'sol_in' and not exists (select 1 from public.transactions r where r.reverses_id = t.id)),
        'transactions', (select coalesce(jsonb_agg(jsonb_build_object('at', x.occurred_at, 'type', x.type, 'amount_cents', x.amount_cents,
                'receipt_no', x.receipt_no, 'reversed', exists (select 1 from public.transactions r where r.reverses_id = x.id)) order by x.occurred_at desc), '[]'::jsonb)
              from (select * from public.transactions t where t.fund_id = f.id and t.client_id = c.id order by t.occurred_at desc limit 50) x)
      ) order by f.created_at)
      from public.sol_members m join public.sol_funds f on f.id = m.fund_id where m.client_id = c.id), '[]'::jsonb)
  );
end $$;

revoke all on function public.participant_portal(text) from public;
grant execute on function public.participant_portal(text) to anon, authenticated;

-- checking a receipt now needs an account (decided 2026-12-04): signed-in users only
revoke execute on function public.verify_receipt(text, text) from public, anon;
grant execute on function public.verify_receipt(text, text) to authenticated;
