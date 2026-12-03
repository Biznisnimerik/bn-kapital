<script lang="ts">
  import Icon from '../lib/ui/Icon.svelte';
  import { auth } from '../lib/state/auth.svelte';
  import { live } from '../lib/data/live.svelte';
  import { t, ui, errText, locale } from '../lib/state/ui.svelte';
  import { ctx } from '../lib/state/ctx';
  import { supabase } from '../lib/supabase';
  import { reverseTransaction } from '../lib/data/repo';
  import { closeAccount, move } from '../lib/data/savings';
  import { avgDailyBalance, monthInterest, savBalance, statement, type SavAccount, type SavInterest } from '../lib/domain/savings';
  import { reversedIds } from '../lib/domain/ledger';
  import { formatMoney, parseAmountToCents } from '../lib/domain/money';
  import { formatDate, haitiToday } from '../lib/domain/dates';
  import { router } from '../lib/router.svelte';
  import Dialog from '../lib/ui/Dialog.svelte';
  import CountUp from '../lib/ui/CountUp.svelte';
  import { lock } from '../lib/state/lock.svelte';
  import type { Key } from '../lib/i18n';
  import type { Client, Transaction } from '../lib/domain/types';

  let { id }: { id: string } = $props();
  const acc = live<SavAccount | undefined>(() => auth.db!.savAccounts.get(id), undefined, () => id);
  const txs = live(() => auth.db!.transactions.where('sav_account_id').equals(id).toArray(), [] as Transaction[], () => id);
  const ints = live(() => auth.db!.savInterest.where('account_id').equals(id).toArray(), [] as SavInterest[], () => id);
  const clients = live(() => auth.db!.clients.toArray(), [] as Client[]);
  const a = $derived(acc.value);
  const today = haitiToday(), month = today.slice(0, 7);
  const bal = $derived(savBalance(txs.value, id));
  const lines = $derived(statement(txs.value, id).reverse());
  const rev = $derived(reversedIds(txs.value));
  const estimate = $derived(a ? monthInterest(a, avgDailyBalance(txs.value, id, month), month) : 0);
  const open = $derived(a?.status === 'active');
  const name = (cid: string) => clients.value.find((c) => c.id === cid)?.name ?? '';
  const money = (c: number) => formatMoney(c, a?.currency ?? 'HTG', locale());

  let busy = $state(false), err = $state('');
  let ask = $state<{ title: string; body: string; run: () => Promise<void> } | null>(null);
  async function guarded(fn: () => Promise<unknown>, pin = false): Promise<boolean> {
    if (pin && !(await lock.confirm())) return false;
    busy = true; err = '';
    try { const r = await fn(); if (r && typeof r === 'object' && 'receipt_no' in (r as object)) { const tx = r as Transaction; ui.receiptRef = tx.client_ref ?? tx.id; } return true; }
    catch (x) { err = errText(x); ui.say(err); return false; } finally { busy = false; }
  }
  async function confirmAsk() { const x = ask; ask = null; if (x) await x.run(); }

  let mv = $state<'sav_in' | 'sav_out' | null>(null), amount = $state(''), note = $state('');
  function openMove(k: 'sav_in' | 'sav_out', all = false) { err = ''; note = ''; amount = all ? (bal / 100).toFixed(2) : ''; mv = k; }
  async function submitMove(e: SubmitEvent) {
    e.preventDefault();
    const cents = parseAmountToCents(amount);
    if (!cents) { err = t('e_invalid_amount'); return; }
    if (mv === 'sav_out' && cents > bal) { err = t('e_insufficient_balance'); return; }
    const k = mv as 'sav_in' | 'sav_out';
    // a withdrawal asks for the PIN (money leaves), a deposit does not
    if (await guarded(() => move(ctx(), id, k, cents, note), k === 'sav_out')) mv = null;
  }
  function undo(tx: Transaction) {
    ask = { title: t('tk_undo'), body: `${t(`tx_${tx.type}` as Key)} · ${money(tx.amount_cents)}`, run: async () => { await guarded(() => reverseTransaction(ctx(), tx.id), true); } };
  }
  function closeIt() {
    ask = { title: t('ep_close'), body: t('ep_close_help'), run: async () => { await guarded(() => closeAccount(ctx(), supabase, id), true); } };
  }
  // ---- statement PDF (relevé): the client's "kanè"
  async function pdf() {
    if (!a) return;
    busy = true;
    try {
      const { buildPdf } = await import('../lib/export/pdf');
      const { deliver } = await import('../lib/export/download');
      const rows = statement(txs.value, id);
      const blob = await buildPdf({ business: auth.workspace?.business_name ?? '', title: `${t('ep_statement')} · ${a.account_no}`, subtitle: `${name(a.client_id)} · ${formatDate(today)}`,
        kpis: [[t('ep_balance'), money(bal)], [t('ep_interest_paid'), money(rows.filter((x) => x.tx.type === 'sav_int').reduce((s, x) => s + x.tx.amount_cents, 0))]],
        footer: `${t('rp_generated')} ${formatDate(today)} · Biznis Nimerik Kapital`,
        sections: [{ heading: t('ep_statement'), columns: [t('r_date'), t('r_no'), t('rp_type'), t('tk_amount'), t('ep_balance')], right: [3, 4],
          rows: rows.map((x) => [formatDate(haitiToday(Date.parse(x.tx.occurred_at))), x.tx.receipt_no, t(`tx_${x.tx.type}` as Key) + (rev.has(x.tx.id) ? ` (${t('rp_reversed')})` : ''),
            (x.tx.effect_cents < 0 ? '-' : '+') + money(Math.abs(x.tx.effect_cents)), money(x.balance)]) }] });
      if ((await deliver(blob, `epay-${a.account_no}-${today}.pdf`, 'application/pdf')) === 'downloaded') ui.say(t('rp_saved'));
    } catch (x) { ui.say((x as Error).message === 'open_in_browser' ? t('dl_open_browser') : t('e_generic')); } finally { busy = false; }
  }
