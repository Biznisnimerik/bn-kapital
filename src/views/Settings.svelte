<script lang="ts">
  import Icon from '../lib/ui/Icon.svelte';
  import { onMount } from 'svelte';
  import { auth } from '../lib/state/auth.svelte';
  import { sync } from '../lib/state/sync.svelte';
  import { lock, validPin, bioSupported } from '../lib/state/lock.svelte';
  import { supabase } from '../lib/supabase';
  import { t, ui, errText } from '../lib/state/ui.svelte';
  import { trialDaysLeft } from '../lib/domain/plans';
  import LangSwitch from '../lib/ui/LangSwitch.svelte';
  import Dialog from '../lib/ui/Dialog.svelte';
  import type { Theme } from '../lib/state/ui.svelte';
  import type { Key } from '../lib/i18n';
  const themes: { v: Theme; k: Key }[] = [{ v: 'auto', k: 'theme_auto' }, { v: 'light', k: 'theme_light' }, { v: 'dark', k: 'theme_dark' }];
  const ws = $derived(auth.workspace);

  // business card printed on every receipt (name, phone, location)
  let prof = $state({ business_name: auth.workspace?.business_name ?? '', phone: auth.workspace?.phone ?? '', address: auth.workspace?.address ?? '' });
  let profErr = $state(''), profBusy = $state(false);
  async function saveProfile(e: SubmitEvent) {
    e.preventDefault(); profErr = '';
    if (prof.business_name.trim().length < 2) { profErr = t('e_invalid_name'); return; }
    if (prof.phone.trim() && !/^[\d\s+()-]{8,20}$/.test(prof.phone.trim())) { profErr = t('bl_e_phone'); return; }
    profBusy = true;
    try { await auth.updateProfile(prof); ui.say(t('saved')); } catch (x) { profErr = errText(x); } finally { profBusy = false; }
  }

  let canBio = $state(false), isAdmin = $state(false);
  onMount(async () => {
    canBio = await bioSupported();
    if (ui.online) { const { data } = await supabase.rpc('is_platform_admin'); isAdmin = data === true; }
  });

  // PIN setup: current (when changing / removing), new, repeat
  let pinOpen = $state<'set' | 'remove' | null>(null), cur = $state(''), p1 = $state(''), p2 = $state(''), err = $state(''), busy = $state(false);
  function open(m: 'set' | 'remove') { pinOpen = m; cur = ''; p1 = ''; p2 = ''; err = ''; }
  async function savePin(e: SubmitEvent) {
    e.preventDefault(); err = '';
    if (lock.enabled && !(await lock.check(cur))) { err = t('pin_wrong_short'); return; }
    if (pinOpen === 'remove') { lock.clear(); pinOpen = null; ui.say(t('pin_removed')); return; }
    if (!validPin(p1)) { err = t('pin_invalid'); return; }
    if (p1 !== p2) { err = t('pin_mismatch'); return; }
    busy = true;
    try { await lock.setPin(p1); pinOpen = null; ui.say(t('pin_saved')); } catch { err = t('e_generic'); } finally { busy = false; }
  }
  async function toggleBio() {
    if (lock.bioEnabled) { if (await lock.confirm()) { lock.disableBio(); ui.say(t('bio_off')); } return; }
    if (!(await lock.confirm())) return;   // only the PIN owner may add a device unlock
    try { await lock.enableBio(ws?.business_name ?? ''); ui.say(t('bio_on')); } catch { ui.say(t('bio_failed')); }
  }
</script>

