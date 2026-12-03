<script lang="ts">
  import './admin.css';
  import { auth } from '../../lib/state/auth.svelte';
  import { ui } from '../../lib/state/ui.svelte';
  import { router } from '../../lib/router.svelte';
  import LangSwitch from '../../lib/ui/LangSwitch.svelte';
  import Toast from '../../lib/ui/Toast.svelte';
  import { a, type AKey } from './i18n';
  import { adminData, htg, num, dateTime } from './lib.svelte';
  import Dashboard from './Dashboard.svelte';
  import Payments from './Payments.svelte';
  import Businesses from './Businesses.svelte';
  import BusinessDetail from './BusinessDetail.svelte';
  import Plans from './Plans.svelte';
  import AppSettingsPage from './AppSettingsPage.svelte';
  import Methods from './Methods.svelte';
  import Admins from './Admins.svelte';
  import Journal from './Journal.svelte';

  type Sec = 'dashboard' | 'payments' | 'businesses' | 'plans' | 'settings' | 'methods' | 'admins' | 'journal';
  const ICON: Record<Sec, string> = {
    dashboard: 'M4 13h6V4H4zM14 20h6v-9h-6zM14 4v4h6V4zM4 20h6v-4H4z',
    payments: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18M7 15h4',
    businesses: 'M4 21V8l8-5 8 5v13M9 21v-6h6v6M4 21h16',
    plans: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5',
    settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15.1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 9 3.1V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9h.1a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
    methods: 'M7 3h10a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2',
    admins: 'M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6zM9 12l2 2 4-4',
    journal: 'M6 3h12v18H6zM9 7h6M9 11h6M9 15h4'
  };
  const NAV: { group: AKey; items: [Sec, AKey][] }[] = [
    { group: 'g_platform', items: [['dashboard', 'nav_dash'], ['payments', 'nav_pay'], ['businesses', 'nav_biz']] },
    { group: 'g_config', items: [['plans', 'nav_plans'], ['settings', 'nav_app'], ['methods', 'nav_methods']] },
    { group: 'g_security', items: [['admins', 'nav_admins'], ['journal', 'nav_journal']] }
  ];
  const segs = $derived(router.segs[0] === 'admin' ? router.segs.slice(1) : []);
  const sec = $derived<Sec>((NAV.flatMap((g) => g.items.map(([k]) => k)) as string[]).includes(segs[0] ?? '') ? (segs[0] as Sec) : 'dashboard');
  const detailId = $derived(sec === 'businesses' ? segs[1] : undefined);
  const title = $derived(a(NAV.flatMap((g) => g.items).find(([k]) => k === sec)?.[1] ?? 'nav_dash'));
  let open = $state(false);
  $effect(() => { void router.path; open = false; });               // close the drawer after navigation (phones)
  $effect(() => { if (ui.online) void adminData.load(); });
  const s = $derived(adminData.stats);
  function cycleTheme() { const dark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; ui.setTheme(dark ? 'light' : 'dark'); }
  function businessApp() { auth.businessMode = true; location.hash = '#/'; }
</script>

<div class="adm" class:open>
  <aside class="adm-side" aria-label={a('title')}>
    <div class="adm-brand"><img src="/logo.png" alt="" /><div><b>{a('title')}</b><small>Biznis Nimerik</small></div></div>
    {#each NAV as g (g.group)}
      <div class="adm-group">{a(g.group)}</div>
      {#each g.items as [k, l] (k)}
        <a class="adm-link" href="#/admin{k === 'dashboard' ? '' : '/' + k}" aria-current={sec === k ? 'page' : undefined}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICON[k]} /></svg>{a(l)}
          {#if k === 'payments' && s?.pending_payments}<span class="cnt">{s.pending_payments}</span>{/if}
        </a>
      {/each}
    {/each}
    <div class="adm-side-foot">
      <div class="adm-me">{auth.session?.user.email}</div>
      <LangSwitch />
      <button type="button" class="adm-link btnlike" onclick={cycleTheme}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18zM12 3a9 9 0 0 1 0 18" /></svg>{a('theme')}</button>
      {#if auth.workspace}<button type="button" class="adm-link btnlike" onclick={businessApp}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /></svg>{a('business_app')}</button>{/if}
      <button type="button" class="adm-link btnlike" onclick={() => auth.signOut()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" /></svg>{a('signout')}</button>
    </div>
  </aside>
  {#if open}<div class="adm-scrim" role="presentation" onclick={() => (open = false)}></div>{/if}

  <div class="adm-main">
    <header class="adm-top">
      <button type="button" class="abtn sm adm-menu" aria-label={a('menu')} aria-expanded={open} onclick={() => (open = !open)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg></button>
      <div><h1>{title}</h1>{#if s}<div class="sub">{a('updated', { t: dateTime(s.generated_at) })}</div>{/if}</div>
      <span class="sp"></span>
      <button type="button" class="abtn sm" class:spin={adminData.loading} disabled={adminData.loading || !ui.online} onclick={() => adminData.load()}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" /></svg>{adminData.loading ? a('loading') : a('refresh')}</button>
    </header>

    <main class="adm-body">
      {#if !ui.online}<div class="al warn">{a('offline')}</div>
      {:else}
        {#if adminData.error}<div class="al bad">{adminData.error} <span class="sp"></span><button type="button" class="abtn sm" onclick={() => adminData.load()}>{a('retry')}</button></div>{/if}
        {#if sec === 'dashboard' && s}
          <div class="alerts">
            {#if s.active_methods === 0}<div class="al bad"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8v5M12 16.5v.5M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg><b>{a('al_no_methods')}</b><span class="sp"></span><a href="#/admin/methods">{a('al_no_methods_go')} →</a></div>{/if}
            {#if s.pending_payments}<div class="al warn"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" /></svg>{a('al_pending', { n: num(s.pending_payments), amount: htg(s.pending_htg) })}<span class="sp"></span><a href="#/admin/payments">{a('al_pending_go')} →</a></div>{/if}
            {#if s.expiring_7d}<div class="al info"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8v4M12 16v.5M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" /></svg>{a('al_expiring', { n: num(s.expiring_7d) })}<span class="sp"></span><a href="#/admin/businesses?status=expiring">{a('al_see')} →</a></div>{/if}
            {#if s.trial_ending_3d}<div class="al info"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8v4M12 16v.5M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" /></svg>{a('al_trial_end', { n: num(s.trial_ending_3d) })}<span class="sp"></span><a href="#/admin/businesses?status=trial">{a('al_see')} →</a></div>{/if}
          </div>
        {/if}
        {#key sec + (detailId ?? '') + (router.query.get('status') ?? '')}
          {#if sec === 'dashboard'}{#if s}<Dashboard />{:else if adminData.loading}<div class="skel" aria-label={a('loading')}><div class="kgrid"><i></i><i></i><i></i><i></i></div><i class="tall"></i><i class="tall"></i></div>{/if}
          {:else if sec === 'payments'}<Payments />
          {:else if sec === 'businesses' && detailId}<BusinessDetail id={detailId} />
          {:else if sec === 'businesses'}<Businesses />
          {:else if sec === 'plans'}<Plans />
          {:else if sec === 'settings'}<AppSettingsPage />
          {:else if sec === 'methods'}<Methods />
          {:else if sec === 'admins'}<Admins />
          {:else if sec === 'journal'}<Journal />{/if}
        {/key}
      {/if}
    </main>
  </div>
  <Toast />
</div>