</script>

{#if !a}
  <div class="empty">{t('e_not_found')}</div>
{:else}
  <button class="link" onclick={() => router.go('/epay')}>‹ {t('back')}</button>
  <section class="hero-card" style="margin-top:6px">
    <b style="font-size:16px">{name(a.client_id)}{#if a.status === 'closed'}<span class="badge off">{t('ep_closed')}</span>{/if}</b>
    <div class="acno">{a.account_no} · {a.currency}</div>
    <div class="lbl">{t('ep_balance')}</div><div class="big"><CountUp value={bal} currency={a.currency} /></div>
    <div class="mini">
      <div><span>{t('ep_rate').split(' (')[0]}</span><b>{a.rate_bp ? `${(a.rate_bp / 100).toFixed(2)} %` : t('ep_no_interest')}</b></div>
      {#if a.rate_bp}<div><span>{t('ep_min')}</span><b>{money(a.min_interest_cents)}</b></div>
        {#if open}<div><span>{t('ep_estimate')}</span><b>{money(estimate)}</b></div>{/if}{/if}
    </div>
  </section>
  {#if a.note}<div class="card note">{a.note}</div>{/if}

  {#if open}
    <div class="acts">
      <button class="btn primary" disabled={busy} onclick={() => openMove('sav_in')}><Icon name="download" size={16} /> {t('ep_deposit')}</button>
      <button class="btn" disabled={busy || bal <= 0} onclick={() => openMove('sav_out')}>{t('ep_withdraw')}</button>
    </div>
  {/if}

  <div class="head"><h2>{t('ep_statement')}</h2>{#if lines.length}<button class="btn sm" disabled={busy} onclick={pdf}><Icon name="download" size={14} /> {t('ep_pdf')}</button>{/if}</div>
  {#if lines.length}
    <div class="list">
      {#each lines as x (x.tx.id)}
        <div class="row">
          <div class="ic" class:o={x.tx.effect_cents < 0} class:r={x.tx.type === 'reversal'}>{x.tx.effect_cents < 0 ? '↑' : '↓'}</div>
          <div class="mid"><b>{t(`tx_${x.tx.type}` as Key)}{#if rev.has(x.tx.id)} ({t('rp_reversed')}){/if}</b>
            <span>{formatDate(haitiToday(Date.parse(x.tx.occurred_at)))} · {x.tx.receipt_no} · {t('ep_balance')}: <b class="bal">{money(x.balance)}</b>
              {#if x.tx.sync === 'pending'}<span class="tag">{t('pending')}</span>{:else if x.tx.sync === 'failed'}<span class="tag" style="color:var(--err)">{t('failed')}</span>{/if}
              <br /><button class="link" onclick={() => (ui.receiptRef = x.tx.client_ref ?? x.tx.id)}>{t('receipt')}</button>{#if open && (x.tx.type === 'sav_in' || x.tx.type === 'sav_out') && !rev.has(x.tx.id) && x.tx.sync === 'synced'}&nbsp;·&nbsp;<button class="link" onclick={() => undo(x.tx)}>{t('tk_undo')}</button>{/if}</span></div>
          <div class="amt" class:pos={x.tx.effect_cents > 0}>{x.tx.effect_cents < 0 ? '−' : '+'}{money(Math.abs(x.tx.effect_cents))}</div>
        </div>
      {/each}
    </div>
  {:else}<div class="empty">{t('no_tx')}</div>{/if}

  {#if ints.value.length}
    <h2>{t('ep_interest_hist')}</h2>
    <div class="list">{#each [...ints.value].sort((x, y) => y.month.localeCompare(x.month)) as i (i.id)}
      <div class="row"><div class="mid"><b>{i.month}</b><span>{t('ep_avg')}: {money(i.avg_cents)}</span></div><div class="amt pos">+{money(i.amount_cents)}</div></div>{/each}</div>
  {/if}

  {#if open}<div class="danger"><button class="btn" disabled={busy || !ui.online} onclick={closeIt}>{t('ep_close')}</button><small class="muted">{t('ep_close_help')}</small></div>{/if}
{/if}

<Dialog open={!!mv} title={mv === 'sav_in' ? t('ep_deposit') : t('ep_withdraw')} onclose={() => (mv = null)}>
  <form onsubmit={submitMove} novalidate>
    <p class="muted">{t('ep_balance')}: <b>{money(bal)}</b></p>
    <label class="field"><span>{t('tk_amount')} ({a?.currency})</span><input inputmode="decimal" bind:value={amount} maxlength="12" /></label>
    {#if mv === 'sav_out'}<button type="button" class="link" onclick={() => (amount = (bal / 100).toFixed(2))}>{t('ep_withdraw_all')}: {money(bal)}</button>{/if}
    <label class="field"><span>{t('ep_note')}</span><input bind:value={note} maxlength="200" /></label>
    <div class="err" role="alert">{err}</div>
    <div class="bar"><button class="btn" type="button" onclick={() => (mv = null)}>{t('cancel')}</button><button class="btn primary" disabled={busy}>{t('confirm')} {parseAmountToCents(amount) ? money(parseAmountToCents(amount) as number) : ''}</button></div>
  </form>
</Dialog>

<Dialog open={!!ask} title={ask?.title} onclose={() => (ask = null)}>
  <p class="muted">{ask?.body}</p>
  <div class="bar"><button class="btn" onclick={() => (ask = null)}>{t('cancel')}</button><button class="btn primary" onclick={confirmAsk}>{t('confirm')}</button></div>
</Dialog>

<style>
  .acno{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-weight:700;font-size:15px;letter-spacing:.05em;color:#cfe0d5;margin-top:4px}
  .note{padding:12px 14px;margin-top:12px;font-size:14.5px}
  .acts{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}
  .acts .btn{min-height:52px;font-size:16px}
  .head{display:flex;justify-content:space-between;align-items:center;gap:10px}
  .bal{color:var(--ink);font-variant-numeric:tabular-nums}
  .danger{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:22px;padding-top:14px;border-top:1px dashed var(--line)}
  .danger small{font-size:13px}
</style>
