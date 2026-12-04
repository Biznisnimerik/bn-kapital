-- Push notifications call the "push" Edge Function from the database (pg_net); plan reminders run daily (pg_cron).
-- Supabase only (the local test database skips them). Run BEFORE 20261205100000_messages_push.sql.
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then create extension if not exists pg_net; end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then create extension if not exists pg_cron; end if;
end $$;
