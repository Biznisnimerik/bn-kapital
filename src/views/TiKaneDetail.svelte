<script lang="ts">
  import RulesView from '../lib/ui/RulesView.svelte';
  import Icon from '../lib/ui/Icon.svelte';
  import { auth } from '../lib/state/auth.svelte';
  import { live } from '../lib/data/live.svelte';
  import { t, ui, errText, locale } from '../lib/state/ui.svelte';
  import { ctx } from '../lib/state/ctx';
  import { addMember, closeSession, isClosed, recordDeposit, recordWithdrawal, reverseTransaction } from '../lib/data/repo';
  import CloseButton from '../lib/ui/CloseButton.svelte';
  import { activeDeposits, balance, reversedIds } from '../lib/domain/ledger';
  import { expectedDeposit, isLate, nextDueDate } from '../lib/domain/tikane';
  import { formatMoney, parseAmountToCents } from '../lib/domain/money';
  import { formatDate, haitiToday } from '../lib/domain/dates';
  import { router } from '../lib/router.svelte';
  import Dialog from '../lib/ui/Dialog.svelte';
  import CountUp from '../lib/ui/CountUp.svelte';
  import EditInfo from '../lib/ui/EditInfo.svelte';
  import { lock } from '../lib/state/lock.svelte';
  import { feeText } from '../lib/ui/fee';
  import { memberFees, feesEarned } from '../lib/domain/ledger';
  import type { Key } from '../lib/i18n';
  import type { Client, TikaneMember, TikaneSession, Transaction } from '../lib/domain/types';

  let { id }: { id: string } = $props();
  const session = live<TikaneSession | undefined>(() => auth.db!.sessions.get(id), undefined, () => id);
  const members = live(() => auth.db!.members.where('session_id').equals(id).toArray(), [] as TikaneMember[], () => id);
  const clients = live(() => auth.db!.clients.toArray(), [] as Client[]);
  const txs = live(() => auth.db!.transactions.where('session_id').equals(id).sortBy('occurred_at'), [] as Transaction[], () => id);
  const s = $derived(session.value);
  const today = haitiToday();
  const closed = $derived(!!s && isClosed(s, today));
  const rev = $derived(reversedIds(txs.value));
  const rows = $derived.by(() => {
    if (!s) return [];
    return members.value.flatMap((m) => {
      const c = clients.value.find((x) => x.id === m.client_id); if (!c) return [];
      const made = activeDeposits(txs.value, id, c.id).length;
      return [{ c, made, fee: memberFees(txs.value, id, c.id), bal: balance(txs.value, id, c.id), late: isLate(s, made, today), due: nextDueDate(s, made), next: expectedDeposit(s, made), done: made >= s.deposits_target }];
    });
  });
  const total = $derived(txs.value.reduce((a, x) => a + x.effect_cents, 0));
  const available = $derived(clients.value.filter((c) => c.status === 'active' && !members.value.some((m) => m.client_id === c.id)));
  const name = (cid: string) => clients.value.find((c) => c.id === cid)?.name ?? '';

  let ask = $state<{ title: string; body: string; run: () => Promise<void> } | null>(null);
  let addOpen = $state(false), pick = $state(''), wd = $state<{ c: Client; bal: number } | null>(null), wdAmount = $state(''), err = $state(''), busy = $state(false);
  let editOpen = $state(false);
  const fees = $derived(feesEarned(txs.value));
  async function guarded(fn: () => Promise<Transaction | void>, pin = false) {
    if (pin && !(await lock.confirm())) return false;
    busy = true; err = '';
    try { const tx = await fn(); if (tx) ui.receiptRef = tx.client_ref ?? tx.id; return true; } catch (x) { err = errText(x); ui.say(err); return false; } finally { busy = false; }
  }
  function deposit(r: (typeof rows)[number]) {
    if (!s) return;
    ask = { title: t('tk_confirm_deposit'), body: `${r.c.name} · #${r.made + 1} · ${formatMoney(r.next, s.currency, locale())}`, run: async () => { await guarded(() => recordDeposit(ctx(), id, r.c.id)); } };
  }
  function undo(tx: Transaction) {
    ask = { title: t('tk_undo'), body: `${name(tx.client_id)} · ${t(`tx_${tx.type}` as Key)} · ${formatMoney(Math.abs(tx.effect_cents), tx.currency, locale())}`, run: async () => { await guarded(() => reverseTransaction(ctx(), tx.id), true); } };
  }
  async function closeIt() { if (await guarded(async () => { await closeSession(ctx(), id); }, true)) ui.celebrate('tikane_closed', id, s?.name ?? ''); }
  async function confirmAsk() { const a = ask; ask = null; if (a) await a.run(); }
  async function submitAdd(e: SubmitEvent) { e.preventDefault(); if (!pick) return; if (await guarded(() => addMember(ctx(), id, pick))) { addOpen = false; pick = ''; } }
  async function submitWd(e: SubmitEvent) {
    e.preventDefault(); const c = wd; const cents = parseAmountToCents(wdAmount);
    if (!c) return; if (!cents) { err = t('e_invalid_amount'); return; }
    wd = null; await guarded(() => recordWithdrawal(ctx(), id, c.c.id, cents), true);
  }
