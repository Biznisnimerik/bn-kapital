-- Push keys live in Vault (encrypted), never in the repo or the app:
--   push_secret   : random, generated here; the database sends it, the "push" Edge Function checks it
--   push_url      : address of the "push" Edge Function
--   vapid_public / vapid_private : created once by the Edge Function itself (push_set_vapid), never overwritten
-- Only the Edge Function (service_role) reads them; the app reads the PUBLIC key only.
-- (run AFTER 20261205100000_messages_push.sql; safe to run more than once; does nothing without Vault)
create or replace function public.push_config() returns jsonb
language plpgsql security definer set search_path = public as $$
declare j jsonb;
begin
  if to_regnamespace('vault') is null then return '{}'; end if;
  execute $q$select jsonb_object_agg(name, decrypted_secret) from vault.decrypted_secrets
             where name in ('push_secret','vapid_public','vapid_private')$q$ into j;
  return coalesce(j, '{}');
end $$;
revoke all on function public.push_config() from public, anon, authenticated;

create or replace function public.push_set_vapid(p_public text, p_private text) returns void
language plpgsql security definer set search_path = public as $$
declare v_has boolean;
begin
  if to_regnamespace('vault') is null then return; end if;
  if char_length(coalesce(p_public, '')) not between 80 and 100 or char_length(coalesce(p_private, '')) not between 40 and 50 then raise exception 'invalid_input'; end if;
  execute $q$select exists (select 1 from vault.secrets where name = 'vapid_public')$q$ into v_has;
  if v_has then return; end if;                                   -- never replace keys phones already use
  execute 'select vault.create_secret($1, $2)' using p_private, 'vapid_private';
  execute 'select vault.create_secret($1, $2)' using p_public, 'vapid_public';
end $$;
revoke all on function public.push_set_vapid(text, text) from public, anon, authenticated;

-- the app needs the public key to subscribe a phone
create or replace function public.push_public_key() returns text
language plpgsql stable security definer set search_path = public as $$
declare v text;
begin
  if to_regnamespace('vault') is null then return null; end if;
  execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'vapid_public'$q$ into v;
  return v;
end $$;
revoke all on function public.push_public_key() from public;
grant execute on function public.push_public_key() to anon, authenticated;

do $$ declare v_has boolean; begin
  if to_regnamespace('vault') is null then return; end if;
  execute 'grant execute on function public.push_config() to service_role';
  execute 'grant execute on function public.push_set_vapid(text, text) to service_role';
  execute $q$select exists (select 1 from vault.secrets where name = 'push_secret')$q$ into v_has;
  if not v_has then
    execute 'select vault.create_secret($1, $2)'
      using encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text || clock_timestamp()::text, 'UTF8')), 'hex'), 'push_secret';
  end if;
  execute $q$select exists (select 1 from vault.secrets where name = 'push_url')$q$ into v_has;
  if not v_has then
    execute 'select vault.create_secret($1, $2)' using 'https://dkxtvsqtimzpyeyrjpsx.supabase.co/functions/v1/push', 'push_url';
  end if;
end $$;

notify pgrst, 'reload schema';
