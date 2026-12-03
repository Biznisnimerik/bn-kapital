<script lang="ts">
  import { untrack } from 'svelte';
  import { router } from '../../lib/router.svelte';
  import { a, type AKey } from './i18n';
  import AIcon from './AIcon.svelte';
  import { rpc, errMsg, htg, num, date, rel, exportCsv, wsStatus, type WsStatus } from './lib.svelte';

  type Row = { id: string; business_name: string; phone: string | null; address: string | null; owner_email: string | null; plan: string; trial_ends_at: string;
    plan_expires_at: string | null; suspended: boolean; admin_message: string | null; created_at: string; clients: number; transactions: number;
    last_activity: string | null; paid_htg: number; total_count: number };
  type Filter = 'all' | 'trial' | 'trial_over' | 'paid' | 'expiring' | 'grace' | 'expired' | 'suspended';
  const PAGE = 50;
  const initial = router.query.get('status') as Filter | null;
  let q = $state(''), status = $state<Filter>(initial ?? 'all'), sort = $state('new'), rows = $state<Row[]>([]), total = $state(0), loading = $state(true), err = $state('');

  async function load(more = false) {
    loading = true; err = '';
    try {
      const r = await rpc<Row[]>('admin_workspaces', { p_search: q.trim(), p_status: status, p_sort: sort, p_limit: PAGE, p_offset: more ? rows.length : 0 });
      rows = more ? [...rows, ...r] : r; total = Number(r[0]?.total_count ?? (more ? total : 0));
    } catch (e) { err = errMsg(e); if (!more) rows = []; } finally { loading = false; }
  }
  $effect(() => { void status; void sort; untrack(() => void load()); });
  let t: ReturnType<typeof setTimeout> | undefined;
  function typed() { clearTimeout(t); t = setTimeout(() => void load(), 350); }

  const tone: Record<WsStatus, string> = { trial: 'info', trial_over: 'mute', paid: 'ok', grace: 'warn', expired: 'bad', suspended: 'bad' };
  const filters: [Filter, AKey][] = [['all', 'b_all'], ['paid', 'b_paid'], ['expiring', 'b_expiring'], ['trial', 'b_trial'], ['trial_over', 'b_trial_over'], ['grace', 'b_grace'], ['expired', 'b_expired'], ['suspended', 'b_suspended']];
  const sorts: [string, AKey][] = [['new', 's_new'], ['activity', 's_activity'], ['tx', 's_tx'], ['expiry', 's_expiry'], ['paid', 's_paid'], ['name', 's_name']];
  const until = (r: Row) => (r.plan === 'free' ? r.trial_ends_at : r.plan_expires_at);
  async function csv() {
    const all = await rpc<Row[]>('admin_workspaces', { p_search: q.trim(), p_status: status, p_sort: sort, p_limit: 500, p_offset: 0 }).catch(() => rows);
    await exportCsv('bnk-biznis', ['id', 'business', 'email', 'phone', 'address', 'plan', 'status', 'trial_ends', 'plan_expires', 'created', 'clients', 'transactions', 'last_activity', 'paid_htg'],
      all.map((r) => [r.id, r.business_name, r.owner_email, r.phone, r.address, r.plan, wsStatus(r), r.trial_ends_at, r.plan_expires_at, r.created_at, r.clients, r.transactions, r.last_activity, r.paid_htg]));
  }
</script>

<div class="toolbar2">
  <input class="grow" type="search" bind:value={q} oninput={typed} placeholder={a('b_search')} aria-label={a('b_search')} style="max-width:420px" />
  <label style="display:flex;align-items:center;gap:6px;font-size:12.5px;color:var(--a-mute)">{a('b_sort')}
    <select bind:value={sort} style="width:auto">{#each sorts as [k, l] (k)}<option value={k}>{a(l)}</option>{/each}</select></label>
  <span class="grow"></span>
  <button type="button" class="abtn sm" onclick={csv} disabled={!rows.length}><AIcon name="download" size={16} />{a('b_export')}</button>
</div>
<div class="toolbar2"><div class="seg2" role="group">{#each filters as [k, l] (k)}<button type="button" aria-pressed={status === k} onclick={() => (status = k)}>{a(l)}</button>{/each}</div></div>

{#if err}<div class="al bad">{err}</div>{/if}
<div class="tbl-wrap">
  {#if loading && !rows.length}<div class="empty2">{a('loading')}</div>
  {:else if !rows.length}<div class="empty2">{a('b_none')}</div>
  {:else}
    <table class="tbl cards">
      <thead><tr><th>{a('b_name')}</th><th>{a('b_status')}</th><th>{a('b_until')}</th><th class="r">{a('b_people')}</th><th class="r">{a('b_tx')}</th><th>{a('b_last')}</th><th class="r">{a('b_paid_total')}</th></tr></thead>
      <tbody>
        {#each rows as r, ri (r.id)}
          {@const st = wsStatus(r)}
          <tr style="--r:{Math.min(ri, 12) * 30}" class="click" onclick={() => router.go(`/admin/businesses/${r.id}`)}>
            <td class="main"><a href="#/admin/businesses/{r.id}" style="text-decoration:none" onclick={(e) => e.stopPropagation()}><b>{r.business_name}</b></a>
              <small>{[r.owner_email, r.phone].filter(Boolean).join(' · ')}</small></td>
            <td data-label={a('b_status')}><span class="plan-tag" class:plus={r.plan === 'plus'}>{r.plan.toUpperCase()}</span> <span class="pill2 {tone[st]}">{a(`b_${st}` as AKey)}</span></td>
            <td data-label={a('b_until')} class="nw">{date(until(r))}<br /><small style="color:var(--a-mute)">{rel(until(r))}</small></td>
            <td data-label={a('b_people')} class="r">{num(r.clients)}</td>
            <td data-label={a('b_tx')} class="r num2">{num(r.transactions)}</td>
            <td data-label={a('b_last')} class="nw">{rel(r.last_activity)}</td>
            <td data-label={a('b_paid_total')} class="r nw">{r.paid_htg ? htg(r.paid_htg) : '—'}</td>
          </tr>
        {/each}
      </tbody>
    </table>
    <div class="tbl-foot"><span>{a('b_count', { n: num(total) })}</span><span style="flex:1"></span>
      {#if rows.length < total}<button type="button" class="abtn sm" disabled={loading} onclick={() => load(true)}>{loading ? a('loading') : a('b_more')}</button>{/if}</div>
  {/if}
</div>
