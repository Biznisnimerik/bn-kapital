<script lang="ts">
  import { onMount } from 'svelte';
  import { t, ui, errText } from '../state/ui.svelte';
  import { factors, startEnroll, verify, remove, type Factor } from '../mfa';

  /** Settings card: turn two-step verification on (scan the QR, type the code) or off (two presses). */
  let list = $state<Factor[] | null>(null), setup = $state<{ id: string; qr: string; secret: string } | null>(null);
  let code = $state(''), err = $state(''), busy = $state(false), offArmed = $state(false), showSecret = $state(false);
  async function load() { try { list = await factors(); } catch (x) { err = errText(x); list = []; } }
  onMount(load);
  async function begin() {
    busy = true; err = '';
    try { setup = await startEnroll(); code = ''; } catch (x) { err = errText(x); } finally { busy = false; }
  }
  async function confirm(e: SubmitEvent) {
    e.preventDefault(); if (!setup) return;
    if (code.replace(/\D/g, '').length !== 6) { err = t('mfa_six'); return; }
    busy = true; err = '';
    try { await verify(setup.id, code); setup = null; ui.say(t('mfa_on_done')); await load(); } catch (x) { err = errText(x); } finally { busy = false; }
  }
  async function turnOff() {
    if (!offArmed) { offArmed = true; return; }
    busy = true; err = '';
    try { for (const f of list ?? []) await remove(f.id); offArmed = false; ui.say(t('mfa_off_done')); await load(); }
    catch (x) { err = errText(x); } finally { busy = false; }
  }
  // the QR is an SVG data URL made by Supabase Auth: shown as an image, never injected as HTML
  const qrSrc = $derived(setup ? (setup.qr.startsWith('data:') ? setup.qr : `data:image/svg+xml;utf8,${encodeURIComponent(setup.qr)}`) : '');
</script>

<div class="card ts">
  <div class="ts-head">
    <span class="ts-ic" class:on={list?.length} aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20"><path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>{#if list?.length}<path d="M9 12l2 2 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>{/if}</svg></span>
    <div><b>{t('mfa_title')}</b><small class="muted">{list === null ? t('loading') : list.length ? t('mfa_is_on') : t('mfa_is_off')}</small></div>
  </div>
  <p class="muted small">{t('mfa_why')}</p>

  {#if setup}
    <ol class="steps">
      <li>{t('mfa_step1')}</li>
      <li>{t('mfa_step2')}</li>
    </ol>
    <img class="qr" src={qrSrc} alt={t('mfa_qr_alt')} width="200" height="200" />
    <button type="button" class="link" onclick={() => (showSecret = !showSecret)}>{t('mfa_manual')}</button>
    {#if showSecret}<code class="secret">{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code>{/if}
    <form onsubmit={confirm} class="ts-form">
      <input class="ts-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123 456" aria-label={t('mfa_code')} bind:value={code} />
      <button class="btn primary" disabled={busy || !ui.online}>{busy ? t('loading') : t('mfa_activate')}</button>
    </form>
    <button type="button" class="btn sm" onclick={() => (setup = null)}>{t('cancel')}</button>
  {:else if list && !list.length}
    <button type="button" class="btn primary" disabled={busy || !ui.online} onclick={begin}>{t('mfa_turn_on')}</button>
  {:else if list?.length}
    {#if offArmed}<div class="banner warn" role="alert">{t('mfa_off_sure')}</div>{/if}
    <div class="ts-row">
      {#if offArmed}<button type="button" class="btn sm" onclick={() => (offArmed = false)}>{t('cancel')}</button>{/if}
      <button type="button" class="btn sm" class:danger={offArmed} disabled={busy || !ui.online} onclick={turnOff}>{offArmed ? t('mfa_off_confirm') : t('mfa_turn_off')}</button>
    </div>
  {/if}
  {#if !ui.online}<small class="muted">{t('needs_online')}</small>{/if}
  {#if err}<div class="err" role="alert">{err}</div>{/if}
</div>

<style>
  .ts{display:flex;flex-direction:column;gap:10px;text-align:left}
  .ts-head{display:flex;gap:12px;align-items:center}
  .ts-head div{display:flex;flex-direction:column}
  .ts-ic{width:40px;height:40px;border-radius:12px;display:grid;place-items:center;background:rgba(127,127,127,.12);flex:none;transition:background-color .2s ease,color .2s ease}
  .ts-ic.on{background:var(--accent-soft, rgba(29,79,145,.14));color:var(--accent, #1d4f91)}
  .small{font-size:.88rem;margin:0}
  .steps{margin:0;padding-left:20px;display:grid;gap:4px}
  .qr{align-self:center;background:#fff;border-radius:14px;padding:10px;animation:ts-in .25s cubic-bezier(0.22, 1, 0.36, 1)}
  .secret{align-self:center;font-size:15px;letter-spacing:.08em;user-select:all;word-break:break-all;text-align:center}
  .ts-form{display:flex;gap:8px}
  .ts-code{flex:1;font-size:20px;letter-spacing:.25em;text-align:center;font-variant-numeric:tabular-nums}
  .ts-row{display:flex;gap:8px;justify-content:flex-end}
  .btn.danger{background:var(--danger, #c0392b);color:#fff;border-color:transparent}
  @keyframes ts-in{from{opacity:0;transform:scale(.96)}to{opacity:1;transform:none}}
  @media (prefers-reduced-motion: reduce){.qr{animation:none}}
</style>
