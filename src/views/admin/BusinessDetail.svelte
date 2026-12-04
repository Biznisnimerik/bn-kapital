<script lang="ts">
  import { untrack } from 'svelte';
  import { ui } from '../../lib/state/ui.svelte';
  import { a, type AKey } from './i18n';
  import AIcon from './AIcon.svelte';
  import { rpc, errMsg, htg, num, cents, date, dateTime, rel, iso10, plusDays, endOfDay, wsStatus, adminData, type WsStatus } from './lib.svelte';

  let { id }: { id: string } = $props();
  type Ws = { id: string; business_name: string; phone: string | null; address: string | null; plan: 'free' | 'basic' | 'plus'; trial_ends_at: string;
    plan_expires_at: string | null; suspended: boolean; admin_message: string | null; created_at: string };
  type Pay = { id: string; plan: string; months: number; amount_htg: number; method: string; transaction_ref: string; status: 'pending' | 'approved' | 'rejected'; admin_note: string | null; created_at: string };
  type Hist = { at: string; action: string; entity: string; actor: string | null; old: Record<string, unknown> | null; new: Record<string, unknown> | null };
  type Detail = { workspace: Ws; owner_email: string | null; last_sign_in_at: string | null; note: string | null; clients: number; tikane: number; sabotay: number;
    transactions: number; tx_30d: number; last_activity: string | null; volume: Record<string, number>; fees: Record<string, number>; payments: Pay[]; history: Hist[] };
  let d = $state<Detail | null>(null), err = $state(''), busy = $state(false);
  let sub = $state({ plan: 'free' as Ws['plan'], expires: '', trial: '' }), message = $state(''), note = $state(''), armed = $state(false);

  async function load() {
    err = '';
    try {
      d = await rpc<Detail>('admin_workspace_detail', { p_ws: id });
      const w = d.workspace;
      sub = { plan: w.plan, expires: iso10(w.plan_expires_at) || plusDays(null, 30), trial: iso10(w.trial_ends_at) };
      message = w.admin_message ?? ''; note = d.note ?? ''; armed = false;
    } catch (e) { err = errMsg(e); }
  }
  $effect(() => { void id; untrack(() => void load()); });

  async function act(fn: string, args: Record<string, unknown>) {
    busy = true;
    try { await rpc(fn, args); ui.say(a('saved')); await load(); void adminData.load(); } catch (e) { ui.say(errMsg(e)); } finally { busy = false; }
  }
  const saveSub = (suspended = d?.workspace.suspended ?? false) => act('admin_update_workspace', {
    p_ws: id, p_plan: sub.plan, p_expires: sub.plan === 'free' ? null : endOfDay(sub.expires), p_trial_ends: sub.trial ? endOfDay(sub.trial) : null, p_suspended: suspended });
  function toggleSuspend() {
    if (!d) return;
    if (!d.workspace.suspended && !armed) { armed = true; return; }
    void saveSub(!d.workspace.suspended);
  }
  const tone: Record<WsStatus, string> = { trial: 'info', trial_over: 'mute', paid: 'ok', grace: 'warn', expired: 'bad', suspended: 'bad' };
  const ptone = (s: Pay['status']) => (s === 'approved' ? 'ok' : s === 'rejected' ? 'bad' : 'warn');
  const money = (o: Record<string, number>) => Object.entries(o).filter(([, v]) => Number(v) !== 0).map(([c, v]) => cents(v, c)).join(' · ') || '0';
  const wa = (p: string | null) => { const n = (p ?? '').replace(/\D/g, ''); return n.length >= 8 ? `https://wa.me/${n.length === 8 ? '509' + n : n}` : ''; };
  // readable summary of one change: field old → new
  const FIELDS = ['plan', 'plan_expires_at', 'trial_ends_at', 'suspended', 'admin_message', 'business_name', 'phone', 'address', 'status', 'amount_htg', 'admin_note'];
  function changes(h: Hist) {
    if (!h.new) return [];
    return FIELDS.filter((f) => h.new && f in h.new && JSON.stringify(h.old?.[f]) !== JSON.stringify(h.new[f]))
      .map((f) => ({ f, o: fmt(h.old?.[f]), n: fmt(h.new?.[f]) }));
  }
  const fmt = (v: unknown) => (v === null || v === undefined || v === '' ? '∅' : typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) ? date(v) : String(v));
  function label(h: Hist): AKey {
    if (h.entity === 'payment_requests') return h.action === 'INSERT' ? 'ja_pay_new' : h.new?.status === 'approved' ? 'ja_pay_ok' : h.new?.status === 'rejected' ? 'ja_pay_no' : 'ja_other';
    if (h.old && h.new && h.old.suspended !== h.new.suspended) return h.new.suspended ? 'ja_suspend' : 'ja_unsuspend';
    if (h.old && h.new && (h.old.plan !== h.new.plan || h.old.plan_expires_at !== h.new.plan_expires_at || h.old.trial_ends_at !== h.new.trial_ends_at)) return 'ja_plan';
    if (h.old && h.new && h.old.admin_message !== h.new.admin_message) return 'ja_message';
    return 'ja_profile';
  }