<div style="max-width:680px">
  <form class="card" style="padding:14px" onsubmit={saveProfile} novalidate>
    <b>{t('biz_card')}</b>
    <p class="muted" style="margin:4px 0 0">{t('biz_card_help')}</p>
    <label class="field"><span>{t('business_name')}</span><input bind:value={prof.business_name} maxlength="60" autocomplete="organization" /></label>
    <div class="row2">
      <label class="field"><span>{t('biz_phone')}</span><input type="tel" inputmode="tel" bind:value={prof.phone} maxlength="20" autocomplete="tel" placeholder="+509 …" /></label>
      <label class="field"><span>{t('biz_address')}</span><input bind:value={prof.address} maxlength="160" /></label>
    </div>
    <div class="err" role="alert">{profErr}</div>
    <div class="bar"><button class="btn primary" disabled={profBusy || !ui.online}>{ui.online ? t('save') : t('needs_online')}</button></div>
  </form>
  <div class="field"><span>{t('plan')}</span>
    <a class="card setlink" href="#/billing"><b>{(ws?.plan ?? '').toUpperCase()}</b><span class="muted">{ws && ws.plan === 'free' ? t('trial_left', { n: trialDaysLeft(ws) }) : t('bl_manage')}</span><Icon name="chevron" /></a></div>
  <div class="field"><span>{t('nav_reports')}</span><a class="card setlink" href="#/reports"><b>PDF · Excel</b><span class="muted">{t('rp_hint')}</span><Icon name="chevron" /></a></div>
  {#if isAdmin}<div class="field"><span>{t('nav_admin')}</span><a class="card setlink" href="#/admin"><b>{t('nav_admin')}</b><span class="muted">{t('ad_hint')}</span><Icon name="chevron" /></a></div>{/if}

  <h2>{t('sec_title')}</h2>
  <div class="card" style="padding:14px">
    <div class="setrow"><div><b>{t('pin_title')}</b><div class="muted">{lock.enabled ? t('pin_on') : t('pin_off_help')}</div></div>
      <div style="display:flex;gap:6px">{#if lock.enabled}<button class="btn sm" onclick={() => open('remove')}>{t('pin_remove')}</button>{/if}<button class="btn primary sm" onclick={() => open('set')}>{lock.enabled ? t('pin_change') : t('pin_set')}</button></div></div>
    {#if canBio}
      <div class="setrow" style="margin-top:12px;border-top:1px solid var(--line);padding-top:12px"><div><b>{t('bio_title')}</b><div class="muted">{lock.enabled ? t('bio_help') : t('bio_needs_pin')}</div></div>
        <button class="btn sm" class:primary={!lock.bioEnabled} disabled={!lock.enabled} onclick={toggleBio}>{lock.bioEnabled ? t('bio_disable') : t('bio_enable')}</button></div>
    {/if}
  </div>

  <div class="field"><span>{t('language')}</span><LangSwitch /></div>
  <div class="field"><span>{t('theme')}</span><div class="seg">{#each themes as th (th.v)}<button type="button" aria-pressed={ui.theme === th.v} onclick={() => ui.setTheme(th.v)}>{t(th.k)}</button>{/each}</div></div>
  <div class="field"><span>{t('sync_status')}</span>
    <div class="card" style="padding:14px">
      <div class="muted">{sync.pending + sync.failed === 0 ? t('sync_ok') : [sync.pending ? t('sync_pending', { n: sync.pending }) : '', sync.failed ? t('sync_failed', { n: sync.failed }) : ''].filter(Boolean).join(' · ')}</div>
      <div class="bar"><button class="btn sm" disabled={sync.syncing || !ui.online} onclick={sync.kick}>{sync.syncing ? t('loading') : t('sync_now')}</button></div>
    </div></div>
  <h2>{t('about')}</h2>
  <p class="muted">{t('developed_by')} · <a href="https://www.biznimerik.com" target="_blank" rel="noopener">www.biznimerik.com</a> · <a href="#/verify">{t('vf_title')}</a></p>
  <button class="btn block" style="margin-top:14px" onclick={() => auth.signOut()}>{t('signout')}</button>
</div>

<Dialog open={!!pinOpen} title={pinOpen === 'remove' ? t('pin_remove') : lock.enabled ? t('pin_change') : t('pin_set')} onclose={() => (pinOpen = null)}>
  <form onsubmit={savePin} novalidate>
    {#if lock.enabled}<label class="field"><span>{t('pin_current')}</span><input type="password" inputmode="numeric" autocomplete="off" maxlength="6" bind:value={cur} /></label>{/if}
    {#if pinOpen === 'set'}
      <label class="field"><span>{t('pin_new')}</span><input type="password" inputmode="numeric" autocomplete="new-password" maxlength="6" bind:value={p1} /></label>
      <label class="field"><span>{t('pin_repeat')}</span><input type="password" inputmode="numeric" autocomplete="new-password" maxlength="6" bind:value={p2} /></label>
      <p class="muted">{t('pin_rules')}</p>
    {/if}
    <div class="err" role="alert">{err}</div>
    <div class="bar"><button class="btn" type="button" onclick={() => (pinOpen = null)}>{t('cancel')}</button><button class="btn primary" disabled={busy}>{t('save')}</button></div>
  </form>
</Dialog>
