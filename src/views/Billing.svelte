<script lang="ts">
  import { supabase } from '../lib/supabase';
  import { auth } from '../lib/state/auth.svelte';
  import { t, ui, errText, locale } from '../lib/state/ui.svelte';
  import { isWritable, trialDaysLeft } from '../lib/domain/plans';
  import { formatDate } from '../lib/domain/dates';
  import type { PlanRow } from '../lib/domain/types';
  import { compressImage } from '../lib/ui/image';
  import Icon from '../lib/ui/Icon.svelte';
  import { uuid } from '../lib/uuid';
  import { appSettings } from '../lib/state/settings.svelte';
  import type { Key } from '../lib/i18n';

  /** Subscription: the business sends MonCash/NatCash to the platform number, then enters the transaction ID; an admin confirms. */
  type Method = { code: 'moncash' | 'natcash'; label: string; account_number: string; account_name: string; instructions: string };
  type Req = { id: string; plan: string; months: number; amount_htg: number; method: string; transaction_ref: string; status: 'pending' | 'approved' | 'rejected'; admin_note: string | null; created_at: string };
  let plans = $state<PlanRow[]>([]), methods = $state<Method[]>([]), reqs = $state<Req[]>([]), loaded = $state(false), loadErr = $state('');
  let f = $state({ plan: 'basic', months: 1, method: '', phone: '', ref: '' }), err = $state(''), busy = $state(false);
  const ws = $derived(auth.workspace);
  const price = $derived(plans.find((p) => p.code === f.plan)?.price_htg ?? 0);
  const method = $derived(methods.find((m) => m.code === f.method));
  const htg = (n: number) => new Intl.NumberFormat(locale(), { maximumFractionDigits: 0 }).format(n).replace(/ /g, ' ') + ' HTG';

  // proof photo (screenshot of the MonCash / NatCash confirmation): compressed on the phone, then private upload
  let proof = $state<Blob | null>(null), preview = $state(''), proofBusy = $state(false);
  async function pick(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0]; if (!file) return;
    err = ''; proofBusy = true;
    try {
      proof = await compressImage(file);
      if (preview) URL.revokeObjectURL(preview);
      preview = URL.createObjectURL(proof);
    } catch { err = t('bl_e_photo'); proof = null; } finally { proofBusy = false; }
  }
  $effect(() => () => { if (preview) URL.revokeObjectURL(preview); });

  async function load() {
    loadErr = '';
    const [p, m, r] = await Promise.all([
      supabase.from('plans').select('*').order('price_htg'),
      supabase.from('payment_methods').select('code, label, account_number, account_name, instructions').eq('active', true).order('sort'),
      supabase.from('payment_requests').select('id, plan, months, amount_htg, method, transaction_ref, status, admin_note, created_at').order('created_at', { ascending: false }).limit(20)
    ]);
    if (p.error || m.error) { loadErr = errText(p.error ?? m.error); console.error('billing load', p.error ?? m.error); }
    plans = (p.data ?? []) as PlanRow[]; methods = (m.data ?? []) as Method[]; reqs = (r.data ?? []) as Req[];
    if (!methods.some((x) => x.code === f.method)) f.method = methods[0]?.code ?? '';
    if (!loaded && (ws?.plan === 'basic' || ws?.plan === 'plus')) f.plan = ws.plan;   // renewing is the common case
    loaded = true;
  }
  $effect(() => { if (ui.online) void load(); });

  async function submit(e: SubmitEvent) {
    e.preventDefault(); err = '';
    if (!methods.length) { err = t('bl_no_methods'); return; }
    if (!method) { err = t('bl_pick_method'); return; }
    if (!/^[\d\s+()-]{8,20}$/.test(f.phone.trim())) { err = t('bl_e_phone'); return; }
    if (!/^[A-Za-z0-9-]{4,40}$/.test(f.ref.trim())) { err = t('bl_e_ref'); return; }
    if (!proof || !ws) { err = t('e_proof_required'); return; }
    busy = true;
    try {
      const path = `${ws.id}/${uuid()}.jpg`;
      const up = await supabase.storage.from('payment-proofs').upload(path, proof, { contentType: 'image/jpeg', upsert: false });
      if (up.error) { console.error('proof upload', up.error); throw new Error(/fetch|network/i.test(up.error.message) ? up.error.message : 'upload_failed'); }
      const { error } = await supabase.rpc('submit_payment', { p_plan: f.plan, p_months: f.months, p_method: f.method, p_phone: f.phone.trim(), p_ref: f.ref.trim(), p_proof: path });
      if (error) { console.error('submit_payment', error); throw error; }
      ui.say(t('bl_sent')); f.ref = ''; proof = null; if (preview) URL.revokeObjectURL(preview); preview = ''; await load();
    } catch (x) { err = errText(x); } finally { busy = false; }
  }
  async function copyNumber(n: string) {
    try { await navigator.clipboard.writeText(n.replace(/\s/g, '')); ui.say(t('bl_copied')); } catch { /* clipboard blocked: the number stays visible */ }
  }
  const features = (p: PlanRow) => [t('pf_tk', { n: p.max_tikane_month }), t('pf_sb', { n: p.max_sabotay_month }), p.offline_enabled ? t('pf_offline') : t('pf_online'), ...(p.participant_links ? [p.code === 'plus' ? t('pf_links_premium') : t('pf_links')] : []), ...(p.code !== 'free' ? [t('pf_stats')] : [])];