</script>

<a class="back" href="#/admin/businesses">← {a('d_back')}</a>
{#if err}<div class="al bad">{err} <button type="button" class="abtn sm" onclick={load}><AIcon name="refresh" size={16} />{a('retry')}</button></div>
{:else if !d}<div class="empty2">{a('loading')}</div>
{:else}
  {@const w = d.workspace}
  {@const st = wsStatus(w)}
  <div class="dhead">
    <div class="avatar" aria-hidden="true">{w.business_name.slice(0, 1).toUpperCase()}</div>
    <div style="flex:1;min-width:0">
      <h2>{w.business_name}</h2>
      <div class="meta"><span class="plan-tag" class:plus={w.plan === 'plus'}>{w.plan.toUpperCase()}</span><span class="pill2 {tone[st]}">{a(`b_${st}` as AKey)}</span>
        <span>{a('d_created')} {date(w.created_at)}</span><span>· {a('d_last_login')} {rel(d.last_sign_in_at)}</span></div>
    </div>
    <div class="quick">
      {#if d.owner_email}<a class="abtn sm" href="mailto:{d.owner_email}"><AIcon name="mail" size={16} />{a('d_email')}</a>{/if}
      {#if w.phone}<a class="abtn sm" href="tel:{w.phone.replace(/\s/g, '')}"><AIcon name="call" size={16} />{a('d_call')}</a>{/if}
      {#if wa(w.phone)}<a class="abtn sm" href={wa(w.phone)} target="_blank" rel="noopener"><AIcon name="chat" size={16} />{a('d_whatsapp')}</a>{/if}
    </div>
  </div>

  <div class="kgrid">
    <div class="kpi2"><span class="l"><i class="kic"><AIcon name="users" size={15} /></i>{a('k_clients')}</span><span class="v">{num(d.clients)}</span><span class="s">{num(d.tikane)} Ti Kanè · {num(d.sabotay)} Sabotay</span></div>
    <div class="kpi2"><span class="l"><i class="kic"><AIcon name="swap" size={15} /></i>{a('k_tx')}</span><span class="v">{num(d.transactions)}</span><span class="s">{num(d.tx_30d)} {a('d_tx30')} · {rel(d.last_activity)}</span></div>
    <div class="kpi2"><span class="l"><i class="kic"><AIcon name="wallet" size={15} /></i>{a('d_volume')}</span><span class="v" style="font-size:18px">{money(d.volume)}</span></div>
    <div class="kpi2"><span class="l"><i class="kic"><AIcon name="coins" size={15} /></i>{a('d_fees')}</span><span class="v" style="font-size:18px">{money(d.fees)}</span></div>
  </div>

  <div class="cols">
    <section class="apanel c6">
      <h2><AIcon name="badge" size={17} />{a('d_sub')}</h2>
      <div class="grid2">
        <label class="fld"><span>{a('d_plan')}</span><select bind:value={sub.plan}><option value="free">Free</option><option value="basic">Basic</option><option value="pro">Pro</option><option value="plus">Plus</option></select></label>
        {#if sub.plan !== 'free'}<label class="fld"><span>{a('d_expires')}</span><input type="date" bind:value={sub.expires} /></label>
        {:else}<label class="fld"><span>{a('d_trial_end')}</span><input type="date" bind:value={sub.trial} /></label>{/if}
      </div>
      <div class="fld"><span>{a('d_quick')}</span>
        <div class="quick" style="margin:0">{#each [7, 30, 90, 365] as n (n)}<button type="button" class="abtn sm" onclick={() => { if (sub.plan === 'free') sub.trial = plusDays(sub.trial ? endOfDay(sub.trial) : null, n); else sub.expires = plusDays(sub.expires ? endOfDay(sub.expires) : null, n); }}>+{n} {a('days')}</button>{/each}</div></div>
      <div class="actions"><button type="button" class="abtn pri" disabled={busy || (sub.plan !== 'free' && !sub.expires)} onclick={() => saveSub()}><AIcon name="save" size={16} />{a('d_save_sub')}</button></div>
      <hr style="border:0;border-top:1px solid var(--a-line);margin:16px 0" />
      <p class="panel-help" style="margin:0 0 10px">{a('d_suspend_help')}</p>
      {#if w.suspended}<button type="button" class="abtn pri" disabled={busy} onclick={toggleSuspend}>{a('d_unsuspend')}</button>
      {:else}<button type="button" class="abtn bad" class:solid={armed} disabled={busy} onclick={toggleSuspend}>{armed ? a('d_confirm_suspend', { name: w.business_name }) : a('d_suspend')}</button>
        {#if armed}<button type="button" class="abtn ghost" onclick={() => (armed = false)}>{a('cancel')}</button>{/if}{/if}
    </section>

    <section class="apanel c6">
      <h2><AIcon name="chat" size={17} />{a('d_contact')}</h2>
      <div class="hrow2"><span>{a('b_owner')}</span><b>{d.owner_email ?? '·'}</b></div>
      <div class="hrow2"><span>{a('st_phone')}</span><b>{w.phone ?? '·'}</b></div>
      <div class="hrow2"><span>{a('d_address')}</span><b>{w.address ?? '·'}</b></div>
      <div class="hrow2"><span>ID</span><b style="font-size:11.5px;font-weight:600">{w.id}</b></div>
      <label class="fld"><span>{a('d_message')}</span><textarea bind:value={message} maxlength="300" placeholder={a('d_message_ph')}></textarea><small>{a('d_message_help')}</small></label>
      <div class="actions">
        {#if w.admin_message}<button type="button" class="abtn" disabled={busy} onclick={() => act('admin_set_workspace_message', { p_ws: id, p_message: '' })}><AIcon name="x" size={16} />{a('d_clear')}</button>{/if}
        <button type="button" class="abtn pri" disabled={busy || message.trim() === (w.admin_message ?? '')} onclick={() => act('admin_set_workspace_message', { p_ws: id, p_message: message })}><AIcon name="chat" size={16} />{a('d_send')}</button>
        <a class="abtn" href="#/admin/inbox?ws={id}"><AIcon name="chat" size={16} />{a('in_write_biz')}</a>
      </div>
      <label class="fld"><span>{a('d_note')}</span><textarea bind:value={note} maxlength="2000" placeholder={a('d_note_ph')}></textarea></label>
      <div class="actions"><button type="button" class="abtn" disabled={busy || note === (d.note ?? '')} onclick={() => act('admin_set_note', { p_ws: id, p_note: note })}><AIcon name="save" size={16} />{a('d_save_note')}</button></div>
    </section>

    <section class="apanel c6">
      <h2><AIcon name="wallet" size={17} />{a('d_payments')}</h2>
      {#if d.payments.length}
        <ul class="tl">{#each d.payments as p (p.id)}
          <li><span class="pill2 {ptone(p.status)}" style="float:right">{a(`p_${p.status}` as AKey)}</span>
            <b>{p.plan.toUpperCase()} × {p.months} · {htg(p.amount_htg)}</b>
            <small>{p.method === 'moncash' ? 'MonCash' : 'NatCash'} · {p.transaction_ref} · {dateTime(p.created_at)}{#if p.admin_note} · {p.admin_note}{/if}</small></li>
        {/each}</ul>
        {#if d.payments.some((p) => p.status === 'pending')}<a class="abtn sm" href="#/admin/payments" style="margin-top:8px">{a('al_pending_go')}</a>{/if}
      {:else}<div class="empty2">{a('d_no_payments')}</div>{/if}
    </section>

    <section class="apanel c6">
      <h2><AIcon name="history" size={17} />{a('d_history')}</h2>
      {#if d.history.length}
        <ul class="tl">{#each d.history as h, i (i)}
          <li><b>{a(label(h))}</b> <small>{dateTime(h.at)} · {h.actor ?? a('d_system')}</small>
            {#each changes(h) as c (c.f)}<div class="chg">{c.f}: <s>{c.o}</s> → {c.n}</div>{/each}</li>
        {/each}</ul>
      {:else}<div class="empty2">{a('d_no_history')}</div>{/if}
    </section>
  </div>
{/if}
