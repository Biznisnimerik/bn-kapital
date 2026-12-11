<script lang="ts">
  import ModuleIcon from '../lib/ui/ModuleIcon.svelte';
  import { MODULES } from '../lib/domain/modules';
  import type { Key } from '../lib/i18n';
  import { auth, pendingInvite } from '../lib/state/auth.svelte';
  import InstallApp from '../lib/ui/InstallApp.svelte';
  /** opened from a team invite link (like WhatsApp): create the account here, the app then joins the business by itself */
  const invited = !!pendingInvite();
  import { t } from '../lib/state/ui.svelte';
  import LangSwitch from '../lib/ui/LangSwitch.svelte';
  import Wallet from '../lib/ui/Wallet.svelte';
  // new visitors land on "Create account"; a phone that has already signed in once opens on "Sign in"
  const KNOWN = 'bnk-known';
  const known = (() => { try { return localStorage.getItem(KNOWN) === '1'; } catch { return false; } })();
  const remember = () => { try { localStorage.setItem(KNOWN, '1'); } catch { /* storage unavailable */ } };
  let mode = $state<'in' | 'up' | 'reset'>(known ? 'in' : 'up');
  const go = (m: typeof mode) => { mode = m; err = ''; info = ''; };
  let email = $state(''), password = $state(''), biz = $state(''), phone = $state(''), address = $state('');
  let busy = $state(false), err = $state(''), info = $state('');
  async function submit(e: SubmitEvent) {
    e.preventDefault(); err = ''; info = '';
    if (mode === 'up' && biz.trim().length < 2) { err = t('e_invalid_name'); return; }
    if (mode === 'up' && !/^[\d\s+()-]{8,20}$/.test(phone.trim())) { err = t('bl_e_phone'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { err = t('e_email'); return; }
    if (mode === 'reset') {
      busy = true;
      try { await auth.requestPasswordReset(email); info = t('reset_sent'); } catch { err = t('e_rate_limited'); } finally { busy = false; }
      return;
    }
    if (password.length < 8) { err = t('e_pw_short'); return; }
    busy = true;
    try {
      if (mode === 'in') { await auth.signIn(email.trim(), password); remember(); }
      else if (!(await auth.signUp(email.trim(), password, biz, phone, address))) { info = t('e_confirm_email'); remember(); mode = 'in'; }
      else remember();
    } catch (x) { err = mode === 'in' ? t('e_auth') : (x as Error).message || t('e_generic'); }
    finally { busy = false; }
  }
  async function google() {
    err = ''; info = ''; busy = true; remember();
    try { await auth.signInWithGoogle(); } catch { err = t('e_google'); busy = false; }
  }
</script>

<div class="auth">
  <section class="hero">
    <div class="top" style="color:#fff"><div class="brand"><img src="/logo.png" alt="" width="34" height="34" />Biznis Nimerik Kapital</div><LangSwitch /></div>
    <h1 class="lg-title">{#each t('hero_title').replace(/\.\s+/g, '.\n').split('\n') as part, n (n)}<span class:lg-soft={n > 0}>{part}</span>{' '}{/each}</h1>
    <p class="lg-lead">{t('hero_lead')}</p>
    <div class="lg-body">
      <div class="lg-info">
        <h3 class="lg-h">{t('login_services')}</h3>
        <ul class="lg-mods">
          {#each MODULES as m, n (m.code)}<li class="lm-{m.code}" style:--d="{420 + n * 60}ms"><span class="lg-mi"><ModuleIcon code={m.code} size={18} /></span>{t(`mod_${m.code}` as Key)}</li>{/each}
        </ul>
        <ul class="lg-trust">
          {#each ['login_trust_1', 'login_trust_2', 'login_trust_3'] as k, n (k)}<li style:--d="{820 + n * 90}ms"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" /></svg>{t(k as Key)}</li>{/each}
        </ul>
      </div>
      <Wallet />
    </div>
  </section>
  <main class="panel">
    {#if invited}<div class="banner" role="status" style="margin-bottom:12px">{t('lg_invited')}</div><InstallApp />{/if}
    <form onsubmit={submit} novalidate>
      {#if mode === 'reset'}
        <h2 style="margin:0 0 4px">{t('reset_title')}</h2><p class="muted" style="margin:0">{t('reset_help')}</p>
      {:else}
        <div class="seg" role="tablist" style="margin-bottom:4px">
          <button type="button" role="tab" aria-selected={mode === 'up'} onclick={() => go('up')}>{t('signup')}</button>
          <button type="button" role="tab" aria-selected={mode === 'in'} onclick={() => go('in')}>{t('signin')}</button>
        </div>
      {/if}
      {#if mode === 'up'}
        <label class="field"><span>{t('business_name')}</span><input bind:value={biz} autocomplete="organization" maxlength="60" /></label>
        <label class="field"><span>{t('biz_phone')}</span><input type="tel" inputmode="tel" bind:value={phone} autocomplete="tel" maxlength="20" placeholder="+509 …" /></label>
        <label class="field"><span>{t('biz_address')}</span><input bind:value={address} autocomplete="street-address" maxlength="160" placeholder={t('biz_address_ph')} /></label>
      {/if}
      <label class="field"><span>{t('email')}</span><input type="email" inputmode="email" autocomplete="email" bind:value={email} /></label>
      {#if mode !== 'reset'}<label class="field"><span>{t('password')}</span><input type="password" autocomplete={mode === 'in' ? 'current-password' : 'new-password'} bind:value={password} /></label>{/if}
      {#if mode === 'in'}<button type="button" class="link" style="padding:6px 0;min-height:32px" onclick={() => go('reset')}>{t('forgot_pw')}</button>{/if}
      <div class="err" role="alert">{err}</div>
      {#if info}<div class="banner">{info}</div>{/if}
      <button class="btn primary block" disabled={busy}>{busy ? t('loading') : mode === 'in' ? t('signin') : mode === 'up' ? t('create_account') : t('reset_send')}</button>
      {#if mode === 'reset'}
        <button type="button" class="btn block" style="margin-top:10px" onclick={() => go('in')}>{t('back')}</button>
      {:else}
        <div class="divider">{t('or_google')}</div>
        <button type="button" class="gbtn" onclick={google} disabled={busy}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75z"/></svg>
          {t('google_continue')}
        </button>
        {#if mode === 'up'}<p class="muted" style="margin:8px 0 0;text-align:center">{t('google_later')}</p>{/if}
      {/if}
      <p class="muted" style="text-align:center;margin:14px 0 0;font-size:12.5px;line-height:1.5">{t('login_legal')} <a href="#/legal/terms">{t('ab_terms')}</a> · <a href="#/legal/privacy">{t('ab_privacy')}</a></p>
    </form>
  </main>
</div>

<style>
  .hero h1.lg-title{font-family:"Plus Jakarta Sans",system-ui,sans-serif;font-weight:800;letter-spacing:-.035em;line-height:1.02;font-size:clamp(34px,4.4vw,56px);max-width:none}
  .lg-title span{display:block}.lg-title .lg-soft{color:#a9c1f7}
  .lg-h{margin:26px 0 10px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.1em;color:#c9d6ec;font-family:inherit}
  .lg-mods{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;max-width:460px}
  .lg-mods li{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.12);font-weight:600;font-size:14px;animation:lg-in .5s var(--d) var(--ease-enter) both}
  .lg-mi{flex:none;width:32px;height:32px;border-radius:9px;display:grid;place-items:center;background:color-mix(in srgb,var(--mc) 22%,transparent);color:var(--mc)}
  .lm-tikane{--mc:#8fb4f0}.lm-sabotay{--mc:#f2c94c}.lm-solidarite{--mc:#ff8a9a}.lm-kredi{--mc:#6fd3d8}.lm-epay{--mc:#b9a3fb}.lm-ekonomi{--mc:#7fdcae}
  .lg-trust{list-style:none;margin:18px 0 26px;padding:0;display:grid;gap:8px;font-size:14px;color:#e4ebf7}
  .lg-trust li{display:flex;align-items:center;gap:10px;animation:lg-in .5s var(--d) var(--ease-enter) both}.lg-trust svg{flex:none;color:#f2c94c}
  /* entrance: the title lines rise one after the other, then the lead, the services, the trust points; the form panel rises beside them */
  .lg-title span{animation:lg-up .8s cubic-bezier(.16,1,.3,1) both}.lg-title span:nth-child(2){animation-delay:.12s}
  .lg-lead{animation:lg-in .6s .28s var(--ease-enter) both}
  .panel form{animation:lg-up .7s .15s cubic-bezier(.16,1,.3,1) both}
  .lg-body{display:flex;flex-direction:column}
  .lg-body :global(.w3){order:-1;align-self:center;margin:14px 0 -6px}
  @media(min-width:1320px){
    .lg-body{flex-direction:row;align-items:center;gap:8px}.lg-info{flex:1;min-width:0}
    .lg-body :global(.w3){order:0;--sc:.7;margin:0 -16px 0 0}
  }
  @media(min-width:1600px){.lg-body :global(.w3){--sc:.9}}
  @keyframes lg-in{from{opacity:0;transform:translateY(8px)}}
  @keyframes lg-up{from{opacity:0;transform:translateY(22px);filter:blur(4px)}}
  @media(prefers-reduced-motion:reduce){.lg-mods li,.lg-trust li,.lg-title span,.lg-lead,.panel form{animation:none}}
</style>
