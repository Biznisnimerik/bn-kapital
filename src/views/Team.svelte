<script lang="ts">
  import { onMount } from 'svelte';
  import { supabase } from '../lib/supabase';
  import { auth } from '../lib/state/auth.svelte';
  import { ui, t, errText, locale } from '../lib/state/ui.svelte';
  import type { Key } from '../lib/i18n/ht';
  import type { Role } from '../lib/domain/types';
  import Dialog from '../lib/ui/Dialog.svelte';
  import { router } from '../lib/router.svelte';

  type Member = { id: string; name: string; email: string | null; role: Exclude<Role, 'owner'>; created_at: string; me: boolean };
  type Invite = { id: string; name: string; role: Exclude<Role, 'owner'>; expires_at: string };
  type Team = { used: number; max_users: number | null; my_role: Role; owner: { email: string | null } | null; members: Member[]; invites: Invite[] };
  const ROLES = ['manager', 'agent', 'viewer'] as const;

  let team = $state<Team | null>(null), loadErr = $state(''), busy = $state(false), err = $state('');
  let inv = $state<{ name: string; role: (typeof ROLES)[number] } | null>(null);
  let code = $state<{ code: string; name: string } | null>(null), copied = $state(false);
  let ask = $state<{ title: string; body: string; run: () => Promise<void> } | null>(null);
  const owner = $derived(auth.isOwner);
  const full = $derived(!!team && team.max_users !== null && team.used >= team.max_users);
  const link = $derived(code ? `${location.origin}/?invite=${code.code}` : '');
  const day = (iso: string) => new Date(iso).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
  const roleName = (r: Role) => t(`role_${r}` as Key);

  async function load() {
    loadErr = '';
    const { data, error } = await supabase.rpc('team_list');
    if (error) { loadErr = errText(error); return; }
    team = data as Team;
  }
  onMount(load);

  async function run(fn: () => PromiseLike<{ error: unknown }>, after?: () => void) {
    busy = true; err = '';
    try { const { error } = await fn(); if (error) throw error; after?.(); await load(); }
    catch (x) { err = errText(x); ui.say(err); }
    finally { busy = false; }
  }
  async function createCode(e: SubmitEvent) {
    e.preventDefault(); if (!inv) return;
    const name = inv.name.trim(); if (!name) { err = t('e_invalid_name'); return; }
    busy = true; err = '';
    try {
      const { data, error } = await supabase.rpc('team_invite', { p_role: inv.role, p_name: name });
      if (error) throw error;
      code = { code: data as string, name }; inv = null; copied = false; await load();
    } catch (x) { err = errText(x); } finally { busy = false; }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(`${t('team_code_title')}: ${code?.code}\n${link}`); copied = true; } catch { /* clipboard refused */ }
  }
  async function share() {
    if (navigator.share) { try { await navigator.share({ title: auth.workspace?.business_name ?? '', text: `${t('team_code_title')}: ${code?.code}`, url: link }); } catch { /* closed */ } }
    else await copy();
  }
  const remove = (m: Member) => (ask = { title: t('team_remove'), body: t('team_remove_q', { name: m.name }), run: () => run(() => supabase.rpc('team_remove', { p_member: m.id })) });
  const leave = () => (ask = { title: t('team_leave'), body: t('team_leave_q', { biz: auth.workspace?.business_name ?? '' }),
    run: () => run(() => supabase.rpc('team_leave'), () => { if (auth.session) void auth.apply(auth.session); router.go('/'); }) });
  const setRole = (m: Member, role: string) => run(() => supabase.rpc('team_set_role', { p_member: m.id, p_role: role }));
</script>

