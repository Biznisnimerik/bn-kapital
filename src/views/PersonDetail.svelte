<script lang="ts">
  import { auth } from '../lib/state/auth.svelte';
  import { live } from '../lib/data/live.svelte';
  import { t, ui, locale } from '../lib/state/ui.svelte';
  import { router } from '../lib/router.svelte';
  import { personAccounts } from '../lib/domain/person';
  import { formatMoney } from '../lib/domain/money';
  import { formatDate, haitiToday } from '../lib/domain/dates';
  import { feeText } from '../lib/ui/fee';
  import Icon from '../lib/ui/Icon.svelte';
  import ParticipantLink from '../lib/ui/ParticipantLink.svelte';
  import type { Client, Currency, SabotayGroup, SabotayHand, TikaneMember, TikaneSession, Transaction } from '../lib/domain/types';
  import type { Key } from '../lib/i18n';

  /** One person, every account: Ti Kane and Sabotay side by side, from the same ledger. */
  let { id }: { id: string } = $props();
  const client = live<Client | undefined>(() => auth.db!.clients.get(id), undefined, () => id);
  const sessions = live(() => auth.db!.sessions.toArray(), [] as TikaneSession[]);
  const members = live(() => auth.db!.members.where('client_id').equals(id).toArray(), [] as TikaneMember[], () => id);
  const groups = live(() => auth.db!.groups.toArray(), [] as SabotayGroup[]);
  const hands = live(() => auth.db!.hands.toArray(), [] as SabotayHand[]);
  const txs = live(() => auth.db!.transactions.toArray(), [] as Transaction[]);
  const today = haitiToday();
  const p = $derived(personAccounts({ clientId: id, sessions: sessions.value, members: members.value, groups: groups.value, hands: hands.value, txs: txs.value, today }));
  const curs = $derived((['HTG', 'USD'] as Currency[]).filter((c) => { const x = p.totals[c]; return x.saved || x.tkFees || x.contributed || x.received || c === 'HTG'; }));
  const m = (c: number, cur: Currency) => formatMoney(c, cur, locale());
  const account = (x: Transaction) => x.session_id ? sessions.value.find((s) => s.id === x.session_id)?.name ?? '' : `${groups.value.find((g) => g.id === x.group_id)?.name ?? ''} · ${t('sb_round')} ${x.cycle ?? ''}`;
  let shareFor = $state<Client | null>(null);
</script>

{#if !client.value}
  <div class="empty">{t('e_not_found')}</div>
{:else}
  {@const c = client.value}
  <button class="link" onclick={() => router.go('/people')}>‹ {t('back')}</button>
  <section class="hero-card" style="margin-top:6px">
    <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">
      <div style="min-width:0"><div class="big" style="font-size:clamp(22px,6vw,30px)">{c.name}</div>
        <div class="lbl" style="margin:4px 0 0">{[c.phone, c.address].filter(Boolean).join(' · ')}{#if c.status === 'suspended'} · {t('status_suspended')}{/if}</div></div>
      <span class="badge">{p.tikane.length} Ti Kanè · {p.sabotay.length} Sabotay</span>
    </div>
    {#each curs as cur (cur)}
      <div class="mini">
        <div><span>{t('pd_saved')} {cur}</span><b>{m(p.totals[cur].saved, cur)}</b></div>
        <div><span>{t('pd_contributed')}</span><b>{m(p.totals[cur].contributed, cur)}</b></div>
        <div><span>{t('pd_received')}</span><b>{m(p.totals[cur].received, cur)}</b></div>
        <div><span>{t('fee_short')}</span><b>{m(p.totals[cur].tkFees, cur)}</b></div>
      </div>
    {/each}
  </section>

  <div class="bar">
    <a class="btn" href={`#/reports/${c.id}`}><Icon name="download" size={16} /> {t('pd_statement')}</a>
    <button class="btn primary" onclick={() => (shareFor = c)}><Icon name="link" size={16} /> {t('pl_title')}</button>
  </div>

  <h2>Ti Kanè ({p.tikane.length})</h2>
  {#if p.tikane.length}
    <div class="list">
      {#each p.tikane as a (a.session.id)}
        <a class="row" href={`#/tikane/${a.session.id}`} style="text-decoration:none;color:inherit">
          <div class="ic"><Icon name="check" size={16} /></div>
          <div class="mid"><b>{a.session.name}</b>
            <span>{t('tk_progress', { done: a.done, total: a.target })} · {a.complete ? t('tk_done') : `${t('tk_next_due')} ${formatDate(a.nextDue ?? '')}`}{#if a.late}<span class="tag">{t('tk_late')}</span>{/if}</span>
            <span>{t('fee_short')}: {feeText(a.session, a.session.currency, 'tk')}{#if a.fees} ({m(a.fees, a.session.currency)}){/if}</span>
            <div class="pbar"><i style="width:{Math.round((a.done / a.target) * 100)}%"></i></div></div>
          <div class="amt">{m(a.balance, a.session.currency)}</div>
        </a>
      {/each}
    </div>
  {:else}<div class="empty">{t('pd_no_tk')}</div>{/if}

  <h2>Sabotay ({p.sabotay.length})</h2>
  {#if p.sabotay.length}
    <div class="list">
      {#each p.sabotay as s (s.group.id)}
        <a class="row" href={`#/sabotay/${s.group.id}`} style="text-decoration:none;color:inherit;align-items:flex-start">
          <div class="ic o"><Icon name="star" size={16} /></div>
          <div class="mid"><b>{s.group.name}</b>
            <span>{s.round ? `${t('sb_round')} ${s.round}/${s.totalHands}` : t('sb_done')} · {s.hands.length} {t('sb_hands').toLowerCase()}{#if s.owedThisRound} · <span class="tag">{t('pd_owes', { amount: m(s.owedThisRound, s.group.currency) })}</span>{/if}</span>
            <div class="chips-row" style="margin-top:6px">
              {#each s.hands as h (h.hand.id)}<span class="pill-pos" class:done={h.received}>#{h.position} · {h.received ? t('sb_received') : h.receivesNow ? t('sb_receives') : formatDate(h.date)}{#if !h.received} · {m(h.netPayout, s.group.currency)}{/if}</span>{/each}
            </div></div>
          <div class="amt">{m(s.contributed, s.group.currency)}</div>
        </a>
      {/each}
    </div>
  {:else}<div class="empty">{t('pd_no_sb')}</div>{/if}

  <h2>{t('pt_history')} ({p.history.length})</h2>
  {#if p.history.length}
    <div class="list">
      {#each p.history.slice(0, 60) as x (x.id)}
        <button class="row" onclick={() => (ui.receiptRef = x.client_ref ?? x.id)}>
          <div class="ic" class:o={x.type === 'withdrawal' || x.type === 'payout'} class:r={x.type === 'reversal'}>{x.effect_cents < 0 ? '↑' : '↓'}</div>
          <div class="mid"><b>{t(`tx_${x.type}` as Key)} · {account(x)}</b><span>{formatDate(haitiToday(Date.parse(x.occurred_at)))} · {x.receipt_no}{#if p.reversed.has(x.id)}<span class="tag">{t('rp_reversed')}</span>{/if}</span></div>
          <div class="amt" class:pos={x.effect_cents > 0}>{x.effect_cents < 0 ? '−' : '+'}{m(x.type === 'deposit' ? x.amount_cents : Math.abs(x.effect_cents), x.currency)}</div>
        </button>
      {/each}
    </div>
  {:else}<div class="empty">{t('no_tx')}</div>{/if}
{/if}

<ParticipantLink client={shareFor} onclose={() => (shareFor = null)} />
