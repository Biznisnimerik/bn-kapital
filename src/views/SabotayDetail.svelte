<script lang="ts">
  import RulesView from '../lib/ui/RulesView.svelte';
  import Icon from '../lib/ui/Icon.svelte';
  import { auth } from '../lib/state/auth.svelte';
  import { live } from '../lib/data/live.svelte';
  import { t, ui, errText, locale } from '../lib/state/ui.svelte';
  import { ctx } from '../lib/state/ctx';
  import { addHands, closeGroup, isClosed, moveHand, recordContribution, recordPayout, reverseTransaction } from '../lib/data/repo';
  import CloseButton from '../lib/ui/CloseButton.svelte';
  import { reversedIds } from '../lib/domain/ledger';
  import { contributedHands, currentCycle, dueDate, paidCycles, pot } from '../lib/domain/sabotay';
  import { formatMoney } from '../lib/domain/money';
  import { formatDate, haitiToday } from '../lib/domain/dates';
  import { freqLabel } from '../lib/ui/format';
  import { router } from '../lib/router.svelte';
  import Dialog from '../lib/ui/Dialog.svelte';
  import CountUp from '../lib/ui/CountUp.svelte';
  import EditInfo from '../lib/ui/EditInfo.svelte';
  import { lock } from '../lib/state/lock.svelte';
  import { feeText } from '../lib/ui/fee';
  import { payoutFee } from '../lib/domain/fees';
  import { feesEarned } from '../lib/domain/ledger';
  import type { Key } from '../lib/i18n';
  import type { Client, SabotayGroup, SabotayHand, Transaction } from '../lib/domain/types';

  let { id }: { id: string } = $props();
  const group = live<SabotayGroup | undefined>(() => auth.db!.groups.get(id), undefined, () => id);
  const hands = live(() => auth.db!.hands.where('group_id').equals(id).sortBy('position'), [] as SabotayHand[], () => id);
  const clients = live(() => auth.db!.clients.toArray(), [] as Client[]);
  const txs = live(() => auth.db!.transactions.where('group_id').equals(id).sortBy('occurred_at'), [] as Transaction[], () => id);
  const g = $derived(group.value);
  const n = $derived(hands.value.length);
  const cycle = $derived(currentCycle(hands.value, txs.value, id));
  const collected = $derived(cycle ? contributedHands(txs.value, id, cycle) : new Set<string>());
  const paid = $derived(paidCycles(txs.value, id));
  const paidCount = $derived(cycle ? cycle - 1 : n);
  const rev = $derived(reversedIds(txs.value));
  const receiver = $derived(cycle ? hands.value[cycle - 1] : undefined);
  const today = haitiToday();
  const closed = $derived(!!g && isClosed(g, today));
  const name = (cid: string) => clients.value.find((c) => c.id === cid)?.name ?? '';
  function label(h: SabotayHand) {
    const own = hands.value.filter((x) => x.client_id === h.client_id);
    return name(h.client_id) + (own.length > 1 ? ` · ${t('sb_hand')} ${own.indexOf(h) + 1}/${own.length}` : '');
  }
  const held = $derived(txs.value.reduce((a, x) => a + x.effect_cents, 0));
  const available = $derived(clients.value.filter((c) => c.status === 'active'));
  const money = (c: number) => formatMoney(c, g?.currency ?? 'HTG', locale());

  let ask = $state<{ title: string; body: string; run: () => Promise<void> } | null>(null);
  let addOpen = $state(false), pick = $state(''), count = $state('1'), position = $state(''), err = $state(''), busy = $state(false);
  let editOpen = $state(false);
  const fees = $derived(feesEarned(txs.value));
  async function guarded(fn: () => Promise<Transaction | void>, pin = false) {
    if (pin && !(await lock.confirm())) return false;
    busy = true; err = '';
    try { const tx = await fn(); if (tx) ui.receiptRef = tx.client_ref ?? tx.id; return true; } catch (x) { err = errText(x); ui.say(err); return false; } finally { busy = false; }
  }
  function collect(h: SabotayHand) {
    if (!g || !cycle) return;
    ask = { title: t('sb_confirm_collect'), body: `${label(h)} · ${t('sb_round')} ${cycle} · ${money(g.amount_cents)}`, run: async () => { await guarded(() => recordContribution(ctx(), id, h.id)); } };
  }
  function payPot() {
    if (!g || !receiver) return;
    if (collected.size < n) { ui.say(t('e_contributions_missing')); return; }
    const fee = payoutFee(g, pot(g, n), g.amount_cents);
    ask = { title: t('sb_pay_pot'), body: `${label(receiver)} · ${t('sb_round')} ${cycle} · ${money(pot(g, n))}` + (fee ? ` · ${t('fee_short')}: ${money(fee)} · ${t('r_net_paid')}: ${money(pot(g, n) - fee)}` : ''), run: async () => { await guarded(() => recordPayout(ctx(), id), true); } };
  }
  function undo(tx: Transaction) {
    ask = { title: t('tk_undo'), body: `${name(tx.client_id)} · ${t(`tx_${tx.type}` as Key)} · ${money(Math.abs(tx.effect_cents))}`, run: async () => { await guarded(() => reverseTransaction(ctx(), tx.id), true); } };
  }
  async function move(h: SabotayHand, dir: -1 | 1) { try { await moveHand(ctx(), id, h.id, dir); } catch (x) { ui.say(errText(x)); } }
  async function closeIt() { if (await guarded(async () => { await closeGroup(ctx(), id); }, true)) ui.celebrate('sabotay_closed', id, g?.name ?? ''); }
  async function confirmAsk() { const a = ask; ask = null; if (a) await a.run(); }
  async function submitAdd(e: SubmitEvent) {
    e.preventDefault();
    if (!pick) return;
    if (await guarded(() => addHands(ctx(), id, pick, Number(count), position.trim() ? Number(position) : undefined))) { addOpen = false; pick = ''; count = '1'; position = ''; }
  }
