<script lang="ts">
  import { auth } from '../lib/state/auth.svelte';
  import { t, errText } from '../lib/state/ui.svelte';
  import LangSwitch from '../lib/ui/LangSwitch.svelte';
  let code = $state(''), err = $state(''), busy = $state(false);
  async function submit(e: SubmitEvent) {
    e.preventDefault(); err = '';
    if (code.replace(/\D/g, '').length !== 6) { err = t('mfa_six'); return; }
    busy = true;
    try { await auth.verifyMfa(code); } catch (x) { err = errText(x); code = ''; } finally { busy = false; }
  }
</script>

<div class="panel" style="min-height:100vh;align-items:center">
  <form onsubmit={submit} novalidate>
    <div style="display:flex;justify-content:flex-end"><LangSwitch /></div>
    <div class="mfa-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="30" height="30"><path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z M9 12l2 2 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
    <h1 style="margin:12px 0 6px">{t('mfa_title')}</h1>
    <p class="muted">{t('mfa_ask')}</p>
    <label class="field"><span>{t('mfa_code')}</span>
      <!-- svelte-ignore a11y_autofocus -->
      <input class="mfa-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123 456" autofocus bind:value={code} /></label>
    <div class="err" role="alert">{err}</div>
    <button class="btn primary block" disabled={busy}>{busy ? t('loading') : t('mfa_go')}</button>
    <p class="muted small" style="margin-top:14px">{t('mfa_lost')}</p>
    <button class="btn block" type="button" style="margin-top:6px" onclick={() => auth.signOut()}>{t('signout')}</button>
  </form>
</div>

<style>
  .mfa-ic{width:58px;height:58px;border-radius:18px;display:grid;place-items:center;background:var(--accent-soft, rgba(16,120,80,.12));color:var(--accent, currentColor);margin-top:18px}
  .mfa-code{font-size:26px;letter-spacing:.3em;text-align:center;font-variant-numeric:tabular-nums}
  .small{font-size:.88rem}
</style>