</script>

<div style="max-width:760px">
  {#if ws}
    <section class="hero-card">
      <div class="lbl" style="margin:0">{t('bl_current')}</div>
      <div class="big" style="font-size:30px">{ws.plan.toUpperCase()}</div>
      <div class="lbl" style="margin:6px 0 0">
        {#if ws.plan === 'free'}{t('trial_left', { n: trialDaysLeft(ws) })}{:else if ws.plan_expires_at}{t('bl_expires')}: {formatDate(ws.plan_expires_at.slice(0, 10))}{/if}
        {#if !isWritable(ws)}&nbsp;·&nbsp;{t('readonly_short')}{/if}
      </div>
    </section>
  {/if}

  {#if !ui.online}<div class="banner warn" style="margin-top:12px">{t('needs_online')}</div>
  {:else if !loaded}<div class="empty">{t('loading')}</div>
  {:else if loadErr && !plans.length}<div class="banner warn" style="margin-top:12px">{loadErr} <button type="button" class="link" onclick={load}>{t('retry')}</button></div>
  {:else}
    <div class="plans">
      {#each plans.filter((p) => p.code !== 'free') as p (p.code)}
        <button type="button" class="card plan" aria-pressed={f.plan === p.code} onclick={() => (f.plan = p.code)}>
          <b>{p.name}</b><span class="price">{htg(p.price_htg)}<small> / {t('per_month')}</small></span>
          <ul>{#each features(p) as x (x)}<li>{x}</li>{/each}</ul>
        </button>
      {/each}
    </div>

    <form class="card" style="padding:16px;margin-top:14px" onsubmit={submit} novalidate>
      <h2 style="margin-top:0">{t('bl_pay')}</h2>
      <div class="row2">
        <label class="field"><span>{t('bl_months')}</span><select bind:value={f.months}>{#each [1, 3, 6, 12] as n (n)}<option value={n}>{n} {t('bl_month_s')}</option>{/each}</select></label>
        <label class="field"><span>{t('bl_method')}</span><select bind:value={f.method}>{#each methods as m (m.code)}<option value={m.code}>{m.label}</option>{/each}</select></label>
      </div>
      {#if method}
        <ol class="steps">
          <li>{t('bl_step1', { amount: htg(price * f.months), method: method.label })} <b class="num">{method.account_number}</b>{#if method.account_name} ({method.account_name}){/if}
            <button type="button" class="btn sm" style="margin-left:6px;min-height:34px;padding:6px 10px" onclick={() => copyNumber(method!.account_number)}><Icon name="copy" size={14} /> {t('bl_copy')}</button></li>
          <li>{t('bl_step2')}</li>
          <li>{t('bl_step3')}</li>
        </ol>
        {#if method.instructions}<div class="banner" style="white-space:pre-wrap">{method.instructions}</div>{/if}
      {:else}<div class="banner warn">{t('bl_no_methods')}{#if appSettings.whatsappLink} <a href={appSettings.whatsappLink} target="_blank" rel="noopener">WhatsApp</a>{/if}{#if appSettings.value.support_email} · <a href={`mailto:${appSettings.value.support_email}`}>{appSettings.value.support_email}</a>{/if}</div>{/if}
      <label class="field"><span>{t('bl_phone')}</span><input type="tel" inputmode="tel" bind:value={f.phone} maxlength="20" autocomplete="tel" /></label>
      <label class="field"><span>{t('bl_ref')}</span><input bind:value={f.ref} maxlength="40" autocapitalize="characters" /></label>
      <div class="field"><span>{t('bl_proof')}</span>
        <label class="proof" class:has={!!preview}>
          <input type="file" accept="image/*" onchange={pick} disabled={busy} />
          {#if preview}<img src={preview} alt={t('bl_proof')} /><span class="muted">{t('bl_proof_change')}</span>
          {:else}<Icon name="download" size={22} /><span>{proofBusy ? t('loading') : t('bl_proof_help')}</span>{/if}
        </label>
      </div>
      <div class="err" role="alert">{err}</div>
      <button class="btn primary block" disabled={busy || proofBusy}>{busy ? t('loading') : t('bl_submit', { amount: htg(price * f.months) })}</button>
    </form>

    {#if reqs.length}
      <h2>{t('bl_history')}</h2>
      <div class="list">
        {#each reqs as r (r.id)}
          <div class="row"><div class="mid"><b>{r.plan.toUpperCase()} · {r.months} {t('bl_month_s')} · {htg(r.amount_htg)}</b>
            <span>{r.method === 'moncash' ? 'MonCash' : 'NatCash'} · {r.transaction_ref} · {formatDate(r.created_at.slice(0, 10))}{#if r.admin_note} · {r.admin_note}{/if}</span></div>
            <span class="badge" class:off={r.status === 'rejected'} class:wait={r.status === 'pending'}>{t(`st_${r.status}` as Key)}</span></div>
        {/each}
      </div>
    {/if}
  {/if}
</div>
