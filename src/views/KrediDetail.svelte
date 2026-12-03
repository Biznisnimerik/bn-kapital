<script lang="ts">
  import Icon from '../lib/ui/Icon.svelte';
  import { auth } from '../lib/state/auth.svelte';
  import { live } from '../lib/data/live.svelte';
  import { t, ui, errText, locale } from '../lib/state/ui.svelte';
  import { ctx } from '../lib/state/ctx';
  import { supabase } from '../lib/supabase';
  import { reverseTransaction } from '../lib/data/repo';
  import { addPenalty, cancelLoan, repay, writeOff } from '../lib/data/loans';
  import { amountDueNow, apr, loanState, repayments, splitPayment, type Installment, type Loan, type LoanPenalty } from '../lib/domain/loans';
  import { reversedIds } from '../lib/domain/ledger';
  import { formatMoney, parseAmountToCents } from '../lib/domain/money';
  import { addPeriod, formatDate, haitiToday } from '../lib/domain/dates';
  import { router } from '../lib/router.svelte';
  import Dialog from '../lib/ui/Dialog.svelte';
  import CountUp from '../lib/ui/CountUp.svelte';
  import { lock } from '../lib/state/lock.svelte';
  import type { Key } from '../lib/i18n';
  import type { Client, Transaction } from '../lib/domain/types';

  let { id }: { id: string } = $props();
  const loan = live<Loan | undefined>(() => auth.db!.loans.get(id), undefined, () => id);
  const rows = live(() => auth.db!.installments.where('loan_id').equals(id).sortBy('n'), [] as Installment[], () => id);
  const pens = live(() => auth.db!.penalties.where('loan_id').equals(id).toArray(), [] as LoanPenalty[], () => id);
  const txs = live(() => auth.db!.transactions.where('loan_id').equals(id).sortBy('occurred_at'), [] as Transaction[], () => id);
  const clients = live(() => auth.db!.clients.toArray(), [] as Client[]);
  const today = haitiToday();
  const l = $derived(loan.value);
  const s = $derived(l ? loanState(l, rows.value, pens.value, txs.value, today) : null);
  const yearly = $derived(l && rows.value.length ? apr(l.principal_cents, l.fee_cents, rows.value, l.frequency) : 0);
  const rev = $derived(reversedIds(txs.value));
  const lastPay = $derived(repayments(txs.value, id).at(-1));
  const name = (cid: string | null) => clients.value.find((c) => c.id === cid)?.name ?? '';
  const money = (c: number) => formatMoney(c, l?.currency ?? 'HTG', locale());
  const open = $derived(l?.status === 'active');

  /** each installment: paid / partial / late / due, from what has been paid in order */
  const lines = $derived.by(() => {
    if (!l || !s) return [];
    let applied = s.paid - s.penaltiesPaid;
    return rows.value.map((x) => {
      const amt = x.principal_cents + x.interest_cents, cover = Math.min(applied, amt); applied -= cover;
      const state = cover >= amt ? 'paid' : today > addPeriod(x.due_date, l.grace_days, 'daily') ? 'late' : cover > 0 ? 'partial' : 'due';
      return { ...x, amt, cover, state, penalty: pens.value.find((p) => p.n === x.n) };
    });
  });

  let busy = $state(false), err = $state('');
  let ask = $state<{ title: string; body: string; run: () => Promise<void> } | null>(null);
  async function guarded(fn: () => Promise<unknown>, pin = false): Promise<boolean> {
    if (pin && !(await lock.confirm())) return false;
    busy = true; err = '';
    try { const r = await fn(); if (r && typeof r === 'object' && 'receipt_no' in (r as object)) { const tx = r as Transaction; ui.receiptRef = tx.client_ref ?? tx.id; } return true; }
    catch (x) { err = errText(x); ui.say(err); return false; } finally { busy = false; }
  }
  async function confirmAsk() { const a = ask; ask = null; if (a) await a.run(); }

  // ---- repayment
  let payOpen = $state(false), amount = $state('');
  const amt = $derived(parseAmountToCents(amount) ?? 0);
  const split = $derived(l && amt ? splitPayment(l, rows.value, pens.value, txs.value, amt) : null);
  function openPay() { if (!s) return; err = ''; amount = (amountDueNow(s) / 100).toFixed(2); payOpen = true; }
  async function submitPay(e: SubmitEvent) {
    e.preventDefault();
    if (!split) { err = t(amt > 0 ? 'e_above_balance' : 'e_invalid_amount'); return; }
    const paidOff = !!s && amt >= s.remaining;
    if (await guarded(() => repay(ctx(), id, amt))) { payOpen = false; if (paidOff && l) ui.celebrate('loan_paid', id, name(l.client_id)); }
  }
  function penalty(n: number) {
    if (!l) return;
    ask = { title: t('kr_penalty'), body: t('kr_penalty_confirm', { amount: money(l.late_fee_cents), n }), run: async () => { await guarded(() => addPenalty(ctx(), supabase, id, n)); } };
  }
  function undo(tx: Transaction) {
    ask = { title: t('tk_undo'), body: `${name(tx.client_id)} · ${t(`tx_${tx.type}` as Key)} · ${money(tx.amount_cents)}`, run: async () => { await guarded(() => reverseTransaction(ctx(), tx.id), true); } };
  }
  // ---- close without cash
  let closeKind = $state<'write' | 'cancel' | null>(null), note = $state('');
  async function doClose() {
    const k = closeKind; if (!k) return;
    if (await guarded(() => (k === 'write' ? writeOff(ctx(), supabase, id, note) : cancelLoan(ctx(), supabase, id, note)), true)) { closeKind = null; note = ''; }
  }
