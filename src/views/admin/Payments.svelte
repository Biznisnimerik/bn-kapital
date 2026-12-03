<script lang="ts">
  import { untrack } from 'svelte';
  import { supabase } from '../../lib/supabase';
  import { ui } from '../../lib/state/ui.svelte';
  import { a, type AKey } from './i18n';
  import AIcon from './AIcon.svelte';
  import { rpc, errMsg, htg, date, dateTime, rel, exportCsv, adminData } from './lib.svelte';

  type Pay = { id: string; workspace_id: string; business_name: string; owner_email: string | null; plan: string; months: number; amount_htg: number; method: string; currency?: 'HTG' | 'USD'; amount_usd_cents?: number | null; usd_rate?: number | null;
    sender_phone: string; transaction_ref: string; proof_path: string; status: 'pending' | 'approved' | 'rejected'; admin_note: string | null; created_at: string;
    reviewed_at: string | null; reviewer_email: string | null };
  let status = $state<'pending' | 'approved' | 'rejected' | 'all'>('pending'), rows = $state<Pay[]>([]), loading = $state(true), err = $state(''), busy = $state(false);

  async function load() {
    loading = true; err = '';
    try { rows = await rpc<Pay[]>('admin_payments', { p_status: status, p_limit: 300 }); } catch (e) { err = errMsg(e); rows = []; } finally { loading = false; }
  }
  $effect(() => { void status; untrack(() => void load()); });

  // review dialog
  let cur = $state<Pay | null>(null), url = $state(''), imgErr = $state(false), rejecting = $state(false), reason = $state(''), dlg = $state<HTMLDialogElement>();
  async function open(p: Pay) {
    cur = p; url = ''; imgErr = false; rejecting = false; reason = '';
    dlg?.showModal();
    const { data, error } = await supabase.storage.from('payment-proofs').createSignedUrl(p.proof_path, 600);
    if (error || !data) imgErr = true; else url = data.signedUrl;
  }
  const close = () => { dlg?.close(); cur = null; };
  async function review(approve: boolean) {
    if (!cur) return;
    busy = true;
    try {
      await rpc('admin_review_payment', { p_id: cur.id, p_approve: approve, p_note: approve ? '' : reason.trim() });
      ui.say(a(approve ? 'p_approved_ok' : 'p_rejected_ok')); close(); await load(); void adminData.load();
    } catch (e) { ui.say(errMsg(e)); } finally { busy = false; }
  }
  const tone = (s: Pay['status']) => (s === 'approved' ? 'ok' : s === 'rejected' ? 'bad' : 'warn');
  const mname = (m: string) => ({ moncash: 'MonCash', natcash: 'NatCash', binance: 'Binance Pay', meru: 'Meru' } as Record<string, string>)[m] ?? m;
  /** what the admin must find in the account: dollars for Binance / Meru, gourdes otherwise */
  const due = (r: Pay) => (r.currency === 'USD' && r.amount_usd_cents ? `${(r.amount_usd_cents / 100).toFixed(2)}` : htg(r.amount_htg));
  const filters: [typeof status, AKey][] = [['pending', 'p_pending'], ['approved', 'p_approved'], ['rejected', 'p_rejected'], ['all', 'p_all']];
  const csv = () => exportCsv('bnk-peman', ['date', 'business', 'email', 'plan', 'months', 'amount_htg', 'currency', 'amount_usd', 'usd_rate', 'method', 'transaction_id', 'sender_phone', 'status', 'note', 'reviewed_at', 'reviewer'],
    rows.map((r) => [r.created_at, r.business_name, r.owner_email, r.plan, r.months, r.amount_htg, r.currency ?? 'HTG', r.amount_usd_cents ? (r.amount_usd_cents / 100).toFixed(2) : '', r.usd_rate ?? '', r.method, r.transaction_ref, r.sender_phone, r.status, r.admin_note, r.reviewed_at, r.reviewer_email]));
</script>

