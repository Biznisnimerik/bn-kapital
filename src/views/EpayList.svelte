<script lang="ts">
  import { auth } from '../lib/state/auth.svelte';
  import { live } from '../lib/data/live.svelte';
  import { t, ui, errText, locale } from '../lib/state/ui.svelte';
  import { ctx } from '../lib/state/ctx';
  import { supabase } from '../lib/supabase';
  import { openAccount, postInterest } from '../lib/data/savings';
  import { previousMonth, savBalance, savTotals, MAX_RATE_BP, type SavAccount, type SavInterest } from '../lib/domain/savings';
  import { parseAmountToCents, formatMoney } from '../lib/domain/money';
  import { haitiToday } from '../lib/domain/dates';
  import { router } from '../lib/router.svelte';
  import Dialog from '../lib/ui/Dialog.svelte';
  import PlanCap from '../lib/ui/PlanCap.svelte';
  import { capReached } from '../lib/domain/plans';
  import ModuleIcon from '../lib/ui/ModuleIcon.svelte';
  import type { Client, Currency, Transaction } from '../lib/domain/types';

  const accounts = live(async () => (await auth.db!.savAccounts.toArray()).filter((a) => a.kind !== 'goal'), [] as SavAccount[]);   // goal accounts live in Kès Ekonomi
  const interest = live(() => auth.db!.savInterest.toArray(), [] as SavInterest[]);
  const txs = live(() => auth.db!.transactions.where('sav_account_id').above('').toArray(), [] as Transaction[]);
  const clients = live(() => auth.db!.clients.toArray(), [] as Client[]);
  const today = haitiToday(), month = today.slice(0, 7), prev = previousMonth(today);
  let cur = $state<Currency>('HTG');
  const tot = $derived(savTotals(accounts.value, txs.value, cur, month));
  const money = (c: number, k: Currency = cur) => formatMoney(c, k, locale());
  const name = (id: string) => clients.value.find((c) => c.id === id)?.name ?? '';
  let q = $state('');
  const shown = $derived(accounts.value.filter((a) => !q.trim() || name(a.client_id).toLowerCase().includes(q.trim().toLowerCase()) || a.account_no.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => (a.status === b.status ? 0 : a.status === 'active' ? -1 : 1) || name(a.client_id).localeCompare(name(b.client_id))));
  // interest of last month: offered only when some active account has a rate and that month was not credited yet
  const needsPost = $derived(accounts.value.some((a) => a.status === 'active' && a.rate_bp > 0 && a.opened_at.slice(0, 7) <= prev && !interest.value.some((i) => i.account_id === a.id && i.month === prev)));

  let open = $state(false), busy = $state(false), err = $state('');
  let f = $state({ client: '', currency: 'HTG' as Currency, rate: '0', min: '', note: '' });
  /** open items vs the plan's limit inside this module (the server enforces it too) */
  const capUsed = $derived(accounts.value.filter((x) => x.status === 'active').length);
  const capFull = $derived(capReached(auth.plan, 'epay', capUsed));
  function show() { if (capFull) return; f = { client: '', currency: 'HTG', rate: '0', min: '', note: '' }; err = ''; open = true; }
  async function submit(e: SubmitEvent) {
    e.preventDefault(); err = '';
    const rateBp = Math.round(Number(f.rate.replace(',', '.')) * 100), min = f.min.trim() ? parseAmountToCents(f.min) : 0;
    if (!f.client) { err = t('e_invalid_input'); return; }
    if (!(rateBp >= 0 && rateBp <= MAX_RATE_BP) || min === null) { err = t('e_invalid_input'); return; }
    busy = true;
    try { const a = await openAccount(ctx(), supabase, { clientId: f.client, currency: f.currency, rateBp, minInterest: min, note: f.note }); open = false; router.go(`/epay/${a.id}`); }
    catch (x) { err = errText(x); } finally { busy = false; }
  }
  let askPost = $state(false);
  async function doPost() {
    askPost = false; busy = true;
    try { const n = await postInterest(ctx(), supabase, prev); ui.say(n ? t('ep_posted', { month: prev, n }) : t('ep_already_posted', { month: prev })); }
    catch (x) { ui.say(errText(x)); } finally { busy = false; }
  }
</script>

