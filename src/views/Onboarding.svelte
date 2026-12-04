<script lang="ts">
  import { auth } from '../lib/state/auth.svelte';
  import { t, errText } from '../lib/state/ui.svelte';
  import LangSwitch from '../lib/ui/LangSwitch.svelte';
  // first Google sign-in: business name now, phone and location optional (they can be added later in Settings)
  // pre-filled with what was typed at sign-up (e-mail accounts), so a failed first attempt is just one tap to retry
  const md = (auth.session?.user.user_metadata ?? {}) as Record<string, string | undefined>;
  let name = $state(md.business_name ?? ''), phone = $state(md.phone ?? ''), address = $state(md.address ?? ''), busy = $state(false);
  let err = $state(auth.workspaceError ? errText(auth.workspaceError) : '');
  // invited by a business: join its team instead of creating a business
  let code = $state(''), joinErr = $state(auth.inviteError ? errText(auth.inviteError) : ''), joining = $state(false);
  async function join(e: SubmitEvent) {
    e.preventDefault(); joinErr = '';
    if (code.replace(/[^A-Za-z0-9]/g, '').length !== 8) { joinErr = t('e_invite_invalid'); return; }
    joining = true;
    try { await auth.joinTeam(code); } catch (x) { joinErr = errText(x); } finally { joining = false; }
  }
  async function submit(e: SubmitEvent) {
    e.preventDefault(); err = '';
    if (name.trim().length < 2) { err = t('e_invalid_name'); return; }
    if (phone.trim() && !/^[\d\s+()-]{8,20}$/.test(phone.trim())) { err = t('bl_e_phone'); return; }
    busy = true;
    try { await auth.createWorkspace(name, phone, address); } catch (x) { err = errText(x); } finally { busy = false; }
  }
</script>

<div class="panel" style="min-height:100vh;align-items:center">
  <div class="onb">
  <div style="display:flex;justify-content:flex-end"><LangSwitch /></div>
  <form class="card join" onsubmit={join} novalidate>
    <b>{t('team_join_title')}</b>
    <p class="muted" style="margin:4px 0 0">{t('team_join_help')}</p>
    <label class="field"><span>{t('team_join_code')}</span><input bind:value={code} maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX" /></label>
    <div class="err" role="alert">{joinErr}</div>
    <button class="btn block" disabled={joining}>{joining ? t('loading') : t('team_join_btn')}</button>
  </form>
  <form onsubmit={submit} novalidate>
    <h1 style="margin:16px 0 6px">{t('team_or_create')}</h1>
    <p class="muted">{t('onb_help')}</p>
    <label class="field"><span>{t('business_name')}</span><input bind:value={name} maxlength="60" autocomplete="organization" /></label>
    <label class="field"><span>{t('biz_phone_opt')}</span><input type="tel" inputmode="tel" bind:value={phone} maxlength="20" autocomplete="tel" placeholder="+509 …" /></label>
    <label class="field"><span>{t('biz_address')}</span><input bind:value={address} maxlength="160" autocomplete="address-level2" /></label>
    <div class="err" role="alert">{err}</div>
    <button class="btn primary block" disabled={busy}>{busy ? t('loading') : t('save')}</button>
    <button class="btn block" type="button" style="margin-top:10px" onclick={() => auth.signOut()}>{t('signout')}</button>
  </form>
  </div>
</div>

<style>
  .onb{width:100%;max-width:440px}
  .join{padding:14px;margin:14px 0 8px}
</style>
