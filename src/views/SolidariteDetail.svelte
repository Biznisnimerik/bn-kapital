<script lang="ts">
  import RulesView from '../lib/ui/RulesView.svelte';
  import Icon from '../lib/ui/Icon.svelte';
  import { auth } from '../lib/state/auth.svelte';
  import { live } from '../lib/data/live.svelte';
  import { t, ui, errText, locale } from '../lib/state/ui.svelte';
  import { ctx } from '../lib/state/ctx';
  import { supabase } from '../lib/supabase';
  import { isClosed, reverseTransaction } from '../lib/data/repo';
  import { addSolMember, cancelRequest, contribute, payRequest, proofUrl, setSolMember, submitRequest, verifyRequest, vote } from '../lib/data/solidarity';
  import { compressImage } from '../lib/ui/image';
  import { arrears, eligibleFrom, fundBalance, isCommittee, memberContributions, solReport, tally, voters, COMMITTEE_ROLES } from '../lib/domain/solidarity';
  import { reversedIds } from '../lib/domain/ledger';
  import { formatMoney, parseAmountToCents } from '../lib/domain/money';
  import { formatDate, haitiToday, isValidDate } from '../lib/domain/dates';
  import { freqLabel } from '../lib/ui/format';
  import { router } from '../lib/router.svelte';
  import Dialog from '../lib/ui/Dialog.svelte';
  import CountUp from '../lib/ui/CountUp.svelte';
  import { lock } from '../lib/state/lock.svelte';
  import type { Key } from '../lib/i18n';
  import type { Client, SolEvent, SolFund, SolMember, SolRequest, SolRole, SolVote, Transaction } from '../lib/domain/types';

  let { id }: { id: string } = $props();
  const fund = live<SolFund | undefined>(() => auth.db!.funds.get(id), undefined, () => id);
  const members = live(() => auth.db!.solMembers.where('fund_id').equals(id).toArray(), [] as SolMember[], () => id);
  const requests = live(() => auth.db!.solRequests.where('fund_id').equals(id).toArray(), [] as SolRequest[], () => id);
  const votes = live(() => auth.db!.solVotes.toArray(), [] as SolVote[]);
  const clients = live(() => auth.db!.clients.toArray(), [] as Client[]);
  const txs = live(() => auth.db!.transactions.where('fund_id').equals(id).sortBy('occurred_at'), [] as Transaction[], () => id);
  const f = $derived(fund.value);
  const today = haitiToday();
  const closed = $derived(!!f && isClosed(f, today));
  const balance = $derived(fundBalance(txs.value, id));
  const rev = $derived(reversedIds(txs.value));
  const active = $derived(members.value.filter((m) => m.status === 'active'));
  const committee = $derived(members.value.filter(isCommittee));
  const name = (cid: string) => clients.value.find((c) => c.id === cid)?.name ?? '';
  const money = (c: number) => formatMoney(c, f?.currency ?? 'HTG', locale());
  const ROLES: SolRole[] = ['member', ...COMMITTEE_ROLES];
  /** committee first (president, treasurer, secretary, controller), then members; people who left at the end */
  const roleOrder = (r: SolRole) => (r === 'member' ? 9 : COMMITTEE_ROLES.indexOf(r as (typeof COMMITTEE_ROLES)[number]));
  const sortedMembers = $derived([...members.value].sort((a, b) => (a.status === b.status ? 0 : a.status === 'active' ? -1 : 1) || roleOrder(a.role) - roleOrder(b.role) || name(a.client_id).localeCompare(name(b.client_id))));
  const openReqs = $derived(requests.value.filter((r) => ['submitted', 'verified', 'approved'].includes(r.status)).sort((a, b) => a.created_at.localeCompare(b.created_at)));
  const doneReqs = $derived(requests.value.filter((r) => !['submitted', 'verified', 'approved'].includes(r.status)).sort((a, b) => b.created_at.localeCompare(a.created_at)));

  let tab = $state<'members' | 'requests' | 'tx' | 'report'>('members');
  let busy = $state(false), err = $state('');
  let ask = $state<{ title: string; body: string; run: () => Promise<void> } | null>(null);
  async function guarded(fn: () => Promise<Transaction | unknown>, pin = false): Promise<boolean> {
    if (pin && !(await lock.confirm())) return false;
    busy = true; err = '';
    try { const r = await fn(); const tx = r as Transaction | undefined; if (tx && typeof tx === 'object' && 'receipt_no' in tx) ui.receiptRef = tx.client_ref ?? tx.id; return true; }
    catch (x) { err = errText(x); ui.say(err); return false; } finally { busy = false; }
  }
  async function confirmAsk() { const a = ask; ask = null; if (a) await a.run(); }

  // ---- members
  let addOpen = $state(false), pick = $state(''), pickRole = $state<SolRole>('member');
  const available = $derived(clients.value.filter((c) => c.status === 'active' && !members.value.some((m) => m.client_id === c.id)));
  async function submitAdd(e: SubmitEvent) {
    e.preventDefault(); if (!pick) return;
    if (await guarded(() => addSolMember(ctx(), id, pick, pickRole))) { addOpen = false; pick = ''; pickRole = 'member'; }
  }
  function pay(m: SolMember) {
    if (!f) return;
    ask = { title: t('sol_pay_contrib'), body: `${name(m.client_id)} · ${money(f.contribution_cents)}`, run: async () => { await guarded(() => contribute(ctx(), id, m.id)); } };
  }
  async function setRole(m: SolMember, role: SolRole) { await guarded(() => setSolMember(ctx(), m.id, { role })); }
  async function setStatus(m: SolMember, status: SolMember['status']) { await guarded(() => setSolMember(ctx(), m.id, { status })); }

  // ---- requests
  let reqOpen = $state(false), rq = $state({ member: '', event: '' as SolEvent | '', date: today, description: '', amount: '', proof: '' });
  let photo = $state<Blob | null>(null), photoPreview = $state(''), photoBusy = $state(false);
  function clearPhoto() { if (photoPreview) URL.revokeObjectURL(photoPreview); photo = null; photoPreview = ''; }
  $effect(() => () => { if (photoPreview) URL.revokeObjectURL(photoPreview); });
  async function pickPhoto(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0]; if (!file) return;
    photoBusy = true; err = '';
    try { const b = await compressImage(file); clearPhoto(); photo = b; photoPreview = URL.createObjectURL(b); } catch { err = t('bl_e_photo'); } finally { photoBusy = false; }
  }
  async function seePhoto(path: string) { try { window.open(await proofUrl(supabase, path), '_blank', 'noopener'); } catch (x) { ui.say(errText(x)); } }
  function newRequest() { err = ''; clearPhoto(); rq = { member: '', event: f?.events[0] ?? '', date: today, description: '', amount: '', proof: '' }; reqOpen = true; }
  async function submitReq(e: SubmitEvent) {
    e.preventDefault(); err = '';
    const amount = parseAmountToCents(rq.amount);
    if (!rq.member || !rq.event) { err = t('e_invalid_input'); return; }
    if (!isValidDate(rq.date)) { err = t('e_date'); return; }
    if (!amount) { err = t('e_invalid_amount'); return; }
    if (await guarded(() => submitRequest(ctx(), supabase, { memberId: rq.member, event: rq.event as SolEvent, eventDate: rq.date, description: rq.description, amount, proofNote: rq.proof, photo }))) { reqOpen = false; clearPhoto(); tab = 'requests'; }
  }
  let step = $state<{ kind: 'verify' | 'cancel' | 'vote'; req: SolRequest } | null>(null), note = $state('');
  function openStep(kind: 'verify' | 'cancel' | 'vote', req: SolRequest) { err = ''; note = ''; step = { kind, req }; }
  async function doVerify() { if (step && (await guarded(() => verifyRequest(ctx(), supabase, step!.req.id, note)))) step = null; }
  async function doCancel() { if (step && (await guarded(() => cancelRequest(ctx(), supabase, step!.req.id, note)))) step = null; }
  async function doVote(m: SolMember, approve: boolean) {
    if (!step) return;
    const r = step.req;
    if (await guarded(() => vote(ctx(), supabase, r.id, m.id, approve, note))) {
      note = '';
      const now = await auth.db!.solRequests.get(r.id);
      if (now && now.status !== 'verified') step = null; else if (now) step = { kind: 'vote', req: now };
    }
  }
  function payAid(r: SolRequest) {
    const amt = r.amount_approved_cents ?? r.amount_requested_cents;
    if (balance < amt) { ui.say(t('sol_balance_low')); return; }
    ask = { title: t('sol_pay'), body: t('sol_pay_confirm', { amount: money(amt), name: name(r.client_id) }),
      run: async () => { if (await guarded(() => payRequest(ctx(), supabase, r.id), true)) ui.say(t('sol_paid_ok')); } };
  }
  function undo(tx: Transaction) {
    ask = { title: t('tk_undo'), body: `${name(tx.client_id)} · ${t(`tx_${tx.type}` as Key)} · ${money(Math.abs(tx.effect_cents))}`, run: async () => { await guarded(() => reverseTransaction(ctx(), tx.id), true); } };
  }
  const memberOf = (r: SolRequest) => members.value.find((m) => m.id === r.member_id);

  // ---- report (default: this month)
  let from = $state(today.slice(0, 8) + '01'), to = $state(today);
  const report = $derived(f && isValidDate(from) && isValidDate(to) && from <= to ? solReport(f, txs.value, requests.value, from, to) : null);
  const STATUSES: SolRequest['status'][] = ['submitted', 'verified', 'approved', 'paid', 'rejected', 'cancelled'];

  // ---- export the report (Excel / PDF): same numbers as the screen, period [from, to], every transaction of the fund
  let exporting = $state(false);
  const inPeriod = (x: Transaction) => { const d = haitiToday(Date.parse(x.occurred_at)); return d >= from && d <= to; };
  const fileBase = $derived(`kes-${(f?.name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${from}_${to}`);
  async function exportXlsx() {
    if (!f || !report) return;
    exporting = true;
    try {
      const { buildXlsx } = await import('../lib/export/xlsx');
      const { deliver } = await import('../lib/export/download');
      const sheets = [
        { name: t('sol_report'), columns: [t('sol_report'), t('tk_amount')], rows: [[t('sol_rep_opening'), { m: report.opening }], [t('sol_rep_in'), { m: report.contributions }], [t('sol_rep_rev'), { m: report.reversals }], [t('sol_rep_out'), { m: report.aid }], [t('sol_rep_closing'), { m: report.closing }]] },
        { name: t('sol_members'), columns: [t('r_person'), t('sol_role'), t('sol_paid_n', { n: '' }).trim(), t('sol_uptodate')], rows: sortedMembers.map((m) => [name(m.client_id), t(`role_${m.role}` as Key), memberContributions(txs.value, id, m.client_id).length, m.status === 'left' ? t('sol_left') : arrears(f!, m, txs.value, today) ? t('sol_late', { n: arrears(f!, m, txs.value, today) }) : t('sol_uptodate')]) },
        { name: t('sol_requests'), columns: [t('r_date'), t('r_person'), t('sol_event'), t('sol_amount_req'), t('sol_approved_amount'), t('sol_report')], rows: [...requests.value].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((r) => [formatDate(r.created_at.slice(0, 10)), name(r.client_id), t(`ev_${r.event}` as Key), { m: r.amount_requested_cents }, r.amount_approved_cents ? { m: r.amount_approved_cents } : null, t(`st_${r.status}` as Key)]) },
        { name: t('transactions'), columns: [t('r_date'), t('r_no'), t('r_person'), t('rp_type'), t('tk_amount'), t('r_balance')], widths: [12, 22, 26, 18, 14, 14],
          rows: txs.value.filter(inPeriod).map((x) => [formatDate(haitiToday(Date.parse(x.occurred_at))), x.receipt_no, name(x.client_id), t(`tx_${x.type}` as Key), { m: x.effect_cents }, x.balance_after_cents != null ? { m: x.balance_after_cents } : null]) }
      ];
      if ((await deliver(buildXlsx(sheets), `${fileBase}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')) === 'downloaded') ui.say(t('rp_saved'));
    } catch (x) { ui.say((x as Error).message === 'open_in_browser' ? t('dl_open_browser') : t('e_generic')); } finally { exporting = false; }
  }
  async function exportPdf() {
    if (!f || !report) return;
    exporting = true;
    try {
      const { buildPdf } = await import('../lib/export/pdf');
      const { deliver } = await import('../lib/export/download');
      const blob = await buildPdf({ logoPath: auth.workspace?.logo_path, business: auth.workspace?.business_name ?? '', title: `${t('sol_report')} · ${f.name}`, subtitle: `${formatDate(from)} → ${formatDate(to)}`,
        kpis: [[t('sol_rep_opening'), money(report.opening)], [t('sol_rep_in'), money(report.contributions)], [t('sol_rep_out'), money(report.aid)], [t('sol_rep_closing'), money(report.closing)]],
        footer: `${t('rp_generated')} ${formatDate(today)} · ${t('sol_rep_check')} · Biznis Nimerik Kapital`,
        sections: [
          ...(report.byEvent.length ? [{ heading: t('sol_rep_by_event'), columns: [t('sol_event'), '#', t('tk_amount')], right: [1, 2], rows: report.byEvent.map((e) => [t(`ev_${e.event}` as Key), String(e.count), money(e.amount)]) }] : []),
          { heading: t('sol_members'), columns: [t('r_person'), t('sol_role'), '#', t('sol_uptodate')], right: [2],
            rows: sortedMembers.map((m) => [name(m.client_id), t(`role_${m.role}` as Key), String(memberContributions(txs.value, id, m.client_id).length), m.status === 'left' ? t('sol_left') : arrears(f!, m, txs.value, today) ? t('sol_late', { n: arrears(f!, m, txs.value, today) }) : t('sol_uptodate')]) },
          { heading: t('transactions'), columns: [t('r_date'), t('r_no'), t('r_person'), t('rp_type'), t('tk_amount')], right: [4],
            rows: txs.value.filter(inPeriod).map((x) => [formatDate(haitiToday(Date.parse(x.occurred_at))), x.receipt_no, name(x.client_id), t(`tx_${x.type}` as Key), (x.effect_cents < 0 ? '-' : '+') + money(Math.abs(x.effect_cents))]) }
        ] });
      if ((await deliver(blob, `${fileBase}.pdf`, 'application/pdf')) === 'downloaded') ui.say(t('rp_saved'));
    } catch (x) { ui.say((x as Error).message === 'open_in_browser' ? t('dl_open_browser') : t('e_generic')); } finally { exporting = false; }
  }
</script>

{#if !f}
  <div class="empty">{t('e_not_found')}</div>
{:else}
  <button class="link" onclick={() => router.go('/kes')}>‹ {t('back')}</button>
  <section class="hero-card" style="margin-top:6px">
    <b>{f.name}{#if closed}<span class="badge off">{t('closed')}</span>{/if}<span class="badge">{freqLabel(f.frequency, f.frequency_days)}</span></b>
    <div class="lbl">{t('sol_balance')}</div><div class="big"><CountUp value={balance} currency={f.currency} /></div>
    <div class="mini">
      <div><span>{t('sol_contrib')}</span><b>{money(f.contribution_cents)}</b></div>
      <div><span>{t('sol_members')}</span><b>{active.length}</b></div>
      <div><span>{t('sol_committee')}</span><b>{committee.length}</b></div>
      <div><span>{t('sol_approvals')}</span><b>{f.approvals_required}</b></div>
    </div>
  </section>
  {#if closed && f.end_date}<div class="banner warn" style="margin-top:12px">{t('closed_banner', { d: formatDate(f.end_date) })}</div>{/if}
  <div class="card facts">
    <span><b>{t('sol_events')}:</b> {f.events.map((e) => t(`ev_${e}` as Key)).join(' · ')}</span>
    <span><b>{t('sol_waiting')}:</b> {f.waiting_days}{#if f.max_aid_cents}&nbsp;·&nbsp;<b>{t('sol_max_aid').split(' (')[0]}:</b> {money(f.max_aid_cents)}{/if}</span>
    {#if f.rules}<RulesView text={f.rules} />{/if}
  </div>

  <div class="tabs" role="group" aria-label={f.name}>
    {#each [['members', 'sol_members', active.length], ['requests', 'sol_requests', openReqs.length], ['tx', 'transactions', 0], ['report', 'sol_report', 0]] as [k, key, n] (k)}
      <button type="button" aria-pressed={tab === k} onclick={() => (tab = k as typeof tab)}>{t(key as Key)}{#if n}<i>{n}</i>{/if}</button>
    {/each}
  </div>

  {#if tab === 'members'}
    <div class="head"><p class="muted small">{t('sol_committee_note')}</p>{#if !closed}<button class="btn primary sm" onclick={() => { err = ''; addOpen = true; }}>+ {t('sol_add_member')}</button>{/if}</div>
    {#if sortedMembers.length}
      <div class="list">
        {#each sortedMembers as m (m.id)}
          {@const late = arrears(f, m, txs.value, today)}
          {@const n = memberContributions(txs.value, id, m.client_id).length}
          {@const elig = eligibleFrom(f, m)}
          <div class="row mrow" class:left={m.status === 'left'}>
            <div class="mid"><b>{name(m.client_id)}{#if m.role !== 'member'}<span class="badge">{t(`role_${m.role}` as Key)}</span>{/if}</b>
              <span>{t('sol_paid_n', { n })} · {#if m.status === 'left'}{t('sol_left')}{:else if late}<em class="late">{t('sol_late', { n: late })}</em>{:else}<em class="ok">{t('sol_uptodate')}</em>{/if}{#if elig > today && m.status === 'active'} · {t('sol_eligible_on', { d: formatDate(elig) })}{/if}</span>
              {#if !closed}<span class="acts">
                <select aria-label={t('sol_role')} value={m.role} disabled={busy} onchange={(e) => setRole(m, (e.currentTarget as HTMLSelectElement).value as SolRole)}>{#each ROLES as r (r)}<option value={r}>{t(`role_${r}` as Key)}</option>{/each}</select>
                {#if m.status === 'active'}<button class="link" onclick={() => setStatus(m, 'left')}>{t('sol_mark_left')}</button>{:else}<button class="link" onclick={() => setStatus(m, 'active')}>{t('sol_reactivate')}</button>{/if}
              </span>{/if}</div>
            {#if !closed && m.status === 'active'}<button class="btn primary sm" disabled={busy} onclick={() => pay(m)}>{t('sol_pay_contrib')} {money(f.contribution_cents)}</button>{/if}
          </div>
        {/each}
      </div>
    {:else}<div class="empty">{t('sol_no_members')}</div>{/if}

  {:else if tab === 'requests'}
    <div class="head"><p class="muted small">{t('sol_intro').split('. ').slice(-1)[0]}</p>{#if !closed}<button class="btn primary sm" disabled={!ui.online} onclick={newRequest}>+ {t('sol_new_request')}</button>{/if}</div>
    {#if !ui.online}<div class="banner warn">{t('sol_online_only')}</div>{/if}
    {#if openReqs.length || doneReqs.length}
      {#each [...openReqs, ...doneReqs] as r (r.id)}
        {@const v = tally(r, votes.value)}
        <div class="card req" class:dim={r.status === 'rejected' || r.status === 'cancelled'}>
          <div class="rtop"><div style="min-width:0"><b>{name(r.client_id)}</b> · {t(`ev_${r.event}` as Key)}
            <div class="muted small">{formatDate(r.event_date)} · {r.description}</div></div>
            <div class="ramt"><b>{money(r.amount_approved_cents ?? r.amount_requested_cents)}</b><span class="st st-{r.status}">{t(`st_${r.status}` as Key)}</span></div></div>
          <ol class="flow">
            {#each ['submitted', 'verified', 'approved', 'paid'] as s, i (s)}
              {@const reached = ['submitted', 'verified', 'approved', 'paid'].indexOf(r.status) >= i}
              <li class:on={reached}>{t(`sol_step_${i + 1}` as Key)}</li>
            {/each}
          </ol>
          {#if r.proof_note || r.proof_path}<div class="small"><b>{t('sol_proof_note').split(' (')[0]}:</b> {r.proof_note ?? ''}{#if r.proof_path}&nbsp;<button class="link" disabled={!ui.online} onclick={() => seePhoto(r.proof_path!)}>{t('sol_see_photo')}</button>{/if}</div>{/if}
          {#if r.verify_note}<div class="small"><b>{t('sol_verify')}:</b> {r.verify_note}</div>{/if}
          {#if r.status === 'verified' || v.yes + v.no > 0}<div class="small">{t('sol_tally', { yes: v.yes, no: v.no, need: f.approvals_required })}</div>{/if}
          {#if r.decision_note}<div class="small"><b>{t('sol_reason')}:</b> {r.decision_note}</div>{/if}
          <div class="bar">
            {#if r.status === 'submitted'}<button class="btn sm" disabled={busy || !ui.online} onclick={() => openStep('cancel', r)}>{t('sol_cancel')}</button><button class="btn primary sm" disabled={busy || !ui.online} onclick={() => openStep('verify', r)}><Icon name="check" size={15} /> {t('sol_verify')}</button>
            {:else if r.status === 'verified'}<button class="btn sm" disabled={busy || !ui.online} onclick={() => openStep('cancel', r)}>{t('sol_cancel')}</button><button class="btn primary sm" disabled={busy || !ui.online} onclick={() => openStep('vote', r)}>{t('sol_vote')}</button>
            {:else if r.status === 'approved'}<button class="btn primary sm" disabled={busy || !ui.online} onclick={() => payAid(r)}>{t('sol_pay')} {money(r.amount_approved_cents ?? 0)}</button>
            {:else if r.status === 'paid' && r.paid_tx_id}<button class="link" onclick={() => (ui.receiptRef = r.paid_tx_id)}>{t('receipt')}</button>{/if}
          </div>
        </div>
      {/each}
    {:else}<div class="empty">{t('sol_no_requests')}</div>{/if}

  {:else if tab === 'tx'}
    {#if txs.value.length}
      <div class="list">
        {#each [...txs.value].reverse() as tx (tx.id)}
          <div class="row">
            <div class="ic" class:o={tx.type === 'sol_aid'} class:r={tx.type === 'reversal'}>{tx.effect_cents < 0 ? '↑' : '↓'}</div>
            <div class="mid"><b>{name(tx.client_id)}</b><span>{t(`tx_${tx.type}` as Key)} · {formatDate(haitiToday(Date.parse(tx.occurred_at)))}{#if tx.sync === 'pending'}<span class="tag">{t('pending')}</span>{:else if tx.sync === 'failed'}<span class="tag" style="color:var(--err)">{t('failed')}</span>{/if}
              <br /><button class="link" onclick={() => (ui.receiptRef = tx.client_ref ?? tx.id)}>{t('receipt')}</button>{#if !closed && tx.type === 'sol_in' && !rev.has(tx.id) && tx.sync === 'synced'}&nbsp;·&nbsp;<button class="link" onclick={() => undo(tx)}>{t('tk_undo')}</button>{/if}</span></div>
            <div class="amt" class:pos={tx.effect_cents > 0}>{tx.effect_cents < 0 ? '−' : '+'}{money(Math.abs(tx.effect_cents))}</div>
          </div>
        {/each}
      </div>
    {:else}<div class="empty">{t('no_tx')}</div>{/if}

  {:else}
    <div class="row2" style="margin-top:6px"><label class="field"><span>{t('sol_rep_from')}</span><input type="date" bind:value={from} /></label><label class="field"><span>{t('sol_rep_to')}</span><input type="date" bind:value={to} /></label></div>
    {#if report}
      <div class="card rep">
        <div><span>{t('sol_rep_opening')}</span><b>{money(report.opening)}</b></div>
        <div class="in"><span>+ {t('sol_rep_in')}</span><b>{money(report.contributions)}</b></div>
        {#if report.reversals}<div><span>{t('sol_rep_rev')}</span><b>{money(report.reversals)}</b></div>{/if}
        <div class="out"><span>− {t('sol_rep_out')}</span><b>{money(report.aid)}</b></div>
        <div class="tot"><span>= {t('sol_rep_closing')}</span><b>{money(report.closing)}</b></div>
        <p class="muted small" style="margin:8px 0 0"><Icon name="check" size={14} /> {t('sol_rep_check')}</p>
      </div>
      <div class="bar"><button class="btn" disabled={exporting} onclick={exportXlsx}><Icon name="download" size={16} /> Excel</button><button class="btn primary" disabled={exporting} onclick={exportPdf}><Icon name="download" size={16} /> PDF</button></div>
      {#if report.byEvent.length}
        <h2>{t('sol_rep_by_event')}</h2>
        <div class="list">{#each report.byEvent as e (e.event)}<div class="row"><div class="mid"><b>{t(`ev_${e.event}` as Key)}</b><span>{e.count}×</span></div><div class="amt">{money(e.amount)}</div></div>{/each}</div>
      {/if}
      <h2>{t('sol_rep_requests')}</h2>
      <div class="chipsrow">{#each STATUSES as s (s)}<span class="st st-{s}">{t(`st_${s}` as Key)}: {report.requests[s]}</span>{/each}</div>
    {:else}<div class="err">{t('e_date')}</div>{/if}
  {/if}
{/if}

<Dialog open={!!ask} title={ask?.title} onclose={() => (ask = null)}>
  <p class="muted">{ask?.body}</p>
  <div class="bar"><button class="btn" onclick={() => (ask = null)}>{t('cancel')}</button><button class="btn primary" onclick={confirmAsk}>{t('confirm')}</button></div>
</Dialog>

<Dialog open={addOpen} title={t('sol_add_member')} onclose={() => (addOpen = false)}>
  <form onsubmit={submitAdd} novalidate>
    <label class="field"><span>{t('tk_pick')}</span><select bind:value={pick}><option value="" disabled>{t('tk_pick')}</option>{#each available as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
    <label class="field"><span>{t('sol_role')}</span><select bind:value={pickRole}>{#each ROLES as r (r)}<option value={r}>{t(`role_${r}` as Key)}</option>{/each}</select></label>
    <div class="err" role="alert">{err}</div>
    <div class="bar"><button class="btn" type="button" onclick={() => (addOpen = false)}>{t('cancel')}</button><button class="btn primary" disabled={!pick || busy}>{t('add')}</button></div>
  </form>
</Dialog>

<Dialog open={reqOpen} title={t('sol_new_request')} onclose={() => (reqOpen = false)}>
  <form onsubmit={submitReq} novalidate>
    <label class="field"><span>{t('sol_who')}</span><select bind:value={rq.member}><option value="" disabled>{t('tk_pick')}</option>{#each active as m (m.id)}<option value={m.id}>{name(m.client_id)}</option>{/each}</select></label>
    <div class="row2">
      <label class="field"><span>{t('sol_event')}</span><select bind:value={rq.event}>{#each f?.events ?? [] as e (e)}<option value={e}>{t(`ev_${e}` as Key)}</option>{/each}</select></label>
      <label class="field"><span>{t('sol_event_date')}</span><input type="date" bind:value={rq.date} max={today} /></label>
    </div>
    <label class="field"><span>{t('sol_description')}</span><textarea bind:value={rq.description} maxlength="500" rows="2"></textarea></label>
    <label class="field"><span>{t('sol_amount_req')}{#if f?.max_aid_cents}&nbsp;(max {money(f.max_aid_cents)}){/if}</span><input inputmode="decimal" bind:value={rq.amount} maxlength="12" /></label>
    <label class="field"><span>{t('sol_proof_note')}</span><input bind:value={rq.proof} maxlength="300" placeholder={t('sol_proof_ph')} /></label>
    <div class="field"><span>{t('sol_photo')}</span>
      <label class="proof" class:has={!!photoPreview}>
        <input type="file" accept="image/*" onchange={pickPhoto} disabled={busy} />
        {#if photoPreview}<img src={photoPreview} alt={t('sol_photo')} /><span class="muted">{t('bl_proof_change')}</span>
        {:else}<Icon name="download" size={22} /><span>{photoBusy ? t('loading') : t('sol_photo_help')}</span>{/if}
      </label>
    </div>
    <div class="err" role="alert">{err}</div>
    <div class="bar"><button class="btn" type="button" onclick={() => (reqOpen = false)}>{t('cancel')}</button><button class="btn primary" disabled={busy || photoBusy}>{t('save')}</button></div>
  </form>
</Dialog>

<Dialog open={!!step} title={step?.kind === 'verify' ? t('sol_verify') : step?.kind === 'cancel' ? t('sol_cancel') : t('sol_vote')} onclose={() => (step = null)}>
  {#if step}
    {@const r = step.req}
    <p class="muted">{name(r.client_id)} · {t(`ev_${r.event}` as Key)} · {money(r.amount_requested_cents)}</p>
    {#if step.kind === 'vote'}
      {@const v = tally(r, votes.value)}
      <p class="small"><b>{t('sol_tally', { yes: v.yes, no: v.no, need: f?.approvals_required ?? 0 })}</b></p>
      <label class="field"><span>{t('sol_vote_note')}</span><input bind:value={note} maxlength="200" /></label>
      {#each voters(r, members.value, votes.value) as m (m.id)}
        <div class="vrow"><span><b>{name(m.client_id)}</b><small>{t(`role_${m.role}` as Key)}</small></span>
          <button class="btn sm no" disabled={busy} onclick={() => doVote(m, false)}>{t('sol_no')}</button>
          <button class="btn primary sm" disabled={busy} onclick={() => doVote(m, true)}>{t('sol_yes')}</button></div>
      {:else}<p class="muted">{t('sol_no_voters')}</p>{/each}
      <div class="err" role="alert">{err}</div>
    {:else}
      <label class="field"><span>{step.kind === 'verify' ? t('sol_verify_note') : t('sol_reason')}</span><textarea bind:value={note} maxlength="300" rows="3" placeholder={step.kind === 'verify' ? t('sol_proof_ph') : ''}></textarea></label>
      <div class="err" role="alert">{err}</div>
      <div class="bar"><button class="btn" onclick={() => (step = null)}>{t('back')}</button>
        <button class="btn primary" disabled={busy || note.trim().length < 3} onclick={step.kind === 'verify' ? doVerify : doCancel}>{t('confirm')}</button></div>
    {/if}
  {/if}
</Dialog>

<style>
  .facts{padding:12px 14px;margin-top:12px;display:flex;flex-direction:column;gap:6px;font-size:14.5px;line-height:1.5}
  .tabs{display:flex;gap:4px;margin:16px 0 10px;padding:4px;border-radius:16px;background:var(--line);overflow-x:auto}
  .tabs button{flex:1 0 auto;border:0;background:transparent;color:inherit;font:inherit;font-weight:700;font-size:14.5px;padding:10px 12px;border-radius:12px;cursor:pointer;min-height:44px;display:inline-flex;align-items:center;justify-content:center;gap:6px}
  .tabs button[aria-pressed=true]{background:var(--card);box-shadow:var(--shadow-1)}
  .tabs i{font-style:normal;font-size:12px;font-weight:800;background:var(--forest);color:#fff;border-radius:999px;padding:1px 7px}
  .head{display:flex;justify-content:space-between;align-items:flex-start;gap:8px 12px;margin-bottom:10px;flex-wrap:wrap}
  .head p{flex:1 1 220px;margin:0}
  .head .btn{white-space:nowrap}
  .small{font-size:14px;line-height:1.5}
  .mrow{align-items:flex-start}.mrow.left{opacity:.55}
  .mrow .mid{min-width:0}
  .mrow .mid b{white-space:normal;overflow:visible;line-height:1.35}   /* a full name, never cut, on a money record */
  .late{color:var(--err);font-style:normal;font-weight:700}.ok{color:var(--ok);font-style:normal;font-weight:700}
  .acts{display:flex!important;align-items:center;gap:10px;margin-top:6px;flex-wrap:wrap}
  .acts select{width:auto!important;min-width:130px;min-height:38px;padding:4px 30px 4px 10px;border-radius:10px;font-size:13px;margin:0}
  .req{padding:14px;margin-top:10px}.req.dim{opacity:.7}
  .rtop{display:flex;justify-content:space-between;gap:10px}
  .ramt{display:flex;flex-direction:column;align-items:flex-end;gap:4px;white-space:nowrap}
  .ramt b{font-size:18px;font-variant-numeric:tabular-nums}
  .flow{display:flex;gap:4px;list-style:none;padding:0;margin:10px 0 8px}
  .flow li{flex:1;font-size:12px;line-height:1.3;font-weight:700;text-align:center;padding-top:7px;border-top:4px solid var(--line);color:var(--mute)}
  .flow li.on{border-color:var(--ok);color:inherit}
  .st{display:inline-block;font-size:12.5px;font-weight:700;padding:4px 10px;border-radius:999px;background:var(--line)}
  .st-approved,.st-verified{background:var(--sage);color:var(--forest)}
  .st-paid{background:var(--ok);color:#fff}
  .st-rejected,.st-cancelled{color:var(--err)}
  .st-submitted{background:color-mix(in srgb,var(--warn) 22%,transparent)}
  .rep{padding:16px;display:flex;flex-direction:column;gap:10px;font-size:16px;font-variant-numeric:tabular-nums}
  .rep>div{display:flex;justify-content:space-between;gap:12px}
  .rep .in b{color:var(--ok)}.rep .out b{color:var(--err)}
  .rep .tot{border-top:2px solid var(--line);padding-top:10px;font-size:19px}
  .chipsrow{display:flex;flex-wrap:wrap;gap:6px}
  .vrow{display:grid;grid-template-columns:1fr auto auto;align-items:center;gap:8px;padding:10px 0;border-bottom:1px solid var(--line)}
  .vrow span{display:flex;flex-direction:column;font-size:15px}.vrow small{color:var(--mute);font-size:13px}
  .vrow .no{color:var(--err)}
</style>