</script>

{#if !l || !s}
  <div class="empty">{t('e_not_found')}</div>
{:else}
  <button class="link" onclick={() => router.go('/kredi')}>‹ {t('back')}</button>
  <section class="hero-card" style="margin-top:6px">
    <b style="font-size:16px">{name(l.client_id)}<span class="badge">{t(`kr_st_${l.status}` as Key)}</span>{#if open && s.daysLate > 0}<span class="badge off">{t('kr_late_days', { n: s.daysLate })}</span>{/if}</b>
    <div class="lbl">{t('kr_remaining')}</div><div class="big"><CountUp value={s.remaining} currency={l.currency} /></div>
    <div class="mini">
      <div><span>{t('kr_borrower')}</span><b>{money(l.principal_cents)}</b></div>
      <div><span>{t('r_loan_inst')}</span><b>{s.paidInstallments}/{l.installments}</b></div>
      <div><span>{t('kr_apr')}</span><b>{yearly.toFixed(1)} %</b></div>
      {#if open && s.next}<div><span>{t('kr_due_now')}</span><b>{money(amountDueNow(s))}</b></div>{/if}
    </div>
  </section>

  <div class="card facts">
    <span><b>{t('kr_rate')}:</b> {(l.rate_bp / 100).toFixed(2)} % · {l.method === 'declining' ? t('kr_m_declining') : t('kr_m_flat')}</span>
    <span><b>{t('kr_freq')}:</b> {t(`kr_f_${l.frequency}` as Key)} · {l.installments}× · <b>{t('r_loan_fee')}:</b> {money(l.fee_cents)}</span>
    {#if l.guarantor_client_id || l.group_name}<span>{#if l.guarantor_client_id}{t('kr_guarantor_of', { name: name(l.guarantor_client_id) })}{/if}{#if l.group_name} · {t('kr_group').split(' (')[0]}: {l.group_name}{/if}</span>{/if}
    {#if l.late_fee_cents}<span><b>{t('kr_late_fee').split(' (')[0]}:</b> {money(l.late_fee_cents)} · {t('kr_grace')}: {l.grace_days}</span>{/if}
    {#if l.purpose}<span><b>{t('kr_purpose').split(' (')[0]}:</b> {l.purpose}</span>{/if}
    {#if l.close_note}<span><b>{t('sol_reason')}:</b> {l.close_note}</span>{/if}
  </div>

  {#if open}
    <div class="bar" style="margin-top:12px"><button class="btn primary" disabled={busy} onclick={openPay}><Icon name="check" size={16} /> {t('kr_repay')}</button></div>
  {/if}

  <h2>{t('kr_schedule')}</h2>
  <div class="tbl" role="table" aria-label={t('kr_schedule')}>
    <div class="tr th" role="row"><span role="columnheader">#</span><span role="columnheader">{t('r_date')}</span><span role="columnheader" class="r">{t('kr_col_total')}</span><span role="columnheader" class="r hide-sm">{t('kr_col_interest')}</span><span role="columnheader" class="r hide-sm">{t('kr_col_principal')}</span><span role="columnheader">&nbsp;</span></div>
    {#each lines as x (x.n)}
      <div class="tr" role="row" class:paid={x.state === 'paid'} class:late={x.state === 'late'}>
        <span role="cell">{x.n}</span>
        <span role="cell">{formatDate(x.due_date)}</span>
        <span role="cell" class="r num">{money(x.amt)}{#if x.state === 'partial' || (x.state === 'late' && x.cover)}<small>{money(x.amt - x.cover)} {t('kr_remaining').toLowerCase()}</small>{/if}</span>
        <span role="cell" class="r num hide-sm">{money(x.interest_cents)}</span>
        <span role="cell" class="r num hide-sm">{money(x.principal_cents)}</span>
        <span role="cell" class="stc">
          <em class="pill {x.state}">{t(`kr_inst_${x.state}` as Key)}</em>
          {#if x.penalty}<em class="pill late">+{money(x.penalty.amount_cents)}</em>
          {:else if open && x.state === 'late' && l.late_fee_cents > 0}<button class="link" disabled={busy || !ui.online} onclick={() => penalty(x.n)}>{t('kr_penalty')}</button>{/if}
        </span>
      </div>
    {/each}
  </div>

  <h2>{t('kr_payments')}</h2>
  {#if txs.value.length}
    <div class="list">
      {#each [...txs.value].reverse() as tx (tx.id)}
        <div class="row">
          <div class="ic" class:o={tx.effect_cents < 0} class:r={tx.type === 'reversal'}>{tx.effect_cents < 0 ? '↑' : '↓'}</div>
          <div class="mid"><b>{t(`tx_${tx.type}` as Key)}{#if rev.has(tx.id)} ({t('rp_reversed')}){/if}</b>
            <span>{formatDate(haitiToday(Date.parse(tx.occurred_at)))} · {tx.receipt_no}{#if tx.type === 'loan_in'} · {t('kr_split', { pen: money(tx.loan_penalty_cents ?? 0), int: money(tx.loan_interest_cents ?? 0), pr: money(tx.loan_principal_cents ?? 0) })}{/if}
              {#if tx.sync === 'pending'}<span class="tag">{t('pending')}</span>{:else if tx.sync === 'failed'}<span class="tag" style="color:var(--err)">{t('failed')}</span>{/if}
              <br /><button class="link" onclick={() => (ui.receiptRef = tx.client_ref ?? tx.id)}>{t('receipt')}</button>{#if open && lastPay && tx.id === lastPay.id && tx.sync === 'synced'}&nbsp;·&nbsp;<button class="link" onclick={() => undo(tx)}>{t('tk_undo')}</button>{/if}</span></div>
          <div class="amt" class:pos={tx.effect_cents > 0}>{tx.effect_cents < 0 ? '−' : '+'}{money(Math.abs(tx.effect_cents))}</div>
        </div>
      {/each}
    </div>
  {:else}<div class="empty">{t('no_tx')}</div>{/if}

  {#if open}
    <div class="danger">
      {#if !repayments(txs.value, id).length}<div><button class="btn" disabled={busy || !ui.online} onclick={() => { note = ''; closeKind = 'cancel'; }}>{t('kr_cancel')}</button><small class="muted">{t('kr_cancel_help')}</small></div>
      {:else}<div><button class="btn" disabled={busy || !ui.online} onclick={() => { note = ''; closeKind = 'write'; }}>{t('kr_write_off')}</button><small class="muted">{t('kr_write_off_help')}</small></div>{/if}
    </div>
  {/if}
{/if}

<Dialog open={payOpen} title={t('kr_repay')} onclose={() => (payOpen = false)}>
  <form onsubmit={submitPay} novalidate>
    {#if s}<p class="muted">{t('kr_due_now')}: <b>{money(amountDueNow(s))}</b> · {t('kr_remaining')}: <b>{money(s.remaining)}</b></p>{/if}
    <label class="field"><span>{t('kr_repay')} ({l?.currency})</span><input inputmode="decimal" bind:value={amount} maxlength="12" /></label>
    {#if split}<div class="splitbox">{t('kr_split', { pen: money(split.penalty), int: money(split.interest), pr: money(split.principal) })}</div>{/if}
    <div class="err" role="alert">{err}</div>
    <div class="bar"><button class="btn" type="button" onclick={() => (payOpen = false)}>{t('cancel')}</button><button class="btn primary" disabled={busy || !split}>{t('confirm')} {amt ? money(amt) : ''}</button></div>
  </form>
</Dialog>

<Dialog open={!!ask} title={ask?.title} onclose={() => (ask = null)}>
  <p class="muted">{ask?.body}</p>
  <div class="bar"><button class="btn" onclick={() => (ask = null)}>{t('cancel')}</button><button class="btn primary" onclick={confirmAsk}>{t('confirm')}</button></div>
</Dialog>

<Dialog open={!!closeKind} title={closeKind === 'write' ? t('kr_write_off') : t('kr_cancel')} onclose={() => (closeKind = null)}>
  <p class="muted">{closeKind === 'write' ? t('kr_write_off_help') : t('kr_cancel_help')}</p>
  <label class="field"><span>{t('sol_reason')}</span><textarea bind:value={note} maxlength="300" rows="3"></textarea></label>
  <div class="err" role="alert">{err}</div>
  <div class="bar"><button class="btn" onclick={() => (closeKind = null)}>{t('back')}</button><button class="btn primary" disabled={busy || note.trim().length < 5} onclick={doClose}>{t('confirm')}</button></div>
</Dialog>

<style>
  .facts{padding:12px 14px;margin-top:12px;display:flex;flex-direction:column;gap:6px;font-size:14.5px;line-height:1.5}
  .tbl{background:var(--card);border:1px solid var(--line);border-radius:18px;overflow:hidden;font-size:14.5px}
  .tr{display:grid;grid-template-columns:34px 92px 1fr 1fr 1fr auto;gap:8px;align-items:center;padding:10px 12px;border-bottom:1px solid var(--line)}
  .tr:last-child{border:0}
  .th{font-size:12.5px;font-weight:700;color:var(--mute);text-transform:uppercase;letter-spacing:.03em}
  .r{text-align:right}
  .num{font-variant-numeric:tabular-nums;font-weight:600}
  .num small{display:block;font-size:12px;color:var(--err);font-weight:700}
  .tr.paid{opacity:.7}
  .tr.late{background:color-mix(in srgb,var(--err) 7%,transparent)}
  .stc{display:flex;flex-direction:column;align-items:flex-end;gap:4px}
  .pill{font-style:normal;font-size:12.5px;font-weight:700;padding:3px 9px;border-radius:999px;background:var(--line);white-space:nowrap}
  .pill.paid{background:var(--sage);color:var(--forest)}
  .pill.late{background:color-mix(in srgb,var(--err) 18%,transparent);color:var(--err)}
  .pill.partial{background:color-mix(in srgb,var(--warn) 22%,transparent)}
  @media (max-width:560px){.tr{grid-template-columns:28px 84px 1fr auto}.hide-sm{display:none}}
  .splitbox{padding:10px 12px;border-radius:12px;background:var(--sage);color:var(--forest);font-weight:700;font-size:14px;margin-bottom:8px;font-variant-numeric:tabular-nums}
  .danger{display:flex;flex-direction:column;gap:6px;margin-top:22px;padding-top:14px;border-top:1px dashed var(--line)}
  .danger div{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
  .danger small{font-size:13px}
</style>
