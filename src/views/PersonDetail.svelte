<script lang="ts">
  import { auth } from '../lib/state/auth.svelte';
  import { live } from '../lib/data/live.svelte';
  import { t, ui, locale } from '../lib/state/ui.svelte';
  import { router } from '../lib/router.svelte';
  import { person360, txModule } from '../lib/domain/person';
  import { MODULES, hasModule } from '../lib/domain/modules';
  import { formatMoney } from '../lib/domain/money';
  import { formatDate, haitiToday } from '../lib/domain/dates';
  import { feeText } from '../lib/ui/fee';
  import Icon from '../lib/ui/Icon.svelte';
  import ModuleIcon from '../lib/ui/ModuleIcon.svelte';
  import ParticipantLink from '../lib/ui/ParticipantLink.svelte';
  import type { Client, Currency, ModuleCode, SabotayGroup, SabotayHand, SolFund, SolMember, SolRequest, TikaneMember, TikaneSession, Transaction } from '../lib/domain/types';
  import type { Installment, Loan, LoanPenalty } from '../lib/domain/loans';
  import type { SavAccount } from '../lib/domain/savings';
  import type { Key } from '../lib/i18n';
  import { eraseClient } from '../lib/data/erase';
  import { ctx } from '../lib/state/ctx';
  import { errText } from '../lib/state/ui.svelte';

  /** 360° file of one person: every service they use with the business (Ti Kanè, Sabotay, Kès, loans, Epay, goals),
   *  the credit history indicator and one history for all of it. Same ledger as every other screen. */
  let { id }: { id: string } = $props();
  const db = () => auth.db!;
  const client = live<Client | undefined>(() => db().clients.get(id), undefined, () => id);
  const sessions = live(() => db().sessions.toArray(), [] as TikaneSession[]);
  const members = live(() => db().members.where('client_id').equals(id).toArray(), [] as TikaneMember[], () => id);
  const groups = live(() => db().groups.toArray(), [] as SabotayGroup[]);
  const hands = live(() => db().hands.toArray(), [] as SabotayHand[]);
  const txs = live(() => db().transactions.toArray(), [] as Transaction[]);
  const funds = live(() => db().funds.toArray(), [] as SolFund[]);
  const solMembers = live(() => db().solMembers.where('client_id').equals(id).toArray(), [] as SolMember[], () => id);
  const solRequests = live(() => db().solRequests.toArray(), [] as SolRequest[]);
  const loans = live(() => db().loans.toArray(), [] as Loan[]);
  const installments = live(() => db().installments.toArray(), [] as Installment[]);
  const penalties = live(() => db().penalties.toArray(), [] as LoanPenalty[]);
  const savAccounts = live(() => db().savAccounts.where('client_id').equals(id).toArray(), [] as SavAccount[], () => id);
  const today = haitiToday();

  // the client asked to be removed: two presses (open, then confirm), owner or manager, online
  const canErase = $derived(auth.role === 'owner' || auth.role === 'manager');
  let eraseStep = $state<0 | 1>(0), erasing = $state(false), eraseErr = $state('');
  async function erase() {
    if (eraseStep === 0) { eraseStep = 1; eraseErr = ''; return; }
    erasing = true; eraseErr = '';
    try { await eraseClient(ctx(), id); eraseStep = 0; ui.say(t('er_done')); router.go('/people'); }
    catch (x) { eraseErr = errText(x); }
    finally { erasing = false; }
  }

  const p = $derived(person360({ clientId: id, sessions: sessions.value, members: members.value, groups: groups.value, hands: hands.value, txs: txs.value,
    funds: funds.value, solMembers: solMembers.value, solRequests: solRequests.value, loans: loans.value, installments: installments.value,
    penalties: penalties.value, savAccounts: savAccounts.value, today }));
  const ws = $derived(auth.workspace);
  /** a section shows when the business runs the service, or when the person still has an account in it */
  const sections = $derived(MODULES.map((x) => x.code).filter((m) => hasModule(ws, m) || p.used.includes(m)));
  const curs = $derived((['HTG', 'USD'] as Currency[]).filter((c) => { const x = p.totals360[c]; return c === 'HTG' || x.held || x.owed || x.sbIn || x.sbOut || x.kesIn || x.kesAid; }));
  const m = (c: number, cur: Currency) => formatMoney(c, cur, locale());
  const name = (k: ModuleCode) => t(`mod_${k}` as Key);

  // ---- one history for every service, with a filter
  let filter = $state<ModuleCode | 'all'>('all');
  const tagged = $derived(p.history.map((x) => ({ x, mod: txModule(x, savAccounts.value) })));
  const histMods = $derived(MODULES.map((x) => x.code).filter((k) => tagged.some((h) => h.mod === k)));
  const shown = $derived(filter === 'all' ? tagged : tagged.filter((h) => h.mod === filter));
  function account(x: Transaction): string {
    if (x.session_id) return sessions.value.find((s) => s.id === x.session_id)?.name ?? '';
    if (x.group_id) return `${groups.value.find((g) => g.id === x.group_id)?.name ?? ''} · ${t('sb_round')} ${x.cycle ?? ''}`;
    if (x.fund_id) return funds.value.find((f) => f.id === x.fund_id)?.name ?? '';
    if (x.loan_id) return t('mod_kredi');
    if (x.sav_account_id) { const a = savAccounts.value.find((s) => s.id === x.sav_account_id); return a ? (a.kind === 'goal' ? a.goal_name || a.account_no : a.account_no) : ''; }
    return '';
  }
  const loanSt = (s: string) => t(`kr_st_${s}` as Key);
  let shareFor = $state<Client | null>(null);
