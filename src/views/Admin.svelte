<script lang="ts">
  import { supabase } from '../lib/supabase';
  import { t, ui, errText, locale } from '../lib/state/ui.svelte';
  import { formatDate } from '../lib/domain/dates';
  import Dialog from '../lib/ui/Dialog.svelte';
  import Icon from '../lib/ui/Icon.svelte';

  /** Platform admin (Biznis Nimerik only). Every action is re-checked by the server (is_platform_admin). */
  type Req = { id: string; workspace_id: string; plan: string; months: number; amount_htg: number; method: string; sender_phone: string; transaction_ref: string; proof_path: string; created_at: string };
  type Method = { code: string; label: string; account_number: string; account_name: string; instructions: string; active: boolean };
  type Ws = { id: string; business_name: string; plan: string; trial_ends_at: string; plan_expires_at: string | null; created_at: string; clients: number; transactions: number };
  let isAdmin = $state<boolean | null>(null), pending = $state<Req[]>([]), methods = $state<Method[]>([]), wss = $state<Ws[]>([]), q = $state(''), busy = $state(false);
  const names = $derived(new Map(wss.map((w) => [w.id, w.business_name])));
  const htg = (n: number) => new Intl.NumberFormat(locale(), { maximumFractionDigits: 0 }).format(n) + ' HTG';

  async function load() {
    const a = await supabase.rpc('is_platform_admin');
    isAdmin = a.data === true;
    if (!isAdmin) return;
    const [p, m, w] = await Promise.all([
      supabase.from('payment_requests').select('id, workspace_id, plan, months, amount_htg, method, sender_phone, transaction_ref, proof_path, created_at').eq('status', 'pending').order('created_at'),
      supabase.from('payment_methods').select('code, label, account_number, account_name, instructions, active').order('sort'),
      supabase.rpc('admin_workspaces', { p_search: q.trim() })
    ]);
    pending = (p.data ?? []) as Req[]; methods = (m.data ?? []) as Method[]; wss = (w.data ?? []) as Ws[];
  }
  $effect(() => { if (ui.online) void load(); });

  // proof photo: short-lived signed link to the private file (never public)
  let proof = $state<{ r: Req; url: string } | null>(null);
  async function showProof(r: Req) {
    const { data, error } = await supabase.storage.from('payment-proofs').createSignedUrl(r.proof_path, 300);
    if (error || !data) { ui.say(errText(error)); return; }
    proof = { r, url: data.signedUrl };
  }

  let rejecting = $state<Req | null>(null), reason = $state('');
  async function review(r: Req, approve: boolean, note = '') {
    busy = true;
    try {
      const { error } = await supabase.rpc('admin_review_payment', { p_id: r.id, p_approve: approve, p_note: note });
      if (error) throw error;
      ui.say(t('saved')); proof = null; rejecting = null; await load();
    } catch (x) { ui.say(errText(x)); } finally { busy = false; }
  }
  async function saveMethod(m: Method) {
    busy = true;
    try {
      const { error } = await supabase.rpc('admin_set_payment_method', { p_code: m.code, p_number: m.account_number, p_name: m.account_name, p_active: m.active, p_instructions: m.instructions });
      if (error) throw error; ui.say(t('saved'));
    } catch (x) { ui.say(errText(x)); } finally { busy = false; }
  }
</script>

{#if !ui.online}<div class="banner warn">{t('needs_online')}</div>
{:else if isAdmin === null}<div class="empty">{t('loading')}</div>
{:else if !isAdmin}<div class="empty">{t('ad_forbidden')}</div>
{:else}
  <h2 style="margin-top:0">{t('ad_pending')} ({pending.length})</h2>
  {#if pending.length}
    <div class="list">
      {#each pending as r (r.id)}
        <div class="row prow">
          <div class="mid"><b>{names.get(r.workspace_id) ?? r.workspace_id.slice(0, 8)} · {r.plan.toUpperCase()} × {r.months} · {htg(r.amount_htg)}</b>
            <span>{r.method === 'moncash' ? 'MonCash' : 'NatCash'} · ID <b style="display:inline">{r.transaction_ref}</b> · {r.sender_phone} · {formatDate(r.created_at.slice(0, 10))}</span></div>
          <div class="ractions"><button class="btn primary sm" disabled={busy} onclick={() => showProof(r)}>{t('ad_view_proof')}</button></div>
        </div>
      {/each}
    </div>
    <p class="muted">{t('ad_check_help')}</p>
  {:else}<div class="empty">{t('ad_none')}</div>{/if}

  <h2>{t('ad_methods')}</h2>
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

  <h2>{t('ad_businesses')} ({wss.length})</h2>
  <form class="toolbar" onsubmit={(e) => { e.preventDefault(); void load(); }}><input type="search" bind:value={q} placeholder={t('search')} /><button class="btn sm">{t('search_btn')}</button></form>
  <div class="list">
    {#each wss as w (w.id)}
      <div class="row"><div class="mid"><b>{w.business_name}</b>
        <span>{w.plan.toUpperCase()} · {w.plan === 'free' ? `${t('ad_trial')} ${formatDate(w.trial_ends_at.slice(0, 10))}` : w.plan_expires_at ? `${t('bl_expires')} ${formatDate(w.plan_expires_at.slice(0, 10))}` : ''} · {w.clients} {t('nav_people').toLowerCase()} · {w.transactions} tx</span></div></div>
    {/each}
  </div>
{/if}

<Dialog open={!!proof} title={t('bl_proof')} onclose={() => (proof = null)}>
  {#if proof}
    <p class="muted" style="margin:0 0 10px">{names.get(proof.r.workspace_id) ?? ''} · {htg(proof.r.amount_htg)} · ID <b>{proof.r.transaction_ref}</b> · {proof.r.sender_phone}</p>
    <a href={proof.url} target="_blank" rel="noopener noreferrer"><img class="proof-full" src={proof.url} alt={t('bl_proof')} /></a>
    <p class="muted">{t('ad_check_help')}</p>
    <div class="bar">
      <button class="btn" disabled={busy} onclick={() => { if (proof) { rejecting = proof.r; reason = ''; proof = null; } }}>{t('ad_reject')}</button>
      <button class="btn primary" disabled={busy} onclick={() => proof && review(proof.r, true)}><Icon name="check" size={16} /> {t('ad_approve')}</button>
    </div>
  {/if}
</Dialog>

<Dialog open={!!rejecting} title={t('ad_reject')} onclose={() => (rejecting = null)}>
  <form onsubmit={(e) => { e.preventDefault(); if (rejecting) void review(rejecting, false, reason); }}>
    <label class="field"><span>{t('ad_reason')}</span><textarea bind:value={reason} maxlength="200"></textarea></label>
    <div class="bar"><button class="btn" type="button" onclick={() => (rejecting = null)}>{t('cancel')}</button><button class="btn primary" disabled={busy}>{t('ad_reject')}</button></div>
  </form>
</Dialog>
