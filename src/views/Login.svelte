<script lang="ts">
  import { auth } from '../lib/state/auth.svelte';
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
    <h1>{t('hero_title')}</h1>
    <p>{t('hero_lead')}</p>
    <Wallet />
  </section>
  <main class="panel">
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
