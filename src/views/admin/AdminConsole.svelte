<script lang="ts">
  import './admin.css';
  import { auth } from '../../lib/state/auth.svelte';
  import { ui } from '../../lib/state/ui.svelte';
  import { router } from '../../lib/router.svelte';
  import LangSwitch from '../../lib/ui/LangSwitch.svelte';
  import Toast from '../../lib/ui/Toast.svelte';
  import { a, type AKey } from './i18n';
  import AIcon, { type AIconName } from './AIcon.svelte';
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
  import Feedback from './Feedback.svelte';
  import Inbox from './Inbox.svelte';
  import Deletions from './Deletions.svelte';
  import TwoStep from '../../lib/ui/TwoStep.svelte';
  import { factors } from '../../lib/mfa';

  type Sec = 'dashboard' | 'payments' | 'businesses' | 'plans' | 'settings' | 'methods' | 'admins' | 'journal' | 'feedback' | 'inbox' | 'deletions';
  const ICON: Record<Sec, AIconName> = { dashboard: 'dashboard', payments: 'wallet', businesses: 'building', plans: 'layers', settings: 'sliders', methods: 'phone', admins: 'shield', journal: 'journal', feedback: 'chat', inbox: 'chat', deletions: 'x' };
  const NAV: { group: AKey; items: [Sec, AKey][] }[] = [
    { group: 'g_platform', items: [['dashboard', 'nav_dash'], ['payments', 'nav_pay'], ['businesses', 'nav_biz'], ['inbox', 'nav_inbox'], ['feedback', 'nav_feedback'], ['deletions', 'nav_deletions']] },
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
  // the admin panel holds every business: it should never open with a password alone
  let mfaOn = $state<boolean | null>(null);
  $effect(() => { if (ui.online) void factors().then((f) => (mfaOn = f.length > 0)).catch(() => (mfaOn = null)); });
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
          <AIcon name={ICON[k]} />{a(l)}
          {#if k === 'payments' && s?.pending_payments}<span class="cnt">{s.pending_payments}</span>{/if}
        </a>
      {/each}
    {/each}
    <div class="adm-side-foot">
      <div class="adm-me">{auth.session?.user.email}</div>
      <LangSwitch />
      <button type="button" class="adm-link btnlike" onclick={cycleTheme}><AIcon name="theme" />{a('theme')}</button>
      {#if auth.workspace}<button type="button" class="adm-link btnlike" onclick={businessApp}><AIcon name="home" />{a('business_app')}</button>{/if}
      <button type="button" class="adm-link btnlike" onclick={() => auth.signOut()}><AIcon name="logout" />{a('signout')}</button>
    </div>
  </aside>
  {#if open}<div class="adm-scrim" role="presentation" onclick={() => (open = false)}></div>{/if}

  <div class="adm-main">
    <header class="adm-top">
      <button type="button" class="abtn sm adm-menu" aria-label={a('menu')} aria-expanded={open} onclick={() => (open = !open)}><AIcon name="menu" /></button>
      <div><h1>{title}</h1>{#if s}<div class="sub">{a('updated', { t: dateTime(s.generated_at) })}</div>{/if}</div>
      <span class="sp"></span>
      <button type="button" class="abtn sm" class:spin={adminData.loading} disabled={adminData.loading || !ui.online} onclick={() => adminData.load()}>
        <AIcon name="refresh" size={16} />{adminData.loading ? a('loading') : a('refresh')}</button>
    </header>

    <main class="adm-body">
      {#if !ui.online}<div class="al warn">{a('offline')}</div>
      {:else}
        {#if adminData.error}<div class="al bad">{adminData.error} <span class="sp"></span><button type="button" class="abtn sm" onclick={() => adminData.load()}><AIcon name="refresh" size={16} />{a('retry')}</button></div>{/if}
        {#if sec === 'dashboard' && s}
          <div class="alerts">
            {#if s.active_methods === 0}<div class="al bad"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8v5M12 16.5v.5M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg><b>{a('al_no_methods')}</b><span class="sp"></span><a href="#/admin/methods">{a('al_no_methods_go')} →</a></div>{/if}
            {#if s.pending_payments}<div class="al warn"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" /></svg>{a('al_pending', { n: num(s.pending_payments), amount: htg(s.pending_htg) })}<span class="sp"></span><a href="#/admin/payments">{a('al_pending_go')} →</a></div>{/if}
            {#if s.expiring_7d}<div class="al info"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8v4M12 16v.5M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" /></svg>{a('al_expiring', { n: num(s.expiring_7d) })}<span class="sp"></span><a href="#/admin/businesses?status=expiring">{a('al_see')} →</a></div>{/if}
            {#if s.trial_ending_3d}<div class="al info"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8v4M12 16v.5M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" /></svg>{a('al_trial_end', { n: num(s.trial_ending_3d) })}<span class="sp"></span><a href="#/admin/businesses?status=trial">{a('al_see')} →</a></div>{/if}
          </div>
        {/if}
        {#if sec === 'dashboard' && mfaOn === false}
          <div class="al bad"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z" /></svg><b>{a('al_mfa')}</b></div>
          <div class="adm-mfa"><TwoStep /></div>
        {/if}
        {#key sec + (detailId ?? '') + (router.query.get('status') ?? '') + (router.query.get('ws') ?? '')}
          {#if sec === 'dashboard'}{#if s}<Dashboard />{:else if adminData.loading}<div class="skel" aria-label={a('loading')}><div class="kgrid"><i></i><i></i><i></i><i></i></div><i class="tall"></i><i class="tall"></i></div>{/if}
          {:else if sec === 'payments'}<Payments />
          {:else if sec === 'businesses' && detailId}<BusinessDetail id={detailId} />
          {:else if sec === 'businesses'}<Businesses />
          {:else if sec === 'plans'}<Plans />
          {:else if sec === 'settings'}<AppSettingsPage />
          {:else if sec === 'methods'}<Methods />
          {:else if sec === 'admins'}<Admins />
          {:else if sec === 'journal'}<Journal />
          {:else if sec === 'feedback'}<Feedback />
          {:else if sec === 'inbox'}<Inbox />
          {:else if sec === 'deletions'}<Deletions />{/if}
        {/key}
      {/if}
    </main>
  </div>
  <Toast />
</div>
