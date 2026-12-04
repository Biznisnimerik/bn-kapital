<script lang="ts">
  import { ui } from '../../lib/state/ui.svelte';
  import { appSettings } from '../../lib/state/settings.svelte';
  import { a } from './i18n';
  import AIcon from './AIcon.svelte';
  import { rpc, errMsg, dateTime } from './lib.svelte';
  import { haitiToday } from '../../lib/domain/dates';
  import { NETWORKS } from '../../lib/ui/SocialLinks.svelte';

  let f = $state({ ...appSettings.value }), busy = $state(false), err = $state('');
  void appSettings.load().then(() => (f = { ...appSettings.value }));
  // dollar rate (BRH reference) for Binance / Meru prices: saved on its own, with its date
  const todayIso = () => haitiToday();     // Haiti date, like the server check
  let rate = $state(String(appSettings.value.usd_rate ?? '')), rateDate = $state(appSettings.value.usd_rate_date ?? todayIso()), rateBusy = $state(false), rateErr = $state('');
  void appSettings.load().then(() => { rate = String(appSettings.value.usd_rate ?? ''); rateDate = appSettings.value.usd_rate_date ?? rateDate; });
  const rateNum = $derived(Number(rate.replace(',', '.')));
  async function saveRate() {
    rateErr = '';
    if (!(rateNum >= 50 && rateNum <= 1000) || !rateDate || rateDate > todayIso()) { rateErr = a('rt_bad'); return; }
    rateBusy = true;
    try { await rpc('admin_set_usd_rate', { p_rate: rateNum, p_date: rateDate }); await appSettings.load(); ui.say(a('saved')); }
    catch (x) { rateErr = errMsg(x); } finally { rateBusy = false; }
  }
  // social network links, shown at the bottom of Settings in the app (saved on their own)
  const socFrom = () => Object.fromEntries(NETWORKS.map(([k]) => [k, appSettings.value.social_links?.[k] ?? ''])) as Record<string, string>;
  let soc = $state(socFrom()), socBusy = $state(false), socErr = $state('');
  void appSettings.load().then(() => (soc = socFrom()));
  async function saveSoc() {
    socErr = '';
    const vals = Object.values(soc).map((v) => v.trim()).filter(Boolean);
    if (vals.some((v) => !/^https:\/\/[^\s/]+\.[^\s]{2,}$/.test(v) || v.length > 200)) { socErr = a('st_social_bad'); return; }
    socBusy = true;
    try { await rpc('admin_set_social_links', { p_links: Object.fromEntries(Object.entries(soc).map(([k, v]) => [k, v.trim()])) }); await appSettings.load(); soc = socFrom(); ui.say(a('saved')); }
    catch (x) { socErr = errMsg(x); } finally { socBusy = false; }
  }
  async function save(e: SubmitEvent) {
    e.preventDefault(); err = '';
    if (!(f.trial_days >= 1 && f.trial_days <= 90)) { err = a('st_trial') + ': 1 → 90'; return; }
    if (f.support_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.support_email.trim())) { err = a('st_email') + ' ?'; return; }
    busy = true;
    try {
      await rpc('admin_update_settings', { p_announcement: f.announcement, p_level: f.announcement_level, p_trial_days: Number(f.trial_days), p_signups_open: f.signups_open,
        p_support_phone: f.support_phone, p_support_whatsapp: f.support_whatsapp, p_support_email: f.support_email });
      await appSettings.load(); f = { ...appSettings.value }; ui.say(a('saved'));
    } catch (x) { err = errMsg(x); } finally { busy = false; }
  }
</script>

