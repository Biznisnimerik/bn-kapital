<script lang="ts">
  import TwoStep from '../lib/ui/TwoStep.svelte';
  import Icon from '../lib/ui/Icon.svelte';
  import { onMount } from 'svelte';
  import { auth } from '../lib/state/auth.svelte';
  import { sync } from '../lib/state/sync.svelte';
  import { lock, validPin, bioSupported } from '../lib/state/lock.svelte';
  import { t, ui, errText, locale } from '../lib/state/ui.svelte';
  import { trialDaysLeft } from '../lib/domain/plans';
  import { modulesOf, MODULES } from '../lib/domain/modules';
  import ModuleIcon from '../lib/ui/ModuleIcon.svelte';
  import type { Key } from '../lib/i18n';
  import { appSettings } from '../lib/state/settings.svelte';
  import { tour } from '../lib/state/tour.svelte';
  const LANG_TILES = [{ code: 'ht', name: 'Kreyòl ayisyen', sub: 'Ayiti' }, { code: 'fr', name: 'Français', sub: 'France · Haïti' }, { code: 'en', name: 'English', sub: 'United States' }] as const;
  import Dialog from '../lib/ui/Dialog.svelte';
  import SocialLinks from '../lib/ui/SocialLinks.svelte';
  import type { Theme } from '../lib/state/ui.svelte';
  const themes: { v: Theme; k: Key }[] = [{ v: 'auto', k: 'theme_auto' }, { v: 'light', k: 'theme_light' }, { v: 'dark', k: 'theme_dark' }];
  const ws = $derived(auth.workspace);
  const supportEmail = $derived(appSettings.value.support_email || 'biznimerik@gmail.com');
  const TRUST: { k: Key; icon: 'check' | 'lock' | 'qr' | 'star' }[] = [{ k: 'ab_trust_1', icon: 'qr' }, { k: 'ab_trust_2', icon: 'check' }, { k: 'ab_trust_3', icon: 'lock' }, { k: 'ab_trust_4', icon: 'star' }];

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

  // business logo (receipts, PDFs, client page)
  let logoSrc = $state<string | null>(null), logoBusy = $state(false), logoErr = $state('');
  $effect(() => { const p = auth.workspace?.logo_path; logoSrc = null; if (p) void import('../lib/logo').then((m) => m.logoDataUrl(p)).then((u) => { logoSrc = u; }); });
  async function pickLogo(e: Event) {
    const input = e.currentTarget as HTMLInputElement; const file = input.files?.[0]; input.value = '';
    const ws = auth.workspace; if (!file || !ws) return;
    logoErr = ''; logoBusy = true;
    try {
      const { uploadLogo } = await import('../lib/logo');
      const path = await uploadLogo(ws.id, file, ws.logo_path);
      await auth.setLogo(path); ui.say(t('logo_saved'));
    } catch (x) { const m = (x as Error).message; logoErr = m === 'not_an_image' ? t('logo_e_type') : m === 'image_too_big' ? t('logo_e_big') : m === 'upload_refused' ? t('e_upload_refused') : errText(x); }
    finally { logoBusy = false; }
  }
  async function dropLogo() {
    const ws = auth.workspace; if (!ws?.logo_path) return;
    logoBusy = true; logoErr = '';
    try { const old = ws.logo_path; await auth.setLogo(null); (await import('../lib/logo')).removeLogo(old); ui.say(t('logo_removed')); } catch (x) { logoErr = errText(x); } finally { logoBusy = false; }
  }

  let canBio = $state(false);
  onMount(async () => { canBio = await bioSupported(); });

  // PIN setup: current (when changing / removing), new, repeat
  // Google Play rule: any user can ask, from inside the app, that their account and data be deleted
  let delOpen = $state(false), delReason = $state(''), delErr = $state(''), delBusy = $state(false), delOk = $state(false);
  // owner: the business flag (works offline); member: their own request, asked from the server
  let myDelAt = $state<string | null>(null);
  const delAt = $derived(auth.isOwner ? (auth.workspace?.deletion_requested_at ?? null) : myDelAt);
  onMount(() => { if (!auth.isOwner && ui.online) auth.myDeletion().then((d) => (myDelAt = d)).catch(() => {}); });
  const delDate = (d: string) => new Date(d).toLocaleDateString(locale(), { timeZone: 'America/Port-au-Prince', day: 'numeric', month: 'long', year: 'numeric' });
  function openDel() { delOpen = true; delReason = ''; delErr = ''; delOk = false; }
  async function sendDel(e: SubmitEvent) {
    e.preventDefault(); delErr = '';
    if (!ui.online) { delErr = t('del_offline'); return; }
    delBusy = true;
    try { myDelAt = await auth.requestDeletion(delReason); delOk = true; } catch (x) { delErr = errText(x); } finally { delBusy = false; }
  }
  async function cancelDel() {
    try { await auth.cancelDeletion(); myDelAt = null; ui.say(t('del_cancelled')); } catch (x) { ui.say(errText(x)); }
  }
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
  {#if auth.isOwner}
  <form class="card" style="padding:14px" onsubmit={saveProfile} novalidate>
    <b>{t('biz_card')}</b>
    <p class="muted" style="margin:4px 0 0">{t('biz_card_help')}</p>
    <div class="logo-row">
      <div class="logo-box">{#if logoSrc}<img src={logoSrc} alt={t('logo_title')} />{:else}<span aria-hidden="true">{(auth.workspace?.business_name ?? 'B').slice(0, 1).toUpperCase()}</span>{/if}</div>
      <div class="logo-txt"><b>{t('logo_title')}</b><small class="muted">{t('logo_help')}</small>
        <div class="logo-btns">
          <label class="btn sm primary" class:disabled={logoBusy || !ui.online}>{logoBusy ? t('loading') : auth.workspace?.logo_path ? t('logo_change') : t('logo_add')}<input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={logoBusy || !ui.online} onchange={pickLogo} /></label>
          {#if auth.workspace?.logo_path}<button type="button" class="btn sm" disabled={logoBusy || !ui.online} onclick={dropLogo}>{t('logo_remove')}</button>{/if}
        </div>
        {#if logoErr}<div class="err" role="alert">{logoErr}</div>{/if}
      </div>
    </div>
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
  <div class="field"><span>{t('mod_settings')}</span>
    <a class="card setlink" href="#/modules"><b>{modulesOf(ws).map((m) => t(`mod_${m}` as Key)).join(' · ')}</b><span class="muted">{t('mod_settings_hint')}</span><Icon name="chevron" /></a></div>
  {/if}
  <div class="field"><span>{t('mfa_section')}</span><TwoStep /></div>
  <div class="field"><span>{t('nav_team')}</span><a class="card setlink" href="#/team"><b>{auth.isOwner ? t('team_title') : t('team_my_role', { role: t(`role_${auth.role}` as Key) })}</b><span class="muted">{t('team_help')}</span><Icon name="chevron" /></a></div>
  <div class="field"><span>{t('tour_title')}</span><button type="button" class="card setlink" style="width:100%;text-align:left;font:inherit;color:inherit;cursor:pointer" onclick={() => tour.start()}><b>{t('tour_restart')}</b><span class="muted">{t('tour_restart_hint')}</span><Icon name="chevron" /></button></div>
  <div class="field"><span>{t('nav_reports')}</span><a class="card setlink" href="#/reports"><b>PDF · Excel</b><span class="muted">{t('rp_hint')}</span><Icon name="chevron" /></a></div>
  {#if auth.isAdmin}<div class="field"><span>{t('nav_admin')}</span><a class="card setlink" href="#/admin" onclick={() => (auth.businessMode = false)}><b>{t('nav_admin')}</b><span class="muted">{t('ad_hint')}</span><Icon name="chevron" /></a></div>{/if}

  <h2>{t('sec_title')}</h2>
  <div class="card" style="padding:14px">
    <div class="setrow"><div><b>{t('pin_title')}</b><div class="muted">{lock.enabled ? t('pin_on') : t('pin_off_help')}</div></div>
      <div style="display:flex;gap:6px">{#if lock.enabled}<button class="btn sm" onclick={() => open('remove')}>{t('pin_remove')}</button>{/if}<button class="btn primary sm" onclick={() => open('set')}>{lock.enabled ? t('pin_change') : t('pin_set')}</button></div></div>
    {#if canBio}
      <div class="setrow" style="margin-top:12px;border-top:1px solid var(--line);padding-top:12px"><div><b>{t('bio_title')}</b><div class="muted">{lock.enabled ? t('bio_help') : t('bio_needs_pin')}</div></div>
        <button class="btn sm" class:primary={!lock.bioEnabled} disabled={!lock.enabled} onclick={toggleBio}>{lock.bioEnabled ? t('bio_disable') : t('bio_enable')}</button></div>
    {/if}
  </div>

  <section class="card prefs" aria-labelledby="pf-lang">
    <h3 id="pf-lang">{t('language')}</h3>
    <p class="muted">{t('pref_lang_help')}</p>
    <div class="langs" role="radiogroup" aria-labelledby="pf-lang">
      {#each LANG_TILES as l (l.code)}
        <button type="button" role="radio" aria-checked={ui.lang === l.code} class:on={ui.lang === l.code} onclick={() => ui.setLang(l.code)}>
          <svg class="flag" viewBox="0 0 30 20" aria-hidden="true">
            {#if l.code === 'ht'}<rect width="30" height="10" fill="#00209F" /><rect y="10" width="30" height="10" fill="#D21034" /><rect x="11" y="6.5" width="8" height="7" fill="#fff" /><path d="M15 7.6v4.6M13 12.4h4" stroke="#1d7a4a" stroke-width="1.2" />
            {:else if l.code === 'fr'}<rect width="10" height="20" fill="#0055A4" /><rect x="10" width="10" height="20" fill="#fff" /><rect x="20" width="10" height="20" fill="#EF4135" />
            {:else}<rect width="30" height="20" fill="#fff" />{#each [0, 2, 4, 6] as i (i)}<rect y={i * 20 / 7} width="30" height={20 / 7} fill="#B22234" />{/each}<rect width="13" height={20 * 4 / 7} fill="#3C3B6E" />{/if}
          </svg>
          <b>{l.name}</b><small>{l.sub}</small>
          {#if ui.lang === l.code}<span class="tick" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" /></svg></span>{/if}
        </button>
      {/each}
    </div>
    <h3 class="pf-sep">{t('theme')}</h3>
    <div class="seg pf-theme">{#each themes as th (th.v)}<button type="button" aria-pressed={ui.theme === th.v} onclick={() => ui.setTheme(th.v)}>{t(th.k)}</button>{/each}</div>
  </section>
  <div class="field"><span>{t('sync_status')}</span>
    <div class="card" style="padding:14px">
      <div class="muted">{sync.pending + sync.failed === 0 ? t('sync_ok') : [sync.pending ? t('sync_pending', { n: sync.pending }) : '', sync.failed ? t('sync_failed', { n: sync.failed }) : ''].filter(Boolean).join(' · ')}</div>
      <div class="bar"><button class="btn sm" disabled={sync.syncing || !ui.online} onclick={sync.kick}>{sync.syncing ? t('loading') : t('sync_now')}</button></div>
    </div></div>
  <h2>{t('about')}</h2>
  <section class="card about" aria-labelledby="ab-title">
    <div class="ab-head">
      <img src="/logo.png" alt="" width="60" height="60" />
      <div><b id="ab-title" class="ab-name">{t('app_name')}</b><div class="muted">{t('ab_tagline')}</div></div>
      <span class="ab-ver">{t('ab_version')} {__APP_VERSION__}</span>
    </div>
    <p class="ab-lead">{t('ab_lead')}</p>

    <h3 class="ab-h">{t('ab_modules')}</h3>
    <ul class="ab-mods">
      {#each MODULES as m (m.code)}<li><span class="ab-mi"><ModuleIcon code={m.code} size={18} /></span><span><b>{t(`mod_${m.code}` as Key)}</b><small>{t(`mod_${m.code}_d` as Key)}</small></span></li>{/each}
    </ul>

    <h3 class="ab-h">{t('ab_trust')}</h3>
    <ul class="ab-trust">
      {#each TRUST as x (x.k)}<li><span class="ab-ti"><Icon name={x.icon} size={16} /></span><span>{t(x.k)}</span></li>{/each}
    </ul>

    <h3 class="ab-h">{t('ab_legal')}</h3>
    <div class="ab-links">
      <a class="setlink" href="#/legal/privacy"><b>{t('ab_privacy')}</b><span class="muted">{t('ab_privacy_d')}</span><Icon name="chevron" /></a>
      <a class="setlink" href="#/legal/terms"><b>{t('ab_terms')}</b><span class="muted">{t('ab_terms_d')}</span><Icon name="chevron" /></a>
      <a class="setlink" href="#/verify"><b>{t('vf_title')}</b><span class="muted">{t('ab_verify_d')}</span><Icon name="chevron" /></a>
    </div>

    <div class="ab-end">
    <h3 class="ab-h">{t('ab_contact')}</h3>
    <p class="muted ab-help">{t('ab_contact_d')}</p>
    <div class="ab-contact">
      {#if appSettings.whatsappLink}<a class="btn sm" href={appSettings.whatsappLink} target="_blank" rel="noopener">WhatsApp</a>{/if}
      <a class="btn sm" href={`mailto:${supportEmail}`}>{supportEmail}</a>
      {#if appSettings.value.support_phone}<a class="btn sm" href={`tel:${appSettings.value.support_phone.replace(/[^\d+]/g, '')}`}>{appSettings.value.support_phone}</a>{/if}
      <a class="btn sm" href="https://www.biznimerik.com" target="_blank" rel="noopener">www.biznimerik.com</a>
    </div>
    <SocialLinks />
    <p class="muted ab-foot">© {new Date().getFullYear()} Biznis Nimerik · {t('ab_rights')}<br />{t('developed_by')}</p>
    </div>
  </section>
  <h2>{t('del_title')}</h2>
  <section class="card del-card" aria-labelledby="del-h">
    <p class="muted" id="del-h">{auth.isOwner ? t('del_help_owner') : t('del_help_member')}</p>
    {#if delAt}
      <p class="del-pend" role="status">{t('del_pending', { d: delDate(delAt) })}</p>
      <div class="bar"><button class="btn sm" type="button" onclick={cancelDel}>{t('del_cancel')}</button></div>
    {:else}
      <div class="bar"><button class="btn sm danger" type="button" onclick={openDel}>{t('del_btn')}</button><a class="btn sm" href="#/legal/delete">{t('del_more')}</a></div>
    {/if}
  </section>
  <button class="btn block signout" onclick={() => auth.signOut()}>{t('signout')}</button>
</div>

<Dialog open={delOpen} title={t('del_title')} onclose={() => (delOpen = false)}>
  {#if delOk}
    <p>{t('del_sent')}</p>
    <div class="bar"><button class="btn primary" type="button" onclick={() => (delOpen = false)}>{t('close')}</button></div>
  {:else}
    <form onsubmit={sendDel} novalidate>
      <p>{auth.isOwner ? t('del_warn_owner') : t('del_warn_member')}</p>
      <label class="field"><span>{t('del_reason')}</span><textarea rows="3" maxlength="500" bind:value={delReason}></textarea></label>
      <div class="err" role="alert">{delErr}</div>
      <div class="bar"><button class="btn" type="button" onclick={() => (delOpen = false)}>{t('cancel')}</button><button class="btn danger armed" disabled={delBusy}>{delBusy ? t('loading') : t('del_confirm')}</button></div>
    </form>
  {/if}
</Dialog>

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

<style>
  .logo-row{display:flex;gap:14px;align-items:center;margin:14px 0 4px;padding:12px;border:1px dashed var(--line);border-radius:16px}
  .logo-box{flex:none;width:72px;height:72px;border-radius:16px;background:#fff;border:1px solid var(--line);display:grid;place-items:center;overflow:hidden}
  .logo-box img{width:100%;height:100%;object-fit:contain}
  .logo-box span{font-size:30px;font-weight:800;color:#1b3c31}
  .logo-txt{display:flex;flex-direction:column;gap:3px;min-width:0}
  .logo-txt small{font-size:12.5px;line-height:1.45}
  .logo-btns{display:flex;gap:8px;flex-wrap:wrap;margin-top:6px}
  .logo-btns label.disabled{opacity:.55;pointer-events:none}
  .prefs{text-align:center;padding:22px 18px;margin:14px 0}
  .prefs h3{margin:0 0 4px;font-size:16px}
  .prefs > p{margin:0 auto 14px;max-width:44ch;font-size:13.5px}
  .langs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;max-width:520px;margin:0 auto}
  .langs button{position:relative;display:flex;flex-direction:column;align-items:center;gap:6px;padding:16px 8px 14px;border-radius:16px;border:1.5px solid var(--line);background:var(--card);color:inherit;font:inherit;cursor:pointer;transition:border-color .2s,transform .2s,box-shadow .2s}
  .langs button:hover{transform:translateY(-2px);box-shadow:0 6px 16px rgba(0,0,0,.08)}
  .langs button.on{border-color:var(--ok);box-shadow:0 0 0 3px color-mix(in srgb,var(--ok) 22%,transparent)}
  .langs .flag{width:42px;height:28px;border-radius:5px;box-shadow:0 0 0 1px rgba(0,0,0,.12)}
  .langs b{font-size:14.5px}
  .langs small{font-size:12px;color:var(--mute)}
  .tick{position:absolute;top:8px;right:8px;width:22px;height:22px;border-radius:50%;background:var(--ok);color:#fff;display:grid;place-items:center}
  .pf-sep{margin-top:20px !important;padding-top:16px;border-top:1px solid var(--line)}
  .pf-theme{display:inline-flex;margin-top:8px}
  @media (max-width:420px){.langs{grid-template-columns:1fr}.langs button{flex-direction:row;justify-content:flex-start;padding:12px 14px;text-align:left}.langs small{margin-left:auto}}
  @media (prefers-reduced-motion:reduce){.langs button{transition:none}.langs button:hover{transform:none}}
  .ab-head{display:grid;grid-template-columns:auto 1fr auto;gap:14px;align-items:center;margin-bottom:12px}
  .ab-head img{border-radius:16px;box-shadow:var(--shadow-1)}
  .ab-name{font-size:18px;letter-spacing:-.01em}
  .ab-ver{align-self:start;font-size:12px;font-weight:700;padding:4px 10px;border-radius:999px;border:1px solid var(--line);color:var(--mute);white-space:nowrap;font-variant-numeric:tabular-nums}
  .ab-lead{font-size:15px;line-height:1.65;margin:0 0 4px;max-width:70ch}
  .ab-h{font-size:13px;font-weight:800;text-transform:uppercase;letter-spacing:.08em;color:var(--mute);margin:20px 0 10px}
  .ab-mods{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:8px}
  .ab-mods li{display:flex;gap:10px;align-items:flex-start;padding:10px;border-radius:14px;background:var(--bg2,rgba(127,127,127,.06))}
  .ab-mods li span:last-child{display:flex;flex-direction:column;gap:2px}
  .ab-mods small{font-size:13px;color:var(--mute);line-height:1.45}
  .ab-mi,.ab-ti{display:grid;place-items:center;width:34px;height:34px;border-radius:11px;flex:none;background:var(--sage,#dcebdf);color:var(--forest,#1e4234)}
  .ab-ti{width:28px;height:28px;border-radius:9px}
  .ab-trust{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:10px}
  .ab-trust li{display:flex;gap:10px;align-items:flex-start;font-size:14.5px;line-height:1.55}
  .ab-links{display:flex;flex-direction:column;border:1px solid var(--line);border-radius:14px;overflow:hidden}
  .ab-links .setlink+.setlink{border-top:1px solid var(--line)}
  .ab-end{margin-top:26px;padding-top:22px;border-top:1px solid var(--line);text-align:center}
  .ab-end .ab-h{margin-top:0}
  .ab-help{margin:0 auto 16px;font-size:14px;line-height:1.6;max-width:42ch}
  .ab-contact{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;max-width:460px;margin:0 auto}
  .ab-contact .btn{justify-content:center;min-height:44px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .ab-foot{margin:26px 0 0;padding-top:18px;border-top:1px solid var(--line);font-size:12.5px;line-height:1.8;text-align:center}
  .signout{margin-top:22px}
  .del-card{padding:16px;margin:10px 0}
  .del-card p{margin:0 0 10px;font-size:14px;line-height:1.6}
  .del-pend{padding:10px 12px;border-radius:12px;border:1.5px solid var(--err);color:var(--err);font-weight:600}
</style>
