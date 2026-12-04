<script lang="ts">
  import { auth } from '../lib/state/auth.svelte';
  import { live } from '../lib/data/live.svelte';
  import { t, ui, errText, locale } from '../lib/state/ui.svelte';
  import { ctx } from '../lib/state/ctx';
  import { supabase } from '../lib/supabase';
  import { createLoan } from '../lib/data/loans';
  import { apr, checkLoan, loanState, monthlyEquivalent, overBurden, portfolio, schedule, type Installment, type Loan, type LoanFrequency, type LoanMethod, type LoanPenalty } from '../lib/domain/loans';
  import { parseAmountToCents, formatMoney } from '../lib/domain/money';
  import { addPeriod, formatDate, haitiToday, isValidDate } from '../lib/domain/dates';
  import { router } from '../lib/router.svelte';
  import Dialog from '../lib/ui/Dialog.svelte';
  import PlanCap from '../lib/ui/PlanCap.svelte';
  import { capReached } from '../lib/domain/plans';
  import ModuleIcon from '../lib/ui/ModuleIcon.svelte';
  import { lock } from '../lib/state/lock.svelte';
  import type { Key } from '../lib/i18n';
  import type { Client, Currency, Transaction } from '../lib/domain/types';

  const loans = live(() => auth.db!.loans.toArray(), [] as Loan[]);
  const rows = live(() => auth.db!.installments.toArray(), [] as Installment[]);
  const pens = live(() => auth.db!.penalties.toArray(), [] as LoanPenalty[]);
  const txs = live(() => auth.db!.transactions.where('loan_id').above('').toArray(), [] as Transaction[]);
  const clients = live(() => auth.db!.clients.toArray(), [] as Client[]);
  const today = haitiToday();
  let cur = $state<Currency>('HTG');
  const pf = $derived(portfolio(loans.value, rows.value, pens.value, txs.value, today, cur));
  const money = (c: number, k: Currency = cur) => formatMoney(c, k, locale());
  const name = (id: string) => clients.value.find((c) => c.id === id)?.name ?? '';
  const states = $derived(new Map(loans.value.map((l) => [l.id, loanState(l, rows.value, pens.value, txs.value, today)])));
  let filter = $state<'active' | 'late' | 'closed' | 'all'>('active');
  const shown = $derived(loans.value.filter((l) => filter === 'all' || (filter === 'active' && l.status === 'active') || (filter === 'closed' && l.status !== 'active')
    || (filter === 'late' && l.status === 'active' && (states.get(l.id)?.daysLate ?? 0) > 0))
    .sort((a, b) => (states.get(b.id)?.daysLate ?? 0) - (states.get(a.id)?.daysLate ?? 0) || b.created_at.localeCompare(a.created_at)));

  // ---- new loan, with a live preview (the server computes the same schedule when the money is handed over)
  let open = $state(false), busy = $state(false), err = $state('');
  const blank = () => ({ client: '', guarantor: '', group: '', currency: 'HTG' as Currency, amount: '', fee: '', rate: '3', method: 'declining' as LoanMethod, freq: 'monthly' as LoanFrequency,
    n: '6', first: addPeriod(today, 1, 'monthly'), grace: '3', lateFee: '', purpose: '', capacity: '' });
  let f = $state(blank());
  /** open items vs the plan's limit inside this module (the server enforces it too) */
  const capUsed = $derived(loans.value.filter((x) => x.status === 'active').length);
  const capFull = $derived(capReached(auth.plan, 'kredi', capUsed));
  function show() { if (capFull) return; f = blank(); err = ''; open = true; }
  const rateBp = $derived(Math.round(Number(f.rate.replace(',', '.')) * 100));
  const principal = $derived(parseAmountToCents(f.amount) ?? 0);
  const fee = $derived(f.fee.trim() ? parseAmountToCents(f.fee) ?? -1 : 0);
  const nInst = $derived(Number(f.n));
  const problem = $derived(checkLoan({ principal, fee, rateBp: Number.isFinite(rateBp) ? rateBp : -1, installments: nInst, firstDue: isValidDate(f.first) ? f.first : '', today, frequency: f.freq }));
  const preview = $derived(problem ? [] : schedule({ id: 'new', principal_cents: principal, rate_bp: rateBp, method: f.method, frequency: f.freq, installments: nInst, first_due: f.first }));
  const totalInterest = $derived(preview.reduce((a, x) => a + x.interest_cents, 0));
  const yearly = $derived(preview.length ? apr(principal, fee, preview, f.freq) : 0);
  const capacity = $derived(f.capacity.trim() ? parseAmountToCents(f.capacity) : null);
  const others = $derived(f.client ? loans.value.filter((l) => l.client_id === f.client && l.status === 'active') : []);
  const otherMonthly = $derived(others.reduce((a, l) => { const s = states.get(l.id); return a + (s?.next ? monthlyEquivalent(s.next.principal_cents + s.next.interest_cents, l.frequency) : 0); }, 0));
  const monthly = $derived(preview.length ? monthlyEquivalent(preview[0].principal_cents + preview[0].interest_cents, f.freq) : 0);
  const heavy = $derived(overBurden(monthly + otherMonthly, capacity));
  const active = $derived(clients.value.filter((c) => c.status === 'active'));

  async function submit(e: SubmitEvent) {
    e.preventDefault(); err = '';
    if (!f.client) { err = t('e_invalid_input'); return; }
    if (problem) { err = t(`e_${problem}` as Key); return; }
    const lateFee = f.lateFee.trim() ? parseAmountToCents(f.lateFee) : 0;
    if (lateFee === null || !(Number(f.grace) >= 0 && Number(f.grace) <= 30)) { err = t('e_invalid_input'); return; }
    if (!(await lock.confirm())) return;
    busy = true;
    try {
      const l = await createLoan(ctx(), supabase, { clientId: f.client, guarantorId: f.guarantor || null, groupName: f.group, currency: f.currency, principal, fee, rateBp, method: f.method,
        frequency: f.freq, installments: nInst, firstDue: f.first, graceDays: Number(f.grace), lateFee, purpose: f.purpose, capacity });
      open = false; router.go(`/kredi/${l.id}`);
      const out = await auth.db!.transactions.where('loan_id').equals(l.id).filter((x) => x.type === 'loan_out').first();
      if (out) ui.receiptRef = out.id;
    } catch (x) { err = errText(x); } finally { busy = false; }
  }