</script>

{#if !g}
  <div class="empty">{t('e_not_found')}</div>
{:else}
  <div style="display:flex;justify-content:space-between;align-items:center"><button class="link" onclick={() => router.go('/sabotay')}>‹ {t('back')}</button>{#if !closed}<button class="btn sm" onclick={() => (editOpen = true)}><Icon name="edit" size={16} /> {t('edit')}</button>{/if}</div>
  <section class="hero-card" style="margin-top:6px">
    <b>{g.name}{#if closed}<span class="badge off">{t('closed')}</span>{/if}<span class="badge">{freqLabel(g.frequency, g.frequency_days)}</span></b>
    <div class="lbl">{t('sb_pot')}</div><div class="big"><CountUp value={pot(g, n)} currency={g.currency} /></div>
    <div class="lbl" style="margin:8px 0 0">{t('sb_organizer')}: {auth.workspace?.business_name} · {money(g.amount_cents)} / {t('sb_hand').toLowerCase()} · {n} {t('sb_hands').toLowerCase()} · {t('fee_short')}: {feeText(g, g.currency, 'sb')}{#if fees}&nbsp;·&nbsp;{t('fee_earned')}: {money(fees)}{/if}{#if g.end_date}&nbsp;·&nbsp;{t('tk_end').split(' (')[0]}: {formatDate(g.end_date)}{/if}</div>
  </section>
  {#if closed && g.end_date}<div class="banner warn" style="margin-top:12px">{t('closed_banner', { d: formatDate(g.end_date) })}</div>{/if}
  {#if g.rules}<div class="card" style="padding:14px;margin-top:12px"><b>{t('tk_rules').split(' (')[0]}</b><RulesView text={g.rules} /></div>{/if}

  {#if n && cycle && receiver}
    {@const due = dueDate(g, cycle)}
    <div class="card" style="padding:14px;margin-top:12px">
      <div style="display:flex;justify-content:space-between;gap:10px"><div><b>{t('sb_round')} {cycle}/{n}</b>
        <div class="muted">{t('sb_receives')}: <b>{label(receiver)}</b> · {t('sb_due')}: {formatDate(due)}{#if due < today && collected.size < n}<span class="tag">{t('tk_late')}</span>{/if}</div></div><b>{money(pot(g, n))}</b></div>
      <div class="pbar"><i style="width:{Math.round((collected.size / n) * 100)}%"></i></div>
      <div class="muted" style="margin-top:8px">{t('sb_collected')}: {collected.size}/{n} · {t('sb_outstanding')}: {money((n - collected.size) * g.amount_cents)}</div>
      <div class="bar"><button class="btn primary" disabled={busy} onclick={payPot}>{t('sb_pay_pot')}</button></div>
    </div>
  {:else if n}<div class="banner" style="margin-top:12px;color:var(--ok)">{t('sb_done')}</div>{/if}

  <div style="display:flex;justify-content:space-between;align-items:center;margin-top:18px"><h2 style="margin:0">{t('sb_order')}</h2>{#if !closed}<button class="btn primary sm" onclick={() => { err = ''; addOpen = true; }}>+ {t('sb_add_hands')}</button>{/if}</div>
  {#if n}
    {#each hands.value as h, i (h.id)}
      <div class="card" style="padding:12px 14px;margin-top:10px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
          <div style="min-width:0"><b>{i + 1}. {label(h)}</b>
            <div class="muted">{#if paid.has(h.position)}✓ {t('sb_received')}{:else if cycle === h.position}{t('sb_receives')}{:else}&nbsp;{/if}</div></div>
          <div style="display:flex;gap:6px;align-items:center">
            {#if cycle && i >= paidCount && !closed}
              {#if collected.has(h.id)}<span class="badge">{t('sb_paid')}</span>{:else}<button class="btn primary sm" disabled={busy} onclick={() => collect(h)}>{t('sb_collect')} {money(g.amount_cents)}</button>{/if}
            {/if}
            {#if i >= paidCount && !closed}
              <button class="btn sm" aria-label={t('sb_up')} disabled={i <= paidCount} onclick={() => move(h, -1)}>↑</button>
              <button class="btn sm" aria-label={t('sb_down')} disabled={i === n - 1} onclick={() => move(h, 1)}>↓</button>
            {/if}
          </div>
        </div>
      </div>
    {/each}
  {:else}<div class="empty">{t('sb_no_hands')}</div>{/if}

  <h2>{t('transactions')} · {money(held)}</h2>
  {#if txs.value.length}
    <div class="list">
      {#each [...txs.value].reverse() as tx (tx.id)}
        <div class="row">
          <div class="ic" class:o={tx.type === 'payout'} class:r={tx.type === 'reversal'}>{tx.effect_cents < 0 ? '↑' : '↓'}</div>
          <div class="mid"><b>{name(tx.client_id)}</b><span>{t(`tx_${tx.type}` as Key)} · {t('sb_round')} {tx.cycle} · {formatDate(haitiToday(Date.parse(tx.occurred_at)))}{#if tx.sync === 'pending'}<span class="tag">{t('pending')}</span>{:else if tx.sync === 'failed'}<span class="tag" style="color:var(--err)">{t('failed')}</span>{/if}
            <br /><button class="link" onclick={() => (ui.receiptRef = tx.client_ref ?? tx.id)}>{t('receipt')}</button>{#if !closed && tx.type !== 'reversal' && !rev.has(tx.id) && tx.sync !== 'failed'}&nbsp;·&nbsp;<button class="link" onclick={() => undo(tx)}>{t('tk_undo')}</button>{/if}</span></div>
          <div class="amt" class:pos={tx.effect_cents > 0}>{tx.effect_cents < 0 ? '−' : '+'}{money(Math.abs(tx.effect_cents))}</div>
        </div>
      {/each}
    </div>
  {:else}<div class="empty">{t('no_tx')}</div>{/if}
  {#if !closed}<CloseButton label={t('close_sb')} disabled={busy} onconfirm={closeIt} />{/if}
{/if}

{#if g && !closed}<EditInfo open={editOpen} kind="sb" item={g} onclose={() => (editOpen = false)} />{/if}
<Dialog open={!!ask} title={ask?.title} onclose={() => (ask = null)}>
  <p class="muted">{ask?.body}</p>
  <div class="bar"><button class="btn" onclick={() => (ask = null)}>{t('cancel')}</button><button class="btn primary" onclick={confirmAsk}>{t('confirm')}</button></div>
</Dialog>
<Dialog open={addOpen} title={t('sb_add_hands')} onclose={() => (addOpen = false)}>
  <form onsubmit={submitAdd} novalidate>
    <label class="field"><span>{t('tk_pick')}</span><select bind:value={pick}><option value="" disabled>{t('tk_pick')}</option>{#each available as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
    <div class="row2"><label class="field"><span>{t('sb_hand_count')}</span><input inputmode="numeric" bind:value={count} maxlength="2" /></label><label class="field"><span>{t('sb_position')}</span><input inputmode="numeric" bind:value={position} maxlength="3" /></label></div>
    <div class="err" role="alert">{err}</div>
    <div class="bar"><button class="btn" type="button" onclick={() => (addOpen = false)}>{t('cancel')}</button><button class="btn primary" disabled={!pick || busy}>{t('add')}</button></div>
  </form>
</Dialog>
