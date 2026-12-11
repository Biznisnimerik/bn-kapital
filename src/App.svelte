<script lang="ts">
  import { onMount } from 'svelte';
  import { auth } from './lib/state/auth.svelte';
  import { lock } from './lib/state/lock.svelte';
  import { ui, t } from './lib/state/ui.svelte';
  import { router } from './lib/router.svelte';
  import Login from './views/Login.svelte';
  import Onboarding from './views/Onboarding.svelte';
  import NewPassword from './views/NewPassword.svelte';
  import MfaChallenge from './views/MfaChallenge.svelte';
  import Shell from './views/Shell.svelte';
  import Home from './views/Home.svelte';
  import People from './views/People.svelte';
  import PersonDetail from './views/PersonDetail.svelte';
  import TiKaneList from './views/TiKaneList.svelte';
  import TiKaneDetail from './views/TiKaneDetail.svelte';
  import Settings from './views/Settings.svelte';
  import SabotayList from './views/SabotayList.svelte';
  import SabotayDetail from './views/SabotayDetail.svelte';
  import Calendar from './views/Calendar.svelte';
  import Reports from './views/Reports.svelte';
  import Billing from './views/Billing.svelte';
  import { playApp } from './lib/platform';
  import AdminConsole from './views/admin/AdminConsole.svelte';
  import { appSettings } from './lib/state/settings.svelte';
  import Portal from './views/Portal.svelte';
  import { savedPortal, forgetPortal } from './lib/portalLink.svelte';
  import ModulePicker from './views/ModulePicker.svelte';
  import SolidariteList from './views/SolidariteList.svelte';
  import SolidariteDetail from './views/SolidariteDetail.svelte';
  import KrediList from './views/KrediList.svelte';
  import KrediDetail from './views/KrediDetail.svelte';
  import EpayList from './views/EpayList.svelte';
  import EpayDetail from './views/EpayDetail.svelte';
  import Verify from './views/Verify.svelte';
  import Legal from './views/Legal.svelte';
  import EkonomiList from './views/EkonomiList.svelte';
  import Team from './views/Team.svelte';
  import Messages from './views/Messages.svelte';
  import Splash from './lib/ui/Splash.svelte';
  import LockScreen from './lib/ui/LockScreen.svelte';
  import PinPrompt from './lib/ui/PinPrompt.svelte';
  import Celebrate from './lib/ui/Celebrate.svelte';
  import Tour from './lib/ui/Tour.svelte';
  let splashDone = $state(false);
  /** a client who opened their personal link on this phone: the app reopens their part (no account needed) */
  let clientToken = $state(savedPortal());
  const [seg0, seg1] = $derived([router.segs[0], router.segs[1]]);
  /** public pages: no account needed (participant link, legal pages). Checking a receipt needs an account (decided 2026-12-04). */
  const isPublic = $derived((seg0 === 'p' && !!seg1) || seg0 === 'legal');
  onMount(() => {
    ui.applyTheme(); document.documentElement.lang = ui.lang;
    lock.onLockout = () => { ui.say(t('pin_lockout')); void auth.signOut(); };
    void appSettings.load();
    addEventListener('online', () => void appSettings.load());
    void auth.init(); setTimeout(() => (splashDone = true), isPublic ? 0 : 2000);
  });
</script>

{#if isPublic}
  {#if seg0 === 'p'}<Portal token={seg1} />{:else if seg0 === 'legal'}<Legal doc={seg1 === 'terms' || seg1 === 'delete' ? seg1 : 'privacy'} />{/if}
{:else if !auth.ready || !splashDone}
  <Splash />
{:else if !auth.session}
  {#if clientToken}<Portal token={clientToken} onlogin={() => { forgetPortal(); clientToken = null; }} />{:else}<Login />{/if}
{:else if lock.locked}
  <!-- the PIN comes BEFORE everything else, password reset included (a reset link must not bypass the lock) -->
  <LockScreen />
{:else if auth.mfaNeeded}
  <!-- two-step verification: the 6-digit code before anything else (reset links included) -->
  <MfaChallenge />
{:else if auth.recovery}
  <NewPassword />
{:else if seg0 === 'verify'}
  <!-- receipt check: signed-in users only; the link (receipt number + code) is kept through the sign-in -->
  <Verify />
{:else if auth.isAdmin && !(auth.businessMode && auth.workspace)}
  <!-- platform admin: a separate control panel, never the business app -->
  <AdminConsole />
  <PinPrompt />
{:else if auth.needsWorkspace}
  <Onboarding />
{:else if auth.workspace && auth.workspace.modules === null}
  <!-- new business: "which services do you offer?" before anything else -->
  <ModulePicker />
{:else if auth.workspace}
  <Shell>
    {#if seg0 === 'people' && seg1}<PersonDetail id={seg1} />
    {:else if seg0 === 'kes' && seg1}<SolidariteDetail id={seg1} />
    {:else if seg0 === 'kredi' && seg1}<KrediDetail id={seg1} />
    {:else if seg0 === 'kredi'}<KrediList />
    {:else if seg0 === 'epay' && seg1}<EpayDetail id={seg1} />
    {:else if seg0 === 'epay'}<EpayList />
    {:else if seg0 === 'ekonomi' && seg1}<EpayDetail id={seg1} />
    {:else if seg0 === 'ekonomi'}<EkonomiList />
    {:else if seg0 === 'kes'}<SolidariteList />
    {:else if seg0 === 'modules'}{#if auth.isOwner}<ModulePicker embedded ondone={() => router.go('/')} />{:else}<div class="empty">{t('owner_only')}</div>{/if}
    {:else if seg0 === 'team'}<Team />
    {:else if seg0 === 'messages'}<Messages />
    {:else if seg0 === 'people'}<People />
    {:else if seg0 === 'tikane' && seg1}<TiKaneDetail id={seg1} />
    {:else if seg0 === 'tikane'}<TiKaneList />
    {:else if seg0 === 'sabotay' && seg1}<SabotayDetail id={seg1} />
    {:else if seg0 === 'sabotay'}<SabotayList />
    {:else if seg0 === 'calendar'}<Calendar />
    {:else if seg0 === 'reports'}<Reports />
    {:else if seg0 === 'billing'}{#if playApp}<div class="empty">{t('bl_play', { plan: (auth.workspace?.plan ?? '').toUpperCase() })}</div>{:else if auth.isOwner}<Billing />{:else}<div class="empty">{t('owner_only')}</div>{/if}
    {:else if seg0 === 'settings'}<Settings />
    {:else}<Home />{/if}
  </Shell>
  <PinPrompt />
  <Celebrate />
  <Tour />
{:else}
  <div class="empty" style="min-height:100vh;display:grid;place-items:center">{t('loading')}</div>
{/if}