</script>

<section class="hero-card">
  <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
    <b style="font-size:15px">{t('kr_outstanding')}</b>
    <div class="chips">{#each ['HTG', 'USD'] as c (c)}<button type="button" aria-pressed={cur === c} onclick={() => (cur = c as Currency)}>{c}</button>{/each}</div>
  </div>
  <div class="big" style="margin-top:6px">{money(pf.outstanding)}</div>
  <div class="mini">
    <div><span>{t('kr_active')}</span><b>{pf.active}</b></div>
    <div><span>{t('kr_par30')}</span><b class:alarm={pf.par30Ratio > 0.05}>{(pf.par30Ratio * 100).toFixed(1)} %</b></div>
    <div><span>{t('kr_interest_earned')}</span><b>{money(pf.interestEarned)}</b></div>
    <div><span>{t('kr_disbursed')}</span><b>{money(pf.disbursed)}</b></div>
    {#if pf.writtenOff}<div><span>{t('kr_written_off')}</span><b>{money(pf.writtenOff)}</b></div>{/if}
  </div>
</section>
<p class="muted intro">{t('kr_intro')} {t('kr_par_help')}</p>

<div class="bar2">
  <div class="seg" role="group" aria-label={t('kr_filter_all')}>
    {#each [['active', 'kr_st_active'], ['late', 'kr_filter_late'], ['closed', 'kr_filter_closed'], ['all', 'kr_filter_all']] as [k, key] (k)}
      <button type="button" aria-pressed={filter === k} onclick={() => (filter = k as typeof filter)}>{t(key as Key)}</button>
    {/each}
  </div>
  <button class="btn primary" onclick={show} disabled={capFull} aria-describedby={capFull ? 'cap-kredi' : undefined}>+ {t('kr_new')}</button>
</div>
<PlanCap kind="kredi" used={capUsed} />

{#if shown.length}
  <div class="list" style="margin-top:10px">
    {#each shown as l (l.id)}
      {@const s = states.get(l.id)}
      <button class="row lrow" onclick={() => router.go(`/kredi/${l.id}`)}>
        <div class="mid"><b>{name(l.client_id)}</b>
          <span>{money(l.principal_cents, l.currency)} · {t('kr_paid_n', { n: s?.paidInstallments ?? 0, total: l.installments })}{#if l.group_name} · {l.group_name}{/if}</span>
          <span class="st">{#if l.status !== 'active'}<em class="tag2">{t(`kr_st_${l.status}` as Key)}</em>
            {:else if s && s.daysLate > 0}<em class="tag2 late">{t('kr_late_days', { n: s.daysLate })}</em>
            {:else if s?.next}<em class="tag2 ok">{t('kr_next')}: {formatDate(s.next.due_date)}</em>{/if}</span></div>
        <div class="amt"><small>{t('kr_remaining')}</small>{money(s?.remaining ?? 0, l.currency)}</div>
      </button>
    {/each}
  </div>
{:else}<div class="empty emp"><ModuleIcon code="kredi" size={36} /><span>{t('kr_none')}</span></div>{/if}

<Dialog {open} title={t('kr_new')} onclose={() => (open = false)}>
  <form onsubmit={submit} novalidate>
    <label class="field"><span>{t('kr_client')}</span><select bind:value={f.client}><option value="" disabled>{t('tk_pick')}</option>{#each active as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
    {#if others.length}<div class="banner warn">{t('kr_other_loans', { n: others.length })}</div>{/if}
    <div class="row2">
      <label class="field"><span>{t('kr_amount')}</span><input inputmode="decimal" bind:value={f.amount} maxlength="12" /></label>
      <label class="field"><span>{t('tk_currency')}</span><select bind:value={f.currency}><option>HTG</option><option>USD</option></select></label>
    </div>
    <div class="row2">
      <label class="field"><span>{t('kr_rate')}</span><input inputmode="decimal" bind:value={f.rate} maxlength="5" /></label>
      <label class="field"><span>{t('kr_fee')}</span><input inputmode="decimal" bind:value={f.fee} maxlength="12" placeholder="0" /></label>
    </div>
    <fieldset class="opts"><legend>{t('kr_method')}</legend>
      <label class:on={f.method === 'declining'}><input type="radio" bind:group={f.method} value="declining" />{t('kr_m_declining')}</label>
      <label class:on={f.method === 'flat'}><input type="radio" bind:group={f.method} value="flat" />{t('kr_m_flat')}</label>
    </fieldset>
    <div class="row2">
      <label class="field"><span>{t('kr_freq')}</span><select bind:value={f.freq}><option value="weekly">{t('kr_f_weekly')}</option><option value="biweekly">{t('kr_f_biweekly')}</option><option value="monthly">{t('kr_f_monthly')}</option></select></label>
      <label class="field"><span>{t('kr_n')}</span><input inputmode="numeric" bind:value={f.n} maxlength="3" /></label>
    </div>
    <label class="field"><span>{t('kr_first')}</span><input type="date" bind:value={f.first} min={today} /></label>

    {#if preview.length}
      <div class="sum" aria-live="polite">
        <b class="sumh">{t('kr_preview')}</b>
        <div><span>{t('kr_net')}</span><b>{money(principal - fee, f.currency)}</b></div>
        <div><span>{t('kr_installment')} ({preview.length}×)</span><b>{money(preview[0].principal_cents + preview[0].interest_cents, f.currency)}</b></div>
        <div><span>{t('kr_interest_total')}</span><b>{money(totalInterest, f.currency)}</b></div>
        <div><span>{t('kr_total')}</span><b>{money(principal + totalInterest, f.currency)}</b></div>
        <div class="aprrow"><span>{t('kr_apr')}</span><b>{yearly.toFixed(1)} %</b></div>
        <small class="muted">{t('kr_apr_help')}</small>
        {#if f.method === 'flat'}<div class="banner warn">{t('kr_flat_warn', { apr: yearly.toFixed(1) })}</div>{/if}
      </div>
    {:else if f.amount && problem}<div class="err">{t(`e_${problem}` as Key)}</div>{/if}

    <label class="field"><span>{t('kr_capacity')}</span><input inputmode="decimal" bind:value={f.capacity} maxlength="12" /><small class="muted">{t('kr_capacity_help')}</small></label>
    {#if heavy}<div class="banner warn">{t('kr_burden_warn', { amount: money(monthly + otherMonthly, f.currency) })}</div>{/if}
    <div class="row2">
      <label class="field"><span>{t('kr_guarantor')}</span><select bind:value={f.guarantor}><option value=""></option>{#each active.filter((c) => c.id !== f.client) as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
      <label class="field"><span>{t('kr_group')}</span><input bind:value={f.group} maxlength="60" /></label>
    </div>
    <div class="row2">
      <label class="field"><span>{t('kr_late_fee')}</span><input inputmode="decimal" bind:value={f.lateFee} maxlength="12" placeholder="0" /></label>
      <label class="field"><span>{t('kr_grace')}</span><input inputmode="numeric" bind:value={f.grace} maxlength="2" /></label>
    </div>
    <label class="field"><span>{t('kr_purpose')}</span><input bind:value={f.purpose} maxlength="300" /></label>
    {#if !ui.online}<div class="banner warn">{t('sol_online_only')}</div>{/if}
    <div class="err" role="alert">{err}</div>
    <div class="bar"><button class="btn" type="button" onclick={() => (open = false)}>{t('cancel')}</button>
      <button class="btn primary" disabled={busy || !ui.online || !preview.length || !f.client}>{busy ? t('loading') : `${t('kr_disburse')} ${principal ? money(principal - fee, f.currency) : ''}`}</button></div>
  </form>
</Dialog>

<style>
  .alarm{color:#ffb4a8!important}
  .intro{margin:12px 0 4px;font-size:14px;line-height:1.55;max-width:75ch}
  .bar2{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:8px}
  .seg{display:flex;gap:4px;padding:4px;border-radius:14px;background:var(--line);overflow-x:auto}
  .seg button{border:0;background:transparent;color:inherit;font:inherit;font-weight:700;font-size:14px;padding:9px 12px;border-radius:10px;cursor:pointer;min-height:42px;white-space:nowrap}
  .seg button[aria-pressed=true]{background:var(--card);box-shadow:var(--shadow-1)}
  .lrow{width:100%;text-align:left;font:inherit;color:inherit;background:transparent;border-left:0;border-right:0;border-top:0;cursor:pointer;align-items:flex-start}
  .lrow .mid b{white-space:normal}
  .lrow .mid span{display:block}
  .amt small{display:block;font-size:11.5px;font-weight:600;color:var(--mute)}
  .tag2{font-style:normal;font-weight:700;font-size:12.5px;padding:2px 8px;border-radius:999px;background:var(--line);color:var(--ink)}
  .tag2.late{background:color-mix(in srgb,var(--err) 18%,transparent);color:var(--err)}
  .tag2.ok{background:var(--sage);color:var(--forest)}
  .emp{display:flex;flex-direction:column;align-items:center;gap:10px;color:var(--mute)}
  .opts{border:0;padding:0;margin:0 0 10px;display:grid;gap:6px}
  .opts legend{font-size:13px;font-weight:600;margin-bottom:6px;padding:0}
  .opts label{display:flex;align-items:center;gap:8px;padding:10px 12px;border-radius:12px;border:1.5px solid var(--line);font-size:14px;cursor:pointer}
  .opts label.on{border-color:var(--ok);background:color-mix(in srgb,var(--ok) 10%,transparent)}
  .opts input{width:18px!important;height:18px;min-height:0;margin:0;padding:0;flex:none;accent-color:var(--ok)}
  .sum{display:flex;flex-direction:column;gap:6px;padding:14px;border-radius:16px;border:2px solid var(--ok);margin:4px 0 12px;font-variant-numeric:tabular-nums}
  .sum>div{display:flex;justify-content:space-between;gap:10px;font-size:15px}
  .sumh{font-size:14px;margin-bottom:2px}
  .aprrow{border-top:1px solid var(--line);padding-top:8px;font-size:17px!important}
  .sum small{font-size:12.5px;line-height:1.4}
</style>
