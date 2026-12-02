<script lang="ts">
  import { supabase } from '../lib/supabase';
  import { t, ui, errText, locale } from '../lib/state/ui.svelte';
  import { formatDate } from '../lib/domain/dates';
  import Dialog from '../lib/ui/Dialog.svelte';
  import Icon from '../lib/ui/Icon.svelte';
  import type { Key } from '../lib/i18n';

  /** Platform admin (Biznis Nimerik). Full control; every action is re-checked by the server (is_platform_admin) and audited. */
  type Req = { id: string; workspace_id: string; plan: string; months: number; amount_htg: number; method: string; sender_phone: string; transaction_ref: string; proof_path: string; status: 'pending' | 'approved' | 'rejected'; admin_note: string | null; created_at: string };
  type Method = { code: string; label: string; account_number: string; account_name: string; instructions: string; active: boolean };
  type Ws = { id: string; business_name: string; phone: string | null; address: string | null; owner_email: string | null; plan: 'free' | 'basic' | 'plus'; trial_ends_at: string; plan_expires_at: string | null; suspended: boolean; created_at: string; clients: number; transactions: number };
  type Ov = { businesses: number; by_plan: Record<string, number>; suspended: number; active_paid: number; trial_running: number; pending_payments: number; revenue_month_htg: number; revenue_total_htg: number; new_this_month: number };
  let tab = $state<'ov' | 'pay' | 'biz' | 'methods' | 'admins'>('ov');
  let isAdmin = $state<boolean | null>(null), ov = $state<Ov | null>(null), reqs = $state<Req[]>([]), methods = $state<Method[]>([]), wss = $state<Ws[]>([]), admins = $state<{ user_id: string; email: string }[]>([]);
  let q = $state(''), busy = $state(false), payFilter = $state<'pending' | 'all'>('pending');
  const names = $derived(new Map(wss.map((w) => [w.id, w.business_name])));
  const htg = (n: number) => new Intl.NumberFormat(locale(), { maximumFractionDigits: 0 }).format(n) + ' HTG';
  const day = (iso: string | null) => (iso ? formatDate(iso.slice(0, 10)) : '—');

  async function load() {
    const a = await supabase.rpc('is_platform_admin');
    isAdmin = a.data === true;
    if (!isAdmin) return;
    const [o, p, m, w, ad] = await Promise.all([
      supabase.rpc('admin_overview'),
      supabase.from('payment_requests').select('id, workspace_id, plan, months, amount_htg, method, sender_phone, transaction_ref, proof_path, status, admin_note, created_at').order('created_at', { ascending: false }).limit(200),
      supabase.from('payment_methods').select('code, label, account_number, account_name, instructions, active').order('sort'),
      supabase.rpc('admin_workspaces', { p_search: q.trim() }),
      supabase.rpc('admin_list_admins')
    ]);
    ov = (o.data ?? null) as Ov | null; reqs = (p.data ?? []) as Req[]; methods = (m.data ?? []) as Method[]; wss = (w.data ?? []) as Ws[]; admins = (ad.data ?? []) as typeof admins;
  }
  $effect(() => { if (ui.online) void load(); });
  const shown = $derived(payFilter === 'pending' ? reqs.filter((r) => r.status === 'pending') : reqs);
  async function run(fn: () => PromiseLike<{ error: unknown }>, ok = t('saved')) {
    busy = true;
    try { const { error } = await fn(); if (error) throw error; ui.say(ok); await load(); return true; } catch (x) { ui.say(errText(x)); return false; } finally { busy = false; }
  }

  // payments
  let proof = $state<{ r: Req; url: string } | null>(null), rejecting = $state<Req | null>(null), reason = $state('');
  async function showProof(r: Req) {
    const { data, error } = await supabase.storage.from('payment-proofs').createSignedUrl(r.proof_path, 300);
    if (error || !data) { ui.say(errText(error)); return; }
    proof = { r, url: data.signedUrl };
  }
  async function review(r: Req, approve: boolean, note = '') {
    if (await run(() => supabase.rpc('admin_review_payment', { p_id: r.id, p_approve: approve, p_note: note }))) { proof = null; rejecting = null; }
  }
  const saveMethod = (m: Method) => run(() => supabase.rpc('admin_set_payment_method', { p_code: m.code, p_number: m.account_number, p_name: m.account_name, p_active: m.active, p_instructions: m.instructions }));

  // business editor: plan, expiry, trial end, suspension
  let edit = $state<{ w: Ws; plan: Ws['plan']; expires: string; trial: string; suspended: boolean } | null>(null);
  const iso10 = (d: string | null) => (d ? d.slice(0, 10) : '');
  const plusDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  function openEdit(w: Ws) { edit = { w, plan: w.plan, expires: iso10(w.plan_expires_at) || plusDays(30), trial: iso10(w.trial_ends_at), suspended: w.suspended }; }
  async function saveEdit(e: SubmitEvent) {
    e.preventDefault(); if (!edit) return;
    const end = (d: string) => (d ? new Date(`${d}T23:59:59-05:00`).toISOString() : null);   // end of that day, Haiti time
    if (await run(() => supabase.rpc('admin_update_workspace', { p_ws: edit!.w.id, p_plan: edit!.plan, p_expires: edit!.plan === 'free' ? null : end(edit!.expires), p_trial_ends: end(edit!.trial), p_suspended: edit!.suspended }))) edit = null;
  }

  // admins
  let newAdmin = $state('');
  async function addAdmin(e: SubmitEvent) { e.preventDefault(); if (newAdmin.trim() && (await run(() => supabase.rpc('admin_add_admin', { p_email: newAdmin.trim() })))) newAdmin = ''; }
  const removeAdmin = (id: string) => run(() => supabase.rpc('admin_remove_admin', { p_user: id }));
  const tabs: [typeof tab, Key][] = [['ov', 'ad_tab_ov'], ['pay', 'ad_tab_pay'], ['biz', 'ad_businesses'], ['methods', 'ad_tab_methods'], ['admins', 'ad_tab_admins']];
