<script lang="ts">
  import Icon from '../lib/ui/Icon.svelte';
  import { auth } from '../lib/state/auth.svelte';
  import { live } from '../lib/data/live.svelte';
  import { t, locale, ui } from '../lib/state/ui.svelte';
  import { totalHeld, feesEarned } from '../lib/domain/ledger';
  import { formatMoney } from '../lib/domain/money';
  import { haitiParts, formatDate, haitiToday } from '../lib/domain/dates';
  import CountUp from '../lib/ui/CountUp.svelte';
  import { calendarInNav, hasModule } from '../lib/domain/modules';
  import type { Client, Currency, Transaction } from '../lib/domain/types';
  import type { Key } from '../lib/i18n';
  const txs = live(() => auth.db!.transactions.toArray(), [] as Transaction[]);
  const clients = live(() => auth.db!.clients.toArray(), [] as Client[]);
  let cur = $state<Currency>('HTG');
  const mine = $derived(txs.value.filter((x) => x.currency === cur));
  const recent = $derived([...txs.value].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at)).slice(0, 8));
  const hour = haitiParts().hour;
  const greet = $derived(t(hour < 12 ? 'g_morning' : hour < 18 ? 'g_afternoon' : 'g_evening'));
  const name = (id: string) => clients.value.find((c) => c.id === id)?.name ?? '';
</script>

<div class="home">
  <section class="hero-card">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
      <b style="font-size:14px">{greet}, {auth.workspace?.business_name}</b>
      <div class="chips">{#each ['HTG', 'USD'] as c (c)}<button type="button" aria-pressed={cur === c} onclick={() => (cur = c as Currency)}>{c}</button>{/each}</div>
    </div>
    <div class="lbl">{t('total_held')}</div>
    <div class="big"><CountUp value={totalHeld(txs.value, cur)} currency={cur} /></div>
    <div class="mini">
      <div><span>{t('deposits')}</span><b>{mine.filter((x) => x.type === 'deposit').length}</b></div>
      <div><span>{t('withdrawals')}</span><b>{mine.filter((x) => x.type === 'withdrawal').length}</b></div>
      <div><span>{t('transactions')}</span><b>{mine.length}</b></div>
      <div><span>{t('fee_earned')}</span><b>{formatMoney(feesEarned(txs.value, cur), cur, locale())}</b></div>
    </div>
  </section>
  <a class="card setlink meta" href="#/reports" style="margin-top:12px"><b>{t('nav_reports')}</b><span class="muted">{t('rp_hint')}</span><Icon name="chevron" /></a>
  {#if !calendarInNav(auth.workspace) && (hasModule(auth.workspace, 'tikane') || hasModule(auth.workspace, 'sabotay'))}<a class="card setlink meta" href="#/calendar" style="margin-top:10px"><b>{t('nav_calendar')}</b><span class="muted">{t('cal_tz')}</span><Icon name="chevron" /></a>{/if}
  <h2>{t('recent')}</h2>
  {#if recent.length}
    <div class="list">
      {#each recent as tx (tx.id)}
        <button class="row" onclick={() => (ui.receiptRef = tx.client_ref ?? tx.id)}>
          <div class="ic" class:o={tx.type === 'withdrawal' || tx.type === 'payout'} class:r={tx.type === 'reversal'}>{tx.effect_cents < 0 ? '↑' : '↓'}</div>
          <div class="mid"><b>{name(tx.client_id)}</b><span>{t(`tx_${tx.type}` as Key)} · {formatDate(haitiToday(Date.parse(tx.occurred_at)))}{#if tx.sync === 'pending'}<span class="tag">{t('pending')}</span>{:else if tx.sync === 'failed'}<span class="tag" style="color:var(--err)">{t('failed')}</span>{/if}</span></div>
          <div class="amt" class:pos={tx.effect_cents > 0}>{tx.effect_cents < 0 ? '−' : '+'}{formatMoney(Math.abs(tx.effect_cents), tx.currency, locale())}</div>
        </button>
      {/each}
    </div>
  {:else}<div class="empty">{t('no_tx')}</div>{/if}
</div>
