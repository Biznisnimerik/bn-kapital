<script lang="ts">
  import { auth } from '../lib/state/auth.svelte';
  import { t, ui, errText } from '../lib/state/ui.svelte';
  import LangSwitch from '../lib/ui/LangSwitch.svelte';
  let pw = $state(''), pw2 = $state(''), err = $state(''), busy = $state(false);
  async function submit(e: SubmitEvent) {
    e.preventDefault(); err = '';
    if (pw.length < 8) { err = t('e_pw_short'); return; }
    if (pw !== pw2) { err = t('e_pw_mismatch'); return; }
    busy = true;
    try { await auth.setNewPassword(pw); ui.say(t('np_done')); } catch (x) { err = errText(x); } finally { busy = false; }
  }
</script>

<div class="panel" style="min-height:100vh;align-items:center">
  <form onsubmit={submit} novalidate>
    <div style="display:flex;justify-content:flex-end"><LangSwitch /></div>
    <h1 style="margin:16px 0 6px">{t('np_title')}</h1>
    <p class="muted">{t('np_help')}</p>
    <label class="field"><span>{t('np_new')}</span><input type="password" autocomplete="new-password" bind:value={pw} /></label>
    <label class="field"><span>{t('np_repeat')}</span><input type="password" autocomplete="new-password" bind:value={pw2} /></label>
    <div class="err" role="alert">{err}</div>
    <button class="btn primary block" disabled={busy}>{busy ? t('loading') : t('save')}</button>
    <button class="btn block" type="button" style="margin-top:10px" onclick={() => auth.signOut()}>{t('signout')}</button>
  </form>
</div>
