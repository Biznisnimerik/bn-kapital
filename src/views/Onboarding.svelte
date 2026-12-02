<script lang="ts">
  import { auth } from '../lib/state/auth.svelte';
  import { t, errText } from '../lib/state/ui.svelte';
  import LangSwitch from '../lib/ui/LangSwitch.svelte';
  let name = $state(''), busy = $state(false), err = $state('');
  async function submit(e: SubmitEvent) {
    e.preventDefault(); err = '';
    if (name.trim().length < 2) { err = t('e_invalid_name'); return; }
    busy = true;
    try { await auth.createWorkspace(name); } catch (x) { err = errText(x); } finally { busy = false; }
  }
</script>

<div class="panel" style="min-height:100vh;align-items:center">
  <form onsubmit={submit} novalidate>
    <div style="display:flex;justify-content:flex-end"><LangSwitch /></div>
    <h1 style="margin:16px 0 6px">{t('onb_title')}</h1>
    <p class="muted">{t('onb_help')}</p>
    <label class="field"><span>{t('business_name')}</span><input bind:value={name} maxlength="60" autocomplete="organization" /></label>
    <div class="err" role="alert">{err}</div>
    <button class="btn primary block" disabled={busy}>{busy ? t('loading') : t('save')}</button>
    <button class="btn block" type="button" style="margin-top:10px" onclick={() => auth.signOut()}>{t('signout')}</button>
  </form>
</div>
