-- =====================================================================
-- Audit log retention after an account is deleted (Google Play deletion page, 2026-12-09)
--   The public page #/legal/delete promises that the security (audit) log of a deleted business
--   is kept 90 days at most, then erased. audit_log has no foreign key to workspaces (the log must
--   survive the row it describes), so a daily job erases the entries of businesses that no longer
--   exist once they are 90 days old. Entries of live businesses and platform entries (no workspace) stay.
-- (run AFTER 20261209090000_account_deletion.sql; safe to run more than once)
-- =====================================================================

create index if not exists audit_log_ws_at on public.audit_log (workspace_id, at);

create or replace function public.purge_deleted_audit() returns integer
language plpgsql security definer set search_path = public as $$
declare v_n integer;
begin
  delete from public.audit_log a
   where a.workspace_id is not null
     and a.at < now() - interval '90 days'
     and not exists (select 1 from public.workspaces w where w.id = a.workspace_id);
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.purge_deleted_audit() from public, anon, authenticated;

do $$ begin
  if to_regnamespace('cron') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'bn-audit-purge';
    perform cron.schedule('bn-audit-purge', '30 7 * * *', 'select public.purge_deleted_audit()');   -- 3:30 Haiti (UTC-4)
  end if;
end $$;