<section class="hero-card">
  <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
    <b style="font-size:15px">{t('ep_total')}</b>
    <div class="chips">{#each ['HTG', 'USD'] as c (c)}<button type="button" aria-pressed={cur === c} onclick={() => (cur = c as Currency)}>{c}</button>{/each}</div>
  </div>
  <div class="big" style="margin-top:6px">{money(tot.held)}</div>
  <div class="mini">
    <div><span>{t('ep_accounts')}</span><b>{tot.accounts}</b></div>
    <div><span>{t('ep_dep_month')}</span><b>{money(tot.depositsMonth)}</b></div>
    <div><span>{t('ep_wd_month')}</span><b>{money(tot.withdrawalsMonth)}</b></div>
    <div><span>{t('ep_interest_paid')}</span><b>{money(tot.interestPaid)}</b></div>
  </div>
</section>
<p class="muted intro">{t('ep_intro')}</p>

{#if needsPost}
  <div class="card post">
    <div><b>{t('ep_post', { month: prev })}</b><small class="muted">{t('ep_post_help')}</small></div>
    <button class="btn primary" disabled={busy || !ui.online} onclick={() => (askPost = true)}>{t('ep_post', { month: prev })}</button>
  </div>
{/if}

<div class="bar2">
  <input class="search" type="search" bind:value={q} placeholder={`${t('r_person')} / EP-…`} aria-label={t('r_person')} />
  <button class="btn primary" onclick={show} disabled={capFull} aria-describedby={capFull ? 'cap-epay' : undefined}>+ {t('ep_new')}</button>
</div>
<PlanCap kind="epay" used={capUsed} />

{#if shown.length}
  <div class="list" style="margin-top:10px">
    {#each shown as a (a.id)}
      <button class="row arow" class:closed={a.status === 'closed'} onclick={() => router.go(`/epay/${a.id}`)}>
        <div class="mid"><b>{name(a.client_id)}</b>
          <span class="no">{a.account_no}{#if a.status === 'closed'} · {t('ep_closed')}{/if}</span>
          <span>{a.rate_bp ? t('ep_rate_info', { rate: (a.rate_bp / 100).toFixed(2), min: money(a.min_interest_cents, a.currency) }) : t('ep_no_interest')}</span></div>
        <div class="amt"><small>{t('ep_balance')}</small>{money(savBalance(txs.value, a.id), a.currency)}</div>
      </button>
    {/each}
  </div>
{:else}<div class="empty emp"><ModuleIcon code="epay" size={36} /><span>{t('ep_none')}</span></div>{/if}

<Dialog {open} title={t('ep_new')} onclose={() => (open = false)}>
  <form onsubmit={submit} novalidate>
    <label class="field"><span>{t('r_person')}</span><select bind:value={f.client}><option value="" disabled>{t('tk_pick')}</option>{#each clients.value.filter((c) => c.status === 'active') as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
    <div class="row2">
      <label class="field"><span>{t('tk_currency')}</span><select bind:value={f.currency}><option>HTG</option><option>USD</option></select></label>
      <label class="field"><span>{t('ep_rate')}</span><input inputmode="decimal" bind:value={f.rate} maxlength="5" /></label>
    </div>
    {#if Number(f.rate.replace(',', '.')) > 0}<label class="field"><span>{t('ep_min')}</span><input inputmode="decimal" bind:value={f.min} maxlength="12" placeholder="0" /></label>{/if}
    <label class="field"><span>{t('ep_note')}</span><input bind:value={f.note} maxlength="200" /></label>
    {#if !ui.online}<div class="banner warn">{t('sol_online_only')}</div>{/if}
    <div class="err" role="alert">{err}</div>
    <div class="bar"><button class="btn" type="button" onclick={() => (open = false)}>{t('cancel')}</button><button class="btn primary" disabled={busy || !ui.online || !f.client}>{t('ep_new')}</button></div>
  </form>
</Dialog>

<Dialog open={askPost} title={t('ep_post', { month: prev })} onclose={() => (askPost = false)}>
  <p class="muted">{t('ep_post_confirm', { month: prev })}</p>
  <p class="muted" style="font-size:13.5px">{t('ep_post_help')}</p>
  <div class="bar"><button class="btn" onclick={() => (askPost = false)}>{t('cancel')}</button><button class="btn primary" onclick={doPost}>{t('confirm')}</button></div>
</Dialog>

<style>
  .intro{margin:12px 0 4px;font-size:14px;line-height:1.55;max-width:75ch}
  .post{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:14px;margin-top:10px;border:2px solid var(--ok)}
  .post div{display:flex;flex-direction:column;gap:4px;flex:1 1 240px}
  .post small{font-size:13px;line-height:1.45}
  .bar2{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:10px}
  .search{flex:1 1 200px;min-height:44px}
  .arow{width:100%;text-align:left;font:inherit;color:inherit;background:transparent;border-left:0;border-right:0;border-top:0;cursor:pointer;align-items:flex-start}
  .arow.closed{opacity:.6}
  .arow .mid b{white-space:normal}
  .arow .mid span{display:block}
  .no{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-weight:700;letter-spacing:.03em;color:var(--ink)!important}
  .amt small{display:block;font-size:11.5px;font-weight:600;color:var(--mute)}
  .emp{display:flex;flex-direction:column;align-items:center;gap:10px;color:var(--mute)}
</style>