<div class="team">
  <p class="muted">{t('team_help')}</p>

  {#if loadErr}<div class="banner warn" role="alert">{loadErr} <button class="btn sm" onclick={load}>↻</button></div>
  {:else if !team}<div class="empty">{t('loading')}</div>
  {:else}
    <div class="seats">
      <b>{team.max_users === null ? team.used : t('team_seats', { used: team.used, max: team.max_users })}</b>
      {#if !owner}<span class="pill">{t('team_my_role', { role: roleName(auth.role) })}</span>{/if}
    </div>

    <div class="list">
      <div class="row mrow">
        <span class="av" aria-hidden="true">★</span>
        <div class="mid"><b>{t('team_owner')}</b><small class="muted">{team.owner?.email ?? ''}{owner ? ` · ${t('team_you')}` : ''}</small></div>
        <span class="pill own">{roleName('owner')}</span>
      </div>
      {#each team.members as m (m.id)}
        <div class="row mrow">
          <span class="av" aria-hidden="true">{m.name.slice(0, 1).toUpperCase()}</span>
          <div class="mid"><b>{m.name}{m.me ? ` · ${t('team_you')}` : ''}</b><small class="muted">{m.email ?? ''}</small></div>
          {#if owner}
            <select class="rsel" aria-label={t('team_change_role')} value={m.role} disabled={busy || !ui.online} onchange={(e) => setRole(m, (e.currentTarget as HTMLSelectElement).value)}>
              {#each ROLES as r (r)}<option value={r}>{roleName(r)}</option>{/each}
            </select>
            <button class="btn sm danger" disabled={busy || !ui.online} onclick={() => remove(m)}>{t('team_remove')}</button>
          {:else}<span class="pill">{roleName(m.role)}</span>{/if}
        </div>
      {/each}
    </div>

    {#if owner}
      {#if team.invites.length}
        <h3 class="sub">{t('team_pending')}</h3>
        <div class="list">
          {#each team.invites as i (i.id)}
            <div class="row mrow">
              <div class="mid"><b>{i.name}</b><small class="muted">{roleName(i.role)} · {t('team_expires', { d: day(i.expires_at) })}</small></div>
              <button class="btn sm" disabled={busy || !ui.online} onclick={() => run(() => supabase.rpc('team_revoke_invite', { p_invite: i.id }))}>{t('team_revoke')}</button>
            </div>
          {/each}
        </div>
      {/if}
      {#if full}
        <div class="banner warn" role="status">{t('team_full')} <a href="#/billing">{t('cap_upgrade')}</a></div>
      {:else}
        <button class="btn primary block" style="margin-top:14px" disabled={!ui.online} onclick={() => { inv = { name: '', role: 'agent' }; err = ''; }}>+ {t('team_invite')}</button>
      {/if}
    {:else}
      <button class="btn block" style="margin-top:14px" disabled={busy || !ui.online} onclick={leave}>{t('team_leave')}</button>
    {/if}

    <h3 class="sub">{t('team_role')}</h3>
    <dl class="roles">
      {#each ['owner', ...ROLES] as r (r)}<div><dt>{roleName(r as Role)}</dt><dd class="muted">{t(`role_${r}_d` as Key)}</dd></div>{/each}
    </dl>
  {/if}
</div>

<Dialog open={!!inv} title={t('team_invite')} onclose={() => (inv = null)}>
  {#if inv}
    <form onsubmit={createCode} novalidate>
      <label class="field"><span>{t('team_name')}</span><input bind:value={inv.name} maxlength="80" autocomplete="off" /></label>
      <fieldset class="field rpick"><legend>{t('team_role')}</legend>
        {#each ROLES as r (r)}
          <label class="ropt" class:on={inv.role === r}><input type="radio" name="role" value={r} bind:group={inv.role} /><span><b>{roleName(r)}</b><small class="muted">{t(`role_${r}_d` as Key)}</small></span></label>
        {/each}
      </fieldset>
      <div class="err" role="alert">{err}</div>
      <div class="bar"><button class="btn" type="button" onclick={() => (inv = null)}>{t('cancel')}</button><button class="btn primary" disabled={busy || !ui.online}>{t('team_create_code')}</button></div>
    </form>
  {/if}
</Dialog>

<Dialog open={!!code} title={t('team_code_title')} onclose={() => (code = null)}>
  {#if code}
    <p class="code" aria-live="polite">{code.code.slice(0, 4)}-{code.code.slice(4)}</p>
    <p class="muted">{t('team_code_help', { name: code.name })}</p>
    <div class="bar"><button class="btn" onclick={copy}>{copied ? t('team_copied') : t('team_copy_link')}</button><button class="btn primary" onclick={share}>{t('team_share')}</button></div>
  {/if}
</Dialog>

<Dialog open={!!ask} title={ask?.title} onclose={() => (ask = null)}>
  {#if ask}
    <p>{ask.body}</p>
    <div class="bar"><button class="btn" onclick={() => (ask = null)}>{t('cancel')}</button><button class="btn danger" disabled={busy} onclick={async () => { const a = ask; ask = null; await a?.run(); }}>{t('confirm')}</button></div>
  {/if}
</Dialog>

<style>
  .team{max-width:680px}
  .seats{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:6px 0 10px}
  .mrow{display:flex;align-items:center;gap:12px;padding:12px 14px}
  .mrow .mid{flex:1;min-width:0;display:flex;flex-direction:column}
  .mrow .mid small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .av{width:36px;height:36px;border-radius:50%;display:grid;place-items:center;background:var(--soft, rgba(127,127,127,.12));font-weight:700;flex:none}
  .pill{font-size:.8rem;padding:3px 10px;border-radius:999px;background:var(--soft, rgba(127,127,127,.12));white-space:nowrap}
  .pill.own{background:var(--accent-soft, rgba(16,120,80,.14))}
  .rsel{max-width:120px}
  .sub{margin:20px 0 8px;font-size:1rem}
  .roles{display:grid;gap:10px;margin:0}
  .roles dt{font-weight:700}
  .roles dd{margin:2px 0 0}
  .rpick{border:0;padding:0;margin:0;display:grid;gap:8px}
  .rpick legend{margin-bottom:6px}
  .ropt{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border:1px solid var(--line);border-radius:12px;cursor:pointer;transition:border-color .15s ease,background-color .15s ease}
  .ropt.on{border-color:var(--accent, currentColor);background:var(--accent-soft, rgba(16,120,80,.08))}
  .ropt span{display:flex;flex-direction:column}
  .code{font:700 2rem/1.2 ui-monospace,monospace;letter-spacing:.12em;text-align:center;margin:8px 0 12px;user-select:all}
</style>
