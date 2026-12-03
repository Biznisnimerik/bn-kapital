-- A closed Ti Kane / Sabotay (today, Haiti time, after its end date) is FINAL.
-- Refused from then on: editing name / rules / end date / withdrawal date (so no reopening), reversing one of
-- its transactions, reordering its hands. Deposits, contributions, new members and new hands were already refused.
-- Still allowed: Ti Kane withdrawals and Sabotay pot payouts (money that is owed to people).

create or replace function public.lock_closed_account() returns trigger
language plpgsql as $$
begin
  if old.end_date is not null and public.haiti_today() > old.end_date then
    -- the same row sent again (offline retry) is harmless: only a real change is refused
    if tg_table_name = 'tikane_sessions' then
      if (new.name, new.rules, new.end_date, new.withdrawal_date) is distinct from (old.name, old.rules, old.end_date, old.withdrawal_date) then
        raise exception 'account_closed';
      end if;
    elsif (new.name, new.rules, new.end_date) is distinct from (old.name, old.rules, old.end_date) then
      raise exception 'account_closed';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists a_closed_final on public.tikane_sessions;
drop trigger if exists a_closed_final on public.sabotay_groups;
create trigger a_closed_final before update on public.tikane_sessions for each row execute function public.lock_closed_account();
create trigger a_closed_final before update on public.sabotay_groups  for each row execute function public.lock_closed_account();

-- no reversal inside a closed account
create or replace function public.lock_closed_reversal() returns trigger
language plpgsql as $$
declare v_end date;
begin
  if new.type = 'reversal' then
    if new.session_id is not null then
      select end_date into v_end from public.tikane_sessions where id = new.session_id;
    elsif new.group_id is not null then
      select end_date into v_end from public.sabotay_groups where id = new.group_id;
    end if;
    if v_end is not null and public.haiti_today() > v_end then raise exception 'account_closed'; end if;
  end if;
  return new;
end $$;

drop trigger if exists a_closed_final on public.transactions;
create trigger a_closed_final before insert on public.transactions for each row execute function public.lock_closed_reversal();

-- no reordering of the hands of a closed Sabotay
create or replace function public.lock_closed_hands() returns trigger
language plpgsql as $$
declare v_end date;
begin
  if new.position is distinct from old.position then
    select end_date into v_end from public.sabotay_groups where id = old.group_id;
    if v_end is not null and public.haiti_today() > v_end then raise exception 'account_closed'; end if;
  end if;
  return new;
end $$;

drop trigger if exists a_closed_final on public.sabotay_hands;
create trigger a_closed_final before update on public.sabotay_hands for each row execute function public.lock_closed_hands();

revoke all on function public.lock_closed_account(), public.lock_closed_reversal(), public.lock_closed_hands() from public, anon, authenticated;