</script>

{#if !s}
  <div class="empty">{t('e_not_found')}</div>
{:else}
  <div style="display:flex;justify-content:space-between;align-items:center"><button class="link" onclick={() => router.go('/tikane')}>‹ {t('back')}</button>{#if !closed}<button class="btn sm" onclick={() => (editOpen = true)}><Icon name="edit" size={16} /> {t('edit')}</button>{/if}</div>
  <section class="hero-card" style="margin-top:6px">
    <b>{s.name}{#if closed}<span class="badge off">{t('closed')}</span>{/if}<span class="badge">{s.kind === 'fixed' ? t('tk_fixed') : t('tk_increasing')}</span></b>
    <div class="lbl">{t('tk_total')}</div><div class="big"><CountUp value={total} currency={s.currency} /></div>
    <div class="lbl" style="margin:8px 0 0">{s.kind === 'fixed' ? t('tk_fixed_d') : t('tk_inc_d')} · {s.deposits_target} {t('deposits').toLowerCase()} · {t('fee_short')}: {feeText(s, s.currency, 'tk')}{#if fees}&nbsp;·&nbsp;{t('fee_earned')}: {formatMoney(fees, s.currency, locale())}{/if}{#if s.end_date}&nbsp;·&nbsp;{t('tk_end').split(' (')[0]}: {formatDate(s.end_date)}{/if}</div>
  </section>
  {#if closed && s.end_date}<div class="banner warn" style="margin-top:12px">{t('closed_banner', { d: formatDate(s.end_date) })}</div>{/if}
  {#if s.rules}<div class="card" style="padding:14px;margin-top:12px"><b>{t('tk_rules').split(' (')[0]}</b><RulesView text={s.rules} /></div>{/if}

  <div style="display:flex;justify-content:space-between;align-items:center;margin-top:18px"><h2 style="margin:0">{t('tk_members')} ({rows.length})</h2>{#if !closed}<button class="btn primary sm" onclick={() => { err = ''; addOpen = true; }}>+ {t('tk_add_member')}</button>{/if}</div>
  {#if rows.length}
    {#each rows as r (r.c.id)}
      <div class="card" style="padding:14px;margin-top:10px">
        <div style="display:flex;justify-content:space-between;gap:10px"><div><b>{r.c.name}</b>{#if r.c.status === 'suspended'}<span class="badge off">{t('status_suspended')}</span>{/if}
          <div class="muted">{t('tk_progress', { done: r.made, total: s.deposits_target })}{#if !r.done}&nbsp;·&nbsp;{t('tk_next_due')}: {formatDate(r.due)}{#if r.late}<span class="tag">{t('tk_late')}</span>{/if}{/if}{#if r.fee}&nbsp;·&nbsp;{t('fee_short')}: {formatMoney(r.fee, s.currency, locale())}{/if}</div></div>
          <b>{formatMoney(r.bal, s.currency, locale())}</b></div>
        <div class="pbar"><i style="width:{Math.round((r.made / s.deposits_target) * 100)}%"></i></div>
        <div class="bar"><button class="btn primary sm" disabled={r.done || busy || closed} onclick={() => deposit(r)}>{r.done ? t('tk_done') : `${t('tk_deposit')} ${formatMoney(r.next, s.currency, locale())}`}</button>
          <button class="btn sm" disabled={busy} onclick={() => { err = ''; wdAmount = ''; wd = { c: r.c, bal: r.bal }; }}>{t('tk_withdraw')}</button></div>
      </div>
    {/each}
  {:else}<div class="empty">{t('tk_no_members')}</div>{/if}

  <h2>{t('transactions')}</h2>
  {#if txs.value.length}
    <div class="list">
      {#each [...txs.value].reverse() as tx (tx.id)}
        <div class="row">
          <div class="ic" class:o={tx.type === 'withdrawal'} class:r={tx.type === 'reversal'}>{tx.effect_cents < 0 ? '↑' : '↓'}</div>
          <div class="mid"><b>{name(tx.client_id)}</b><span>{t(`tx_${tx.type}` as Key)} · {formatDate(haitiToday(Date.parse(tx.occurred_at)))}{#if tx.sync === 'pending'}<span class="tag">{t('pending')}</span>{:else if tx.sync === 'failed'}<span class="tag" style="color:var(--err)">{t('failed')}</span>{/if}
            <br /><button class="link" onclick={() => (ui.receiptRef = tx.client_ref ?? tx.id)}>{t('receipt')}</button>{#if !closed && tx.type !== 'reversal' && !rev.has(tx.id) && tx.sync !== 'failed'}&nbsp;·&nbsp;<button class="link" onclick={() => undo(tx)}>{t('tk_undo')}</button>{/if}</span></div>
          <div class="amt" class:pos={tx.effect_cents > 0}>{tx.effect_cents < 0 ? '−' : '+'}{formatMoney(Math.abs(tx.effect_cents), tx.currency, locale())}</div>
        </div>
      {/each}
    </div>
  {:else}<div class="empty">{t('no_tx')}</div>{/if}
  {#if !closed}<CloseButton label={t('close_tk')} disabled={busy} onconfirm={closeIt} />{/if}
{/if}

{#if s && !closed}<EditInfo open={editOpen} kind="tk" item={s} onclose={() => (editOpen = false)} />{/if}
<Dialog open={!!ask} title={ask?.title} onclose={() => (ask = null)}>
  <p class="muted">{ask?.body}</p>
  <div class="bar"><button class="btn" onclick={() => (ask = null)}>{t('cancel')}</button><button class="btn primary" onclick={confirmAsk}>{t('confirm')}</button></div>
</Dialog>
<Dialog open={addOpen} title={t('tk_add_member')} onclose={() => (addOpen = false)}>
  <form onsubmit={submitAdd}>
    {#if available.length}
      <label class="field"><span>{t('tk_pick')}</span><select bind:value={pick}><option value="" disabled>{t('tk_pick')}</option>{#each available as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
    {:else}<p class="muted">{t('tk_no_available')}</p>{/if}
    <div class="err" role="alert">{err}</div>
    <div class="bar"><button class="btn" type="button" onclick={() => (addOpen = false)}>{t('cancel')}</button><button class="btn primary" disabled={!pick || busy}>{t('add')}</button></div>
  </form>
</Dialog>
<Dialog open={!!wd} title={t('tk_withdraw')} onclose={() => (wd = null)}>
  <form onsubmit={submitWd} novalidate>
    <p class="muted">{wd?.c.name} · {s ? formatMoney(wd?.bal ?? 0, s.currency, locale()) : ''}</p>
    <label class="field"><span>{t('tk_amount')}</span><input inputmode="decimal" bind:value={wdAmount} maxlength="12" /></label>
    <div class="err" role="alert">{err}</div>
    <div class="bar"><button class="btn" type="button" onclick={() => (wd = null)}>{t('cancel')}</button><button class="btn primary" disabled={busy}>{t('confirm')}</button></div>
  </form>
</Dialog>