<div class="toolbar2">
  <div class="seg2" role="group">
    {#each filters as [k, l] (k)}<button type="button" aria-pressed={status === k} onclick={() => (status = k)}>{a(l)}{#if k === 'pending' && adminData.stats?.pending_payments}<span class="n">{adminData.stats.pending_payments}</span>{/if}</button>{/each}
  </div>
  <span class="grow"></span>
  <button type="button" class="abtn sm" onclick={csv} disabled={!rows.length}><AIcon name="download" size={16} />{a('p_export')}</button>
</div>

{#if err}<div class="al bad">{err} <button type="button" class="abtn sm" onclick={load}><AIcon name="refresh" size={16} />{a('retry')}</button></div>{/if}
<div class="tbl-wrap">
  {#if loading}<div class="empty2">{a('loading')}</div>
  {:else if !rows.length}<div class="empty2">{a('p_none')}</div>
  {:else}
    <table class="tbl cards">
      <thead><tr><th>{a('p_business')}</th><th>{a('p_plan')}</th><th class="r">{a('p_amount')}</th><th>{a('p_method')}</th><th>{a('p_ref')}</th><th>{a('p_date')}</th><th>{a('p_status')}</th><th></th></tr></thead>
      <tbody>
        {#each rows as r, ri (r.id)}
          <tr style="--r:{Math.min(ri, 12) * 30}" class="click" onclick={() => open(r)}>
            <td class="main"><b>{r.business_name}</b><small>{r.owner_email ?? ''}{#if r.admin_note} · {r.admin_note}{/if}</small></td>
            <td data-label={a('p_plan')}><span class="plan-tag" class:plus={r.plan === 'plus'}>{r.plan.toUpperCase()}</span> × {r.months}</td>
            <td data-label={a('p_amount')} class="r num2 nw">{due(r)}{#if r.currency === 'USD'}<br /><small>{htg(r.amount_htg)}</small>{/if}</td>
            <td data-label={a('p_method')}>{mname(r.method)}</td>
            <td data-label={a('p_ref')} class="nw"><b>{r.transaction_ref}</b></td>
            <td data-label={a('p_date')} class="nw" title={dateTime(r.created_at)}>{date(r.created_at)}<br /><small style="color:var(--a-mute)">{rel(r.created_at)}</small></td>
            <td data-label={a('p_status')}><span class="pill2 {tone(r.status)}">{a(`p_${r.status}` as AKey)}</span></td>
            <td class="r"><button type="button" class="abtn sm" class:pri={r.status === 'pending'} onclick={(e) => { e.stopPropagation(); void open(r); }}><AIcon name="eye" size={16} />{r.status === 'pending' ? a('p_open') : a('p_proof')}</button></td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
</div>

<dialog class="adm-dialog" bind:this={dlg} onclose={() => (cur = null)}>
  {#if cur}
    <div class="dh"><h3>{cur.business_name} · {due(cur)}</h3><span class="pill2 {tone(cur.status)}">{a(`p_${cur.status}` as AKey)}</span></div>
    <div class="db">
      <div class="proof-grid">
        <div>{#if url}<a href={url} target="_blank" rel="noopener noreferrer"><img class="proof-img" src={url} alt={a('p_proof')} /></a>
          {:else if imgErr}<div class="empty2">{a('p_proof_missing')}</div>{:else}<div class="empty2">{a('loading')}</div>{/if}</div>
        <div>
          <div class="hrow2"><span>{a('p_plan')}</span><b>{cur.plan.toUpperCase()} × {a('p_months', { n: cur.months })}</b></div>
          <div class="hrow2"><span>{a('p_amount')}</span><b>{due(cur)}</b></div>
          {#if cur.currency === 'USD'}<div class="hrow2"><span>{a('p_usd')}</span><b>{htg(cur.amount_htg)} ÷ {cur.usd_rate}</b></div>{/if}
          <div class="hrow2"><span>{a('p_method')}</span><b>{mname(cur.method)}</b></div>
          <div class="hrow2"><span>{a('p_ref')}</span><b style="font-size:15px;letter-spacing:.03em">{cur.transaction_ref}</b></div>
          <div class="hrow2"><span>{a('p_phone')}</span><b>{cur.sender_phone}</b></div>
          <div class="hrow2"><span>{a('p_date')}</span><b>{dateTime(cur.created_at)}</b></div>
          {#if cur.reviewed_at}<p style="color:var(--a-mute);font-size:12.5px">{a('p_reviewed_by', { who: cur.reviewer_email ?? '·', when: dateTime(cur.reviewed_at) })}{#if cur.admin_note} · {cur.admin_note}{/if}</p>{/if}
          <p style="font-size:12.5px;color:var(--a-ink-2)"><a href="#/admin/businesses/{cur.workspace_id}" onclick={close}>{a('nav_biz')} → {cur.business_name}</a></p>
          {#if cur.status === 'pending'}
            <div class="al info" style="margin-top:10px">{a('p_check')}</div>
            {#if rejecting}<label class="fld"><span>{a('p_reason')}</span><textarea bind:value={reason} maxlength="200"></textarea></label>{/if}
          {/if}
        </div>
      </div>
    </div>
    <div class="df">
      <button type="button" class="abtn" onclick={close}><AIcon name="x" size={16} />{a('close')}</button>
      {#if cur.status === 'pending'}
        {#if rejecting}<button type="button" class="abtn bad solid" disabled={busy} onclick={() => review(false)}><AIcon name="x" size={16} />{a('p_reject')}</button>
        {:else}<button type="button" class="abtn bad" disabled={busy} onclick={() => (rejecting = true)}><AIcon name="x" size={16} />{a('p_reject')}</button>
          <button type="button" class="abtn pri" disabled={busy} onclick={() => review(true)}><AIcon name="check" size={16} />{a('p_approve')}</button>{/if}
      {/if}
    </div>
  {/if}
</dialog>
