<script lang="ts">
  import { auth } from '../lib/state/auth.svelte';
  import { t, errText } from '../lib/state/ui.svelte';
  import LangSwitch from '../lib/ui/LangSwitch.svelte';
  // first Google sign-in: business name now, phone and location optional (they can be added later in Settings)
  // pre-filled with what was typed at sign-up (e-mail accounts), so a failed first attempt is just one tap to retry
  const md = (auth.session?.user.user_metadata ?? {}) as Record<string, string | undefined>;
  let name = $state(md.business_name ?? ''), phone = $state(md.phone ?? ''), address = $state(md.address ?? ''), busy = $state(false);
  let err = $state(auth.workspaceError ? errText(auth.workspaceError) : '');
  async function submit(e: SubmitEvent) {
    e.preventDefault(); err = '';
    if (name.trim().length < 2) { err = t('e_invalid_name'); return; }
    if (phone.trim() && !/^[\d\s+()-]{8,20}$/.test(phone.trim())) { err = t('bl_e_phone'); return; }
    busy = true;
    try { await auth.createWorkspace(name, phone, address); } catch (x) { err = errText(x); } finally { busy = false; }
  }
</script>

<div class="panel" style="min-height:100vh;align-items:center">
  <form onsubmit={submit} novalidate>
    <div style="display:flex;justify-content:flex-end"><LangSwitch /></div>
    <h1 style="margin:16px 0 6px">{t('onb_title')}</h1>
    <p class="muted">{t('onb_help')}</p>
    <label class="field"><span>{t('business_name')}</span><input bind:value={name} maxlength="60" autocomplete="organization" /></label>
    <label class="field"><span>{t('biz_phone_opt')}</span><input type="tel" inputmode="tel" bind:value={phone} maxlength="20" autocomplete="tel" placeholder="+509 …" /></label>
    <label class="field"><span>{t('biz_address')}</span><input bind:value={address} maxlength="160" autocomplete="address-level2" /></label>
    <div class="err" role="alert">{err}</div>
    <button class="btn primary block" disabled={busy}>{busy ? t('loading') : t('save')}</button>
    <button class="btn block" type="button" style="margin-top:10px" onclick={() => auth.signOut()}>{t('signout')}</button>
  </form>
</div>