<form onsubmit={save} novalidate>
  <div class="cols" style="margin-top:0">
    <section class="apanel c7">
      <h2><AIcon name="megaphone" size={17} />{a('st_announce')}</h2>
      <p class="panel-help">{a('st_announce_help')}</p>
      <label class="fld"><span>{a('st_announce')}</span><textarea bind:value={f.announcement} maxlength="300"></textarea><small>{f.announcement.length}/300</small></label>
      <div class="fld"><span>{a('st_level')}</span>
        <div class="seg2" role="group"><button type="button" aria-pressed={f.announcement_level === 'info'} onclick={() => (f.announcement_level = 'info')}>{a('st_info')}</button>
          <button type="button" aria-pressed={f.announcement_level === 'warn'} onclick={() => (f.announcement_level = 'warn')}>{a('st_warn')}</button></div></div>
      {#if f.announcement.trim()}<div class="fld"><span>{a('st_preview')}</span><div class="preview-banner" class:warn={f.announcement_level === 'warn'}>{f.announcement}</div></div>{/if}
    </section>
    <section class="apanel c5">
      <h2><AIcon name="lock" size={17} />{a('st_access')}</h2>
      <label class="chk"><input type="checkbox" bind:checked={f.signups_open} /><span><b>{a('st_signups')}</b><small>{a('st_signups_help')}</small></span></label>
      <label class="fld"><span>{a('st_trial')}</span><input type="number" min="1" max="90" bind:value={f.trial_days} /><small>{a('st_trial_help')}</small></label>
    </section>
    <section class="apanel c12">
      <h2><AIcon name="wallet" size={17} />{a('rt_title')}</h2>
      <p class="panel-help">{a('rt_help')} <a href="https://www.brh.ht/" target="_blank" rel="noopener">{a('rt_source')}</a></p>
      <div class="grid2">
        <label class="fld"><span>{a('rt_rate')}</span><input inputmode="decimal" bind:value={rate} maxlength="9" placeholder="130.8406" /></label>
        <label class="fld"><span>{a('rt_date')}</span><input type="date" bind:value={rateDate} max={todayIso()} /></label>
      </div>
      {#if rateNum >= 50}<small style="color:var(--a-mute)">{a('rt_example', { usd: '$' + (Math.round(25000 / rateNum) / 100).toFixed(2) })}</small>{/if}
      <div class="err2" role="alert">{rateErr}</div>
      <div class="actions"><button type="button" class="abtn" disabled={rateBusy} onclick={saveRate}><AIcon name="save" size={16} />{a('rt_save')}</button></div>
    </section>
    <section class="apanel c12">
      <h2><AIcon name="headset" size={17} />{a('st_support')}</h2>
      <div class="grid2">
        <label class="fld"><span>{a('st_phone')}</span><input type="tel" bind:value={f.support_phone} maxlength="30" placeholder="+509 …" /></label>
        <label class="fld"><span>{a('st_whatsapp')}</span><input type="tel" bind:value={f.support_whatsapp} maxlength="30" placeholder="509…" /></label>
        <label class="fld"><span>{a('st_email')}</span><input type="email" bind:value={f.support_email} maxlength="120" /></label>
      </div>
    </section>
    <section class="apanel c12">
      <h2><AIcon name="chat" size={17} />{a('st_social')}</h2>
      <p class="panel-help">{a('st_social_help')}</p>
      <div class="grid2">
        {#each NETWORKS as [k, label] (k)}
          <label class="fld"><span>{label}</span><input type="url" inputmode="url" bind:value={soc[k]} maxlength="200" placeholder="https://…" autocomplete="off" /></label>
        {/each}
      </div>
      <div class="err2" role="alert">{socErr}</div>
      <div class="actions"><button type="button" class="abtn" disabled={socBusy} onclick={saveSoc}><AIcon name="save" size={16} />{a('st_social_save')}</button></div>
    </section>
  </div>
  <div class="err2" role="alert">{err}</div>
  <div class="actions" style="justify-content:space-between;align-items:center">
    <small style="color:var(--a-mute)">{#if appSettings.value.updated_at}{a('st_last', { when: dateTime(appSettings.value.updated_at) })}{/if}</small>
    <button class="abtn pri" disabled={busy}><AIcon name="save" size={16} />{a('st_save')}</button>
  </div>
</form>