</script>

{#if !client.value}
  <div class="empty">{t('e_not_found')}</div>
{:else}
  {@const c = client.value}
  <button class="link" onclick={() => router.go('/people')}>‹ {t('back')}</button>

  <!-- identity + what the person has / owes, per currency -->
  <section class="hero-card p3-hero" style="margin-top:6px">
    <div class="p3-id">
      <div class="p3-av" aria-hidden="true">{c.name.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</div>
      <div style="min-width:0">
        <span class="p3-k">{t('p3_title')}</span>
        <div class="big p3-name">{c.name}</div>
        <div class="lbl" style="margin:2px 0 0">{[c.phone, c.address].filter(Boolean).join(' · ')}{#if c.status === 'suspended'} · {t('status_suspended')}{/if}</div>
      </div>
    </div>
    {#if p.used.length}
      <div class="p3-mods" aria-label={t('p3_services')}>
        {#each p.used as k (k)}<span><ModuleIcon code={k} size={14} />{name(k)}</span>{/each}
      </div>
    {/if}
    {#each curs as cur (cur)}
      {@const x = p.totals360[cur]}
      <div class="p3-sum">
        <div><span>{t('p3_held')} · {cur}</span><b>{m(x.held, cur)}</b></div>
        {#if x.owed || hasModule(ws, 'kredi')}<div class="owe"><span>{t('p3_owed')}</span><b>{m(x.owed, cur)}</b></div>{/if}
        {#if x.sbIn || x.sbOut}<div><span>{t('p3_sb')}</span><b>{m(x.sbIn, cur)} / {m(x.sbOut, cur)}</b></div>{/if}
        {#if x.kesIn || x.kesAid}<div><span>{t('p3_kes')}</span><b>{m(x.kesIn, cur)} / {m(x.kesAid, cur)}</b></div>{/if}
      </div>
    {/each}
  </section>

  <div class="bar">
    <a class="btn" href={`#/reports/${c.id}`}><Icon name="download" size={16} /> {t('pd_statement')}</a>
    <button class="btn primary" onclick={() => (shareFor = c)}><Icon name="link" size={16} /> {t('pl_title')}</button>
  </div>

  <!-- credit history indicator -->
  {#if sections.includes('kredi') || p.credit.loans}
    {@const cr = p.credit}
    <section class="card p3-credit lv-{cr.level}" aria-labelledby="p3-cr">
      <div class="p3-ch">
        <h2 id="p3-cr">{t('p3_credit')}</h2>
        <span class="p3-lv">{t(`p3_lv_${cr.level}` as Key)}</span>
      </div>
      {#if cr.loans}
        <div class="p3-meter" aria-hidden="true"><i style:width={`${cr.installmentsDue ? Math.round((cr.onTime / cr.installmentsDue) * 100) : 100}%`}></i></div>
        <p>{t('p3_credit_line', { on: cr.onTime, due: cr.installmentsDue, paid: cr.paidOff, active: cr.active })}</p>
        {#if cr.currentDaysLate}<p class="warn">{t('p3_credit_late', { n: cr.currentDaysLate })}</p>{/if}
        {#if cr.writtenOff}<p class="warn">{t('p3_credit_wo', { n: cr.writtenOff })}</p>{/if}
      {/if}
      {#if p.guarantees}<p>{t('p3_guarantor', { n: p.guarantees })}</p>{/if}
      <small>{t('p3_credit_note')}</small>
    </section>
  {/if}

  {#if !p.used.length}<div class="empty">{t('p3_none')}</div>{/if}

  {#each sections as k (k)}
    <h2 class="p3-h"><ModuleIcon code={k} size={18} />{name(k)}</h2>

    {#if k === 'tikane'}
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

    {:else if k === 'sabotay'}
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

    {:else if k === 'solidarite'}
      {#if p.kes.length}
        <div class="list">
          {#each p.kes as a (a.member.id)}
            <a class="row" href={`#/kes/${a.fund.id}`} style="text-decoration:none;color:inherit">
              <div class="ic"><ModuleIcon code="solidarite" size={16} /></div>
              <div class="mid"><b>{a.fund.name}{#if a.member.status === 'left'}<span class="badge off">{t('sol_left')}</span>{/if}</b>
                <span>{t('p3_kes_line', { n: a.contributions, amount: m(a.contributed, a.fund.currency) })} · {#if a.late}<span class="tag">{t('sol_late', { n: a.late })}</span>{:else}{t('sol_uptodate')}{/if}</span>
                {#if a.aid || a.open}<span>{#if a.aid}{t('p3_aid')}: <b class="inl">{m(a.aid, a.fund.currency)}</b>{/if}{#if a.aid && a.open} · {/if}{#if a.open}{t('p3_open_req', { n: a.open })}{/if}</span>{/if}</div>
              <div class="amt">{m(a.contributed, a.fund.currency)}</div>
            </a>
          {/each}
        </div>
      {:else}<div class="empty">{t('p3_no_kes')}</div>{/if}

    {:else if k === 'kredi'}
      {#if p.loans.length}
        <div class="list">
          {#each p.loans as l (l.loan.id)}
            {@const st = l.state}
            <a class="row" href={`#/kredi/${l.loan.id}`} style="text-decoration:none;color:inherit">
              <div class="ic" class:r={st.daysLate > 0 && l.loan.status === 'active'}><ModuleIcon code="kredi" size={16} /></div>
              <div class="mid"><b>{m(l.loan.principal_cents, l.loan.currency)}{#if l.loan.purpose} · {l.loan.purpose}{/if}</b>
                <span>{loanSt(l.loan.status)} · {t('kr_paid_n', { n: st.paidInstallments, total: l.loan.installments })}{#if l.loan.status === 'active'} · {#if st.daysLate}<span class="tag">{t('kr_late_days', { n: st.daysLate })}</span>{:else}{t('kr_on_time')}{/if}{/if}</span>
                {#if l.loan.status === 'active' && st.next}<span>{t('kr_next')}: {formatDate(st.next.due_date)}</span>{/if}
                <div class="pbar"><i style="width:{st.total ? Math.round((st.paid / st.total) * 100) : 0}%"></i></div></div>
              <div class="amt"><small class="sub">{t('kr_remaining')}</small>{m(Math.max(0, st.remaining), l.loan.currency)}</div>
            </a>
          {/each}
        </div>
      {:else}<div class="empty">{t('p3_no_kredi')}</div>{/if}

    {:else if k === 'epay'}
      {#if p.epay.length}
        <div class="list">
          {#each p.epay as a (a.account.id)}
            <a class="row" href={`#/epay/${a.account.id}`} style="text-decoration:none;color:inherit">
              <div class="ic"><ModuleIcon code="epay" size={16} /></div>
              <div class="mid"><b>{a.account.account_no}{#if a.account.status === 'closed'}<span class="badge off">{t('ep_closed')}</span>{/if}</b>
                <span>{a.account.rate_bp ? t('ep_rate_info', { rate: (a.account.rate_bp / 100).toLocaleString(locale()), min: m(a.account.min_interest_cents, a.account.currency) }) : t('ep_no_interest')}</span></div>
              <div class="amt"><small class="sub">{t('ep_balance')}</small>{m(a.balance, a.account.currency)}</div>
            </a>
          {/each}
        </div>
      {:else}<div class="empty">{t('p3_no_epay')}</div>{/if}

    {:else if k === 'ekonomi'}
      {#if p.goals.length}
        <div class="list">
          {#each p.goals as g (g.account.id)}
            <a class="row" href={`#/ekonomi/${g.account.id}`} style="text-decoration:none;color:inherit">
              <div class="ic"><ModuleIcon code="ekonomi" size={16} /></div>
              <div class="mid"><b>{g.account.goal_name || g.account.account_no}{#if g.account.status === 'closed'}<span class="badge off">{t('ep_closed')}</span>{:else if g.progress.reached}<span class="badge">{t('ek_reached')}</span>{/if}</b>
                <span>{g.progress.pct} % · {m(g.progress.target, g.account.currency)}{#if g.account.target_date} · {formatDate(g.account.target_date)}{/if}{#if g.progress.onTrack === false && g.account.status === 'active'}<span class="tag">{t('ek_behind_n')}</span>{/if}</span>
                <div class="pbar"><i style="width:{g.progress.pct}%"></i></div></div>
              <div class="amt">{m(g.balance, g.account.currency)}</div>
            </a>
          {/each}
        </div>
      {:else}<div class="empty">{t('p3_no_ekonomi')}</div>{/if}
    {/if}
  {/each}

  <!-- one history, every service -->
  <h2 class="p3-h">{t('pt_history')} ({shown.length})</h2>
  {#if histMods.length > 1}
    <div class="p3-fil" role="group" aria-label={t('pt_history')}>
      <button type="button" aria-pressed={filter === 'all'} onclick={() => (filter = 'all')}>{t('p3_all')}</button>
      {#each histMods as k (k)}<button type="button" aria-pressed={filter === k} onclick={() => (filter = k)}><ModuleIcon code={k} size={14} />{name(k)}</button>{/each}
    </div>
  {/if}
  {#if shown.length}
    <div class="list">
      {#each shown.slice(0, 80) as h (h.x.id)}
        {@const x = h.x}
        <button class="row" onclick={() => (ui.receiptRef = x.client_ref ?? x.id)}>
          <div class="ic" class:o={x.effect_cents < 0} class:r={x.type === 'reversal'}>{x.effect_cents < 0 ? '↑' : '↓'}</div>
          <div class="mid"><b>{t(`tx_${x.type}` as Key)} · {account(x)}</b>
            <span>{#if h.mod}{name(h.mod)} · {/if}{formatDate(haitiToday(Date.parse(x.occurred_at)))} · {x.receipt_no}{#if p.reversed.has(x.id)}<span class="tag">{t('rp_reversed')}</span>{/if}</span></div>
          <div class="amt" class:pos={x.effect_cents > 0}>{x.effect_cents < 0 ? '−' : '+'}{m(x.type === 'deposit' ? x.amount_cents : Math.abs(x.effect_cents || x.amount_cents), x.currency)}</div>
        </button>
      {/each}
    </div>
  {:else}<div class="empty">{t('no_tx')}</div>{/if}

  {#if canErase && !c.erased_at}
    <section class="card p3-danger" aria-labelledby="er-h">
      <h2 class="p3-h" id="er-h">{t('er_title')}</h2>
      <p class="muted">{t('er_help')}</p>
      {#if eraseStep === 1}
        <div class="banner warn" role="alert"><b>{t('er_sure', { name: c.name })}</b><br />{t('er_what')}</div>
        <div class="p3-er-row">
          <button type="button" class="btn" disabled={erasing} onclick={() => { eraseStep = 0; eraseErr = ''; }}>{t('cancel')}</button>
          <button type="button" class="btn danger" disabled={erasing || !ui.online} onclick={erase}>{erasing ? t('loading') : t('er_confirm')}</button>
        </div>
      {:else}
        <button type="button" class="btn danger-ghost" disabled={!ui.online} onclick={erase}>{t('er_btn')}</button>
      {/if}
      {#if !ui.online}<small class="muted">{t('needs_online')}</small>{/if}
      {#if eraseErr}<div class="err" role="alert">{eraseErr}</div>{/if}
    </section>
  {:else if c.erased_at}<div class="banner" style="margin-top:18px">{t('er_erased', { d: formatDate(haitiToday(Date.parse(c.erased_at))) })}</div>{/if}
{/if}

<ParticipantLink client={shareFor} onclose={() => (shareFor = null)} />

<style>
  .p3-danger{margin-top:26px;border:1px solid color-mix(in srgb, var(--danger, #c0392b) 45%, transparent);display:flex;flex-direction:column;gap:10px}
  .p3-danger .p3-h{margin:0;color:var(--danger, #c0392b)}
  .p3-er-row{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}
  .btn.danger{background:var(--danger, #c0392b);color:#fff;border-color:transparent}
  .btn.danger-ghost{color:var(--danger, #c0392b);border-color:color-mix(in srgb, var(--danger, #c0392b) 50%, transparent);align-self:flex-start}
  .p3-id{display:flex;gap:14px;align-items:center}
  .p3-av{flex:none;width:54px;height:54px;border-radius:18px;display:grid;place-items:center;font-weight:800;font-size:19px;background:rgba(255,255,255,.12);color:#f2c94c;box-shadow:inset 0 0 0 1px rgba(255,255,255,.14)}
  .p3-k{display:block;font-size:11.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#f2c94c}
  .p3-name{font-size:clamp(22px,6vw,30px)!important;line-height:1.15}
  .p3-mods{display:flex;flex-wrap:wrap;gap:6px;margin-top:14px}
  .p3-mods span{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:700;padding:5px 10px;border-radius:999px;background:rgba(255,255,255,.1);color:#e6f0ea}
  .p3-sum{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-top:14px}
  .p3-sum>div{padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.07)}
  .p3-sum span{display:block;font-size:12px;color:#c9d6ec}
  .p3-sum b{display:block;font-size:18px;color:#fff;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
  .p3-sum .owe b{color:#ffd9a8}
  .p3-credit{margin:14px 0 4px;padding:16px 18px;border-left:5px solid var(--line)}
  .p3-credit.lv-good{border-left-color:var(--ok)} .p3-credit.lv-watch{border-left-color:#e0a100} .p3-credit.lv-risk{border-left-color:var(--err)}
  .p3-ch{display:flex;justify-content:space-between;align-items:center;gap:10px}
  .p3-ch h2{margin:0;font-size:17px}
  .p3-lv{font-size:13px;font-weight:800;padding:5px 12px;border-radius:999px;background:var(--line)}
  .lv-good .p3-lv{background:var(--sage);color:var(--forest)} .lv-watch .p3-lv{background:#f6e7b8;color:#7a5200} .lv-risk .p3-lv{background:#f8d7d3;color:#8a1c12}
  .p3-meter{height:8px;border-radius:999px;background:var(--line);overflow:hidden;margin:12px 0 8px}
  .p3-meter i{display:block;height:100%;border-radius:inherit;background:var(--ok);transition:width .6s var(--ease-enter,ease)}
  .lv-watch .p3-meter i{background:#e0a100} .lv-risk .p3-meter i{background:var(--err)}
  .p3-credit p{margin:4px 0;font-size:14px}
  .p3-credit p.warn{color:var(--err);font-weight:700}
  .p3-credit small{display:block;margin-top:8px;color:var(--mute);font-size:12.5px}
  .p3-h{display:flex;align-items:center;gap:8px}
  .p3-fil{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 10px}
  .p3-fil button{display:inline-flex;align-items:center;gap:5px;border:1px solid var(--line);background:var(--card);color:inherit;border-radius:999px;font:inherit;font-weight:700;font-size:12.5px;padding:7px 13px;cursor:pointer;touch-action:manipulation;transition:background .2s,border-color .2s}
  .p3-fil button[aria-pressed='true']{background:var(--forest,#16407c);border-color:var(--forest,#16407c);color:#fff}
  .amt .sub{display:block;font-size:11px;font-weight:600;color:var(--mute);text-align:right}
  .mid .inl{display:inline;font-size:inherit}
</style>
