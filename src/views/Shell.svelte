<script lang="ts">
  import type { Snippet } from 'svelte';
  import { auth } from '../lib/state/auth.svelte';
  import { router } from '../lib/router.svelte';
  import { t, ui } from '../lib/state/ui.svelte';
  import { isWritable, trialDaysLeft } from '../lib/domain/plans';
  import { appSettings } from '../lib/state/settings.svelte';
  import LangSwitch from '../lib/ui/LangSwitch.svelte';
  import Toast from '../lib/ui/Toast.svelte';
  import Receipt from '../lib/ui/Receipt.svelte';
  import { inbox } from '../lib/state/inbox.svelte';
  import { enablePush, pushActive, pushPermission } from '../lib/push';
  import { onMount } from 'svelte';
  import type { Key } from '../lib/i18n';
  let { children }: { children: Snippet } = $props();
  import { calendarInNav, hasModule } from '../lib/domain/modules';
  import type { ModuleCode } from '../lib/domain/types';
  /** `mod`: shown only when the business runs that module; the calendar only with Ti Kane or Sabotay */
  const all: { href: string; key: Key; icon: string; mod?: ModuleCode | ModuleCode[] }[] = [
    { href: '/', key: 'nav_home', icon: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z' },
    { href: '/people', key: 'nav_people', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.5-7 8-7s8 3 8 7' },
    { href: '/tikane', key: 'nav_tikane', mod: 'tikane', icon: 'M9 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM15 9.5a6 6 0 1 1-5.5 5.5' },
    { href: '/sabotay', key: 'nav_sabotay', mod: 'sabotay', icon: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2.5 20c0-3 2.5-5 5.5-5s5.5 2 5.5 5M13 20c0-3 2.5-5 5.5-5s3 2 3 5' },
    { href: '/kes', key: 'nav_solidarite', mod: 'solidarite', icon: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10zM8.5 11.5h2l1-2 1.5 4 1-2h1.5' },
    { href: '/kredi', key: 'nav_kredi', mod: 'kredi', icon: 'M3 7h18v10H3zM3 10.5h18M7 14h3M15 7V5M9 7V5' },
    { href: '/epay', key: 'nav_epay', mod: 'epay', icon: 'M5 9h14l-1 11H6zM9 9V7a3 3 0 0 1 6 0v2M10 14h4' },
    { href: '/ekonomi', key: 'nav_ekonomi', mod: 'ekonomi', icon: 'M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 13.5a.5.5 0 1 0 0-1M19 3l-4.5 4.5M16 3h3v3' },
    { href: '/calendar', key: 'nav_calendar', mod: ['tikane', 'sabotay'], icon: 'M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18M8 3v4M16 3v4' },
    { href: '/settings', key: 'nav_settings', icon: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z' }
  ];
  const ws0 = $derived(auth.workspace);
  const items = $derived(all.filter((i) => (i.href !== '/calendar' || calendarInNav(ws0)) && (!i.mod || (Array.isArray(i.mod) ? i.mod.some((m) => hasModule(ws0, m)) : hasModule(ws0, i.mod)))));
  const extra: Record<string, { key: Key; under: string }> = { reports: { key: 'nav_reports', under: '/' }, billing: { key: 'nav_billing', under: '/settings' }, modules: { key: 'mod_settings', under: '/settings' }, team: { key: 'nav_team', under: '/settings' }, messages: { key: 'nav_messages', under: '/' }, calendar: { key: 'nav_calendar', under: '/' } };
  const sub = $derived(extra[router.segs[0] ?? '']);
  const idx = $derived(Math.max(0, items.findIndex((i) => (sub ? i.href === sub.under : i.href === '/' ? router.path === '/' : router.path.startsWith(i.href)))));
  /** each service has its own colour (title underline, cards, banners) so people always know where they are */
  const mod = $derived(["tikane","sabotay","kes","kredi","epay","ekonomi"].find((m) => router.path.startsWith(`/${m}`)) ?? "");
  const title = $derived(sub ? t(sub.key) : t(items[idx].key));
  const ws = $derived(auth.workspace);
  const writable = $derived(ws ? isWritable(ws) : false);
  const blocked = $derived(!ui.online && !(auth.plan?.offline_enabled ?? false));
  // phone bar with many modules: every button keeps the same size and the bar scrolls sideways; the open page stays in view
  let navEl = $state<HTMLElement>();
  $effect(() => {
    void idx; const el = navEl; if (!el || el.scrollWidth <= el.clientWidth + 1) return;
    const a = el.querySelectorAll('a:not(.sb-brand)')[idx] as HTMLElement | undefined; if (!a) return;
    el.scrollTo({ left: a.offsetLeft - (el.clientWidth - a.offsetWidth) / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
  onMount(() => { inbox.start(); void checkPush(); return () => inbox.stop(); });
  // WhatsApp-style notifications: ask once after sign-in (a tap is needed for the system question);
  // already allowed but not subscribed on this phone (new install, reinstall) -> subscribe silently.
  let askPush = $state(false), pushBusy = $state(false);
  async function checkPush() {
    const p = pushPermission();
    if (p === 'unsupported' || p === 'denied' || await pushActive()) return;
    if (p === 'granted') { enablePush().catch(() => {}); return; }
    try { askPush = localStorage.getItem('bn_push_later') !== '1'; } catch { askPush = true; }
  }
  async function turnOnPush() {
    pushBusy = true;
    try { await enablePush(); ui.say(t('msg_push_on')); }
    catch (x) { const m = String((x as Error).message); if (m.startsWith('push_')) ui.say(t(`msg_${m}` as 'msg_push_denied')); }
    finally { pushBusy = false; askPush = false; }
  }
  function laterPush() { askPush = false; try { localStorage.setItem('bn_push_later', '1'); } catch { /* private mode */ } }
  const unread = $derived(inbox.totalUnread);
  function cycleTheme() { const dark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; ui.setTheme(dark ? 'light' : 'dark'); }
</script>

<div class="shell" data-mod={mod || undefined}>
  <main class="main">
    <header class="top">
      <h1>{title}</h1>
      <a class="brand" href="#/" aria-label={t('nav_home')}><img src="/logo.png" alt="" width="34" height="34" />{ws?.business_name}</a>
      <div class="tools"><a class="btn sm mailb" href="#/messages" aria-label={unread ? `${t('nav_messages')} · ${t('msg_unread', { n: unread })}` : t('nav_messages')}><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 6h16v12H4zM4 7l8 6 8-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>{#if unread}<span class="mbadge">{unread > 99 ? '99+' : unread}</span>{/if}</a><button class="btn sm" type="button" onclick={cycleTheme} aria-label={t('theme')}><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/></svg></button><LangSwitch /></div>
    </header>
    {#if auth.isAdmin}<div class="banner" role="status">{t('adm_business_mode')} <button type="button" class="link" style="padding:0;min-height:0" onclick={() => { auth.businessMode = false; location.hash = '#/admin'; }}>{t('adm_back_panel')}</button></div>{/if}
    {#if appSettings.value.announcement}<div class="banner" class:warn={appSettings.value.announcement_level === 'warn'} role="status" style="white-space:pre-wrap">{appSettings.value.announcement}</div>{/if}
    {#if ws?.admin_message}<div class="banner warn" role="status" style="white-space:pre-wrap"><b>Biznis Nimerik:</b> {ws.admin_message}</div>{/if}
    {#if ws?.suspended}<div class="banner warn" role="status">{t('ws_suspended')}</div>
    {:else if !writable}<div class="banner warn" role="status">{t('readonly_banner')} <a href="#/billing">{t('bl_choose')}</a></div>
    {:else if ws && ws.plan === 'free'}<div class="banner">{t('trial_left', { n: trialDaysLeft(ws) })}</div>{/if}
    {#if writable && ws && !ws.phone}<div class="banner" role="status">{t('biz_phone_nudge')} <a href="#/settings">{t('biz_phone_add')}</a></div>{/if}
    {#if askPush && ui.online}<div class="banner pushask" role="status"><span>{t('push_ask')}</span><span class="pa-btns"><button type="button" class="btn primary sm" disabled={pushBusy} onclick={turnOnPush}>{t('msg_push_btn')}</button><button type="button" class="btn sm" onclick={laterPush}>{t('push_later')}</button></span></div>{/if}
    {#if !ui.online}<div class="banner warn" role="status">{blocked ? t('offline_blocked') : t('offline_banner')}</div>{/if}
    {#key router.path}<div class="view">{@render children()}</div>{/key}
  </main>
  <nav class="nav" class:scroll={items.length > 6} bind:this={navEl} style:--i={idx} style:--n={items.length} aria-label="Navigation">
    <a class="sb-brand" href="#/" aria-label={t('nav_home')}><img src="/logo.png" alt="" /><div><b>{ws?.business_name}</b><small>Biznis Nimerik Kapital</small></div></a>
    <i class="pill"></i>
    {#each items as it, n (it.href)}
      <a href={`#${it.href}`} aria-current={n === idx ? 'page' : undefined}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={it.icon} /></svg><span>{t(it.key)}</span></a>
    {/each}
  </nav>
  <Toast />
  <Receipt />
</div>