</script>

{#if !ui.online}<div class="banner warn">{t('needs_online')}</div>
{:else if isAdmin === null}<div class="empty">{t('loading')}</div>
{:else if !isAdmin}<div class="empty">{t('ad_forbidden')}</div>
{:else}
  <div class="ad-tabs" role="tablist">
    {#each tabs as [k, label] (k)}<button type="button" role="tab" aria-selected={tab === k} onclick={() => (tab = k)}>{t(label)}{#if k === 'pay' && ov?.pending_payments}<span class="ad-count">{ov.pending_payments}</span>{/if}</button>{/each}
  </div>

  {#if tab === 'ov' && ov}
    <div class="kpis">
      <div class="card kpi"><span>{t('ad_k_businesses')}</span><b>{ov.businesses}</b></div>
      <div class="card kpi"><span>{t('ad_k_paid')}</span><b>{ov.active_paid}</b></div>
      <div class="card kpi"><span>{t('ad_k_trial')}</span><b>{ov.trial_running}</b></div>
      <div class="card kpi"><span>{t('ad_k_new')}</span><b>{ov.new_this_month}</b></div>
      <div class="card kpi"><span>{t('ad_k_rev_month')}</span><b class="pos">{htg(ov.revenue_month_htg)}</b></div>
      <div class="card kpi"><span>{t('ad_k_rev_total')}</span><b>{htg(ov.revenue_total_htg)}</b></div>
      <div class="card kpi"><span>{t('ad_pending')}</span><b>{ov.pending_payments}</b></div>
      <div class="card kpi"><span>{t('ad_k_suspended')}</span><b>{ov.suspended}</b></div>
    </div>
    <p class="muted">Free {ov.by_plan.free ?? 0} · Basic {ov.by_plan.basic ?? 0} · Plus {ov.by_plan.plus ?? 0}</p>
  {/if}

  {#if tab === 'pay'}
    <div class="seg" style="max-width:340px;margin-bottom:10px"><button type="button" aria-pressed={payFilter === 'pending'} onclick={() => (payFilter = 'pending')}>{t('st_pending')}</button><button type="button" aria-pressed={payFilter === 'all'} onclick={() => (payFilter = 'all')}>{t('ad_all')}</button></div>
    {#if shown.length}
      <div class="list">
        {#each shown as r (r.id)}
          <div class="row prow">
            <div class="mid"><b>{names.get(r.workspace_id) ?? r.workspace_id.slice(0, 8)} · {r.plan.toUpperCase()} × {r.months} · {htg(r.amount_htg)}</b>
              <span>{r.method === 'moncash' ? 'MonCash' : 'NatCash'} · ID <b style="display:inline">{r.transaction_ref}</b> · {r.sender_phone} · {day(r.created_at)}{#if r.admin_note} · {r.admin_note}{/if}</span></div>
            <div class="ractions">{#if r.status === 'pending'}<button class="btn primary sm" disabled={busy} onclick={() => showProof(r)}>{t('ad_view_proof')}</button>
              {:else}<span class="badge" class:off={r.status === 'rejected'}>{t(`st_${r.status}` as Key)}</span><button class="btn sm" onclick={() => showProof(r)}>{t('bl_proof')}</button>{/if}</div>
          </div>
        {/each}
      </div>
      <p class="muted">{t('ad_check_help')}</p>
    {:else}<div class="empty">{t('ad_none')}</div>{/if}
  {/if}

  {#if tab === 'biz'}
    <form class="toolbar" onsubmit={(e) => { e.preventDefault(); void load(); }}><input type="search" bind:value={q} placeholder={t('ad_search_biz')} /><button class="btn sm">{t('search_btn')}</button></form>
    <div class="list">
      {#each wss as w (w.id)}
        <button class="row" onclick={() => openEdit(w)}>
          <div class="mid"><b>{w.business_name}{#if w.suspended}<span class="badge off">{t('ad_suspended')}</span>{/if}</b>
            <span>{w.plan.toUpperCase()} · {w.plan === 'free' ? `${t('ad_trial')} ${day(w.trial_ends_at)}` : `${t('bl_expires')} ${day(w.plan_expires_at)}`} · {w.clients} {t('nav_people').toLowerCase()} · {w.transactions} tx</span>
            <span>{[w.owner_email, w.phone, w.address].filter(Boolean).join(' · ')}</span></div>
          <Icon name="edit" />
        </button>
      {/each}
    </div>
  {/if}

  {#if tab === 'methods'}
    {#each methods as m (m.code)}
      <div class="card" style="padding:14px;margin-bottom:10px">
        <b>{m.label}</b>
        <div class="row2"><label class="field"><span>{t('ad_number')}</span><input bind:value={m.account_number} inputmode="tel" maxlength="30" /></label>
          <label class="field"><span>{t('ad_name')}</span><input bind:value={m.account_name} maxlength="60" /></label></div>
        <label class="field"><span>{t('ad_instructions')}</span><textarea bind:value={m.instructions} maxlength="500" placeholder={t('ad_instructions_ph')}></textarea></label>
        <div class="bar" style="align-items:center"><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" style="width:auto" bind:checked={m.active} />{t('ad_active')}</label>
          <button class="btn primary sm" disabled={busy} onclick={() => saveMethod(m)}>{t('save')}</button></div>
      </div>
    {/each}
  {/if}

  {#if tab === 'admins'}
    <div class="list">
      {#each admins as a (a.user_id)}
        <div class="row"><div class="mid"><b>{a.email ?? a.user_id}</b></div><button class="btn sm" disabled={busy || admins.length <= 1} onclick={() => removeAdmin(a.user_id)}>{t('pl_revoke')}</button></div>
      {/each}
    </div>
    <form class="toolbar" style="margin-top:12px" onsubmit={addAdmin}><input type="email" bind:value={newAdmin} placeholder={t('ad_admin_email')} /><button class="btn primary sm" disabled={busy}>{t('add')}</button></form>
    <p class="muted">{t('ad_admin_help')}</p>
  {/if}
{/if}

<Dialog open={!!proof} title={t('bl_proof')} onclose={() => (proof = null)}>
  {#if proof}
    <p class="muted" style="margin:0 0 10px">{names.get(proof.r.workspace_id) ?? ''} · {htg(proof.r.amount_htg)} · ID <b>{proof.r.transaction_ref}</b> · {proof.r.sender_phone}</p>
    <a href={proof.url} target="_blank" rel="noopener noreferrer"><img class="proof-full" src={proof.url} alt={t('bl_proof')} /></a>
    {#if proof.r.status === 'pending'}
      <div class="bar">
        <button class="btn" disabled={busy} onclick={() => { if (proof) { rejecting = proof.r; reason = ''; proof = null; } }}>{t('ad_reject')}</button>
        <button class="btn primary" disabled={busy} onclick={() => proof && review(proof.r, true)}><Icon name="check" size={16} /> {t('ad_approve')}</button>
      </div>
    {/if}
  {/if}
</Dialog>

<Dialog open={!!rejecting} title={t('ad_reject')} onclose={() => (rejecting = null)}>
  <form onsubmit={(e) => { e.preventDefault(); if (rejecting) void review(rejecting, false, reason); }}>
    <label class="field"><span>{t('ad_reason')}</span><textarea bind:value={reason} maxlength="200"></textarea></label>
    <div class="bar"><button class="btn" type="button" onclick={() => (rejecting = null)}>{t('cancel')}</button><button class="btn primary" disabled={busy}>{t('ad_reject')}</button></div>
  </form>
</Dialog>

<Dialog open={!!edit} title={edit?.w.business_name} onclose={() => (edit = null)}>
  {#if edit}
    <form onsubmit={saveEdit} novalidate>
      <p class="muted" style="margin:0">{[edit.w.owner_email, edit.w.phone, edit.w.address].filter(Boolean).join(' · ')}</p>
      <label class="field"><span>{t('plan')}</span><select bind:value={edit.plan}><option value="free">Free</option><option value="basic">Basic</option><option value="plus">Plus</option></select></label>
      <div class="row2">
        {#if edit.plan !== 'free'}<label class="field"><span>{t('bl_expires')}</span><input type="date" bind:value={edit.expires} /></label>{/if}
        <label class="field"><span>{t('ad_trial_end')}</span><input type="date" bind:value={edit.trial} /></label>
      </div>
      <div class="bar" style="flex-wrap:wrap">
        {#each [30, 90, 365] as n (n)}<button type="button" class="btn sm" onclick={() => edit && (edit.expires = plusDays(n))}>+{n} {t('days')}</button>{/each}
      </div>
      <label class="field" style="display:flex;gap:10px;align-items:center"><input type="checkbox" style="width:auto" bind:checked={edit.suspended} /><span style="margin:0">{t('ad_suspend_label')}</span></label>
      <div class="bar"><button class="btn" type="button" onclick={() => (edit = null)}>{t('cancel')}</button><button class="btn primary" disabled={busy}>{t('save')}</button></div>
    </form>
  {/if}
</Dialog>
