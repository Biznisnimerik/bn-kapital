<script lang="ts">
  import RulesInput from '../lib/ui/RulesInput.svelte';
  import { auth } from '../lib/state/auth.svelte';
  import { live } from '../lib/data/live.svelte';
  import { t, errText, locale } from '../lib/state/ui.svelte';
  import { ctx } from '../lib/state/ctx';
  import { createGroup, isClosed } from '../lib/data/repo';
  import { parseAmountToCents, formatMoney } from '../lib/domain/money';
  import { haitiToday, haitiMonth, isValidDate } from '../lib/domain/dates';
  import { currentCycle, pot } from '../lib/domain/sabotay';
  import { freqLabel } from '../lib/ui/format';
  import { router } from '../lib/router.svelte';
  import Dialog from '../lib/ui/Dialog.svelte';
  import FeeFields from '../lib/ui/FeeFields.svelte';
  import { blankFee, parseFee, feeText } from '../lib/ui/fee';
  import type { Currency, Frequency, SabotayGroup, SabotayHand, Transaction } from '../lib/domain/types';
  const groups = live(() => auth.db!.groups.toArray(), [] as SabotayGroup[]);
  const hands = live(() => auth.db!.hands.toArray(), [] as SabotayHand[]);
  const txs = live(() => auth.db!.transactions.toArray(), [] as Transaction[]);
  const created = $derived(groups.value.filter((g) => haitiMonth(Date.parse(g.created_at)) === haitiMonth(Date.now())).length);
  const max = $derived(auth.plan?.max_sabotay_month ?? 1);
  let open = $state(false), busy = $state(false), err = $state('');
  const blank = () => ({ name: '', amount: '', currency: 'HTG' as Currency, freq: 'weekly' as Frequency, days: '', start: haitiToday(), end: '', rules: '', fee: blankFee() });
  let f = $state(blank());
  function show() { f = blank(); err = ''; open = true; }
  async function submit(e: SubmitEvent) {
    e.preventDefault(); err = '';
    const amount = parseAmountToCents(f.amount), days = Number(f.days), fee = parseFee(f.fee, 51);
    if (f.name.trim().length < 2) err = t('e_invalid_name');
    else if (!amount) err = t('e_invalid_amount');
    else if (f.freq === 'custom' && !(Number.isInteger(days) && days >= 1 && days <= 365)) err = t('e_invalid_input');
    else if (!isValidDate(f.start) || (f.end && (!isValidDate(f.end) || f.end < f.start))) err = t('e_date');
    else if (!fee) err = t('e_invalid_fee');
    if (err || !fee) return;
    busy = true;
    try {
      const g = await createGroup(ctx(), { name: f.name, amount_cents: amount as number, currency: f.currency, frequency: f.freq, frequency_days: f.freq === 'custom' ? days : null, start_date: f.start, end_date: f.end || null, rules: f.rules.trim(), ...fee });
      open = false; router.go(`/sabotay/${g.id}`);
    } catch (x) { err = errText(x); } finally { busy = false; }
  }
</script>

<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:6px">
  <span class="muted">{t('sb_quota', { n: created, max })}</span>
  <button class="btn primary" onclick={show}>+ {t('sb_new')}</button>
</div>
{#if groups.value.length}
  <div class="grid" style="margin-top:10px">
    {#each groups.value as g (g.id)}
      {@const mine = hands.value.filter((h) => h.group_id === g.id)}
      {@const c = currentCycle(hands.value, txs.value, g.id)}
      <button class="card tile" onclick={() => router.go(`/sabotay/${g.id}`)}>
        <b>{g.name}</b>{#if isClosed(g, haitiToday())}<span class="badge off">{t('closed')}</span>{/if}<span class="badge">{freqLabel(g.frequency, g.frequency_days)}</span>
        <small>{formatMoney(g.amount_cents, g.currency, locale())} × {mine.length} {t('sb_hands').toLowerCase()} = {formatMoney(pot(g, mine.length), g.currency, locale())}{#if g.fee_kind && g.fee_kind !== 'none'}&nbsp;·&nbsp;{t('fee_short')}: {feeText(g, g.currency, 'sb')}{/if}{#if mine.length}&nbsp;·&nbsp;{t('sb_round')} {c ?? mine.length}/{mine.length}{/if}</small>
        <div class="pbar"><i style="width:{mine.length ? Math.round(((c ? c - 1 : mine.length) / mine.length) * 100) : 0}%"></i></div>
      </button>
    {/each}
  </div>
{:else}<div class="empty">{t('sb_none')}</div>{/if}

<Dialog {open} title={t('sb_new')} onclose={() => (open = false)}>
  <form onsubmit={submit} novalidate>
    <label class="field"><span>{t('tk_name')}</span><input bind:value={f.name} maxlength="60" /></label>
    <div class="row2"><label class="field"><span>{t('sb_amount')}</span><input inputmode="decimal" bind:value={f.amount} maxlength="12" /></label><label class="field"><span>{t('tk_currency')}</span><select bind:value={f.currency}><option>HTG</option><option>USD</option></select></label></div>
    <div class="row2"><label class="field"><span>{t('tk_freq')}</span><select bind:value={f.freq}><option value="daily">{t('f_daily')}</option><option value="weekly">{t('f_weekly')}</option><option value="monthly">{t('f_monthly')}</option><option value="custom">{t('f_custom')}</option></select></label>
      {#if f.freq === 'custom'}<label class="field"><span>{t('tk_custom_days')}</span><input inputmode="numeric" bind:value={f.days} maxlength="3" /></label>{/if}</div>
    <div class="row2"><label class="field"><span>{t('tk_start')}</span><input type="date" bind:value={f.start} /></label><label class="field"><span>{t('tk_end')}</span><input type="date" bind:value={f.end} /></label></div>
    <FeeFields bind:fee={f.fee} ctx="sb" />
    <RulesInput bind:value={f.rules} label={t('tk_rules')} />
    <div class="err" role="alert">{err}</div>
    <div class="bar"><button class="btn" type="button" onclick={() => (open = false)}>{t('cancel')}</button><button class="btn primary" disabled={busy}>{t('save')}</button></div>
  </form>
</Dialog>
