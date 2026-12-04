<script lang="ts">
  import { supabase } from '../lib/supabase';
  import { auth } from '../lib/state/auth.svelte';
  import { t, ui, errText, locale } from '../lib/state/ui.svelte';
  import { isWritable, moduleCap, trialDaysLeft } from '../lib/domain/plans';
  import { formatDate } from '../lib/domain/dates';
  import type { PlanRow } from '../lib/domain/types';
  import { compressImage } from '../lib/ui/image';
  import Icon from '../lib/ui/Icon.svelte';
  import { uuid } from '../lib/uuid';
  import { appSettings } from '../lib/state/settings.svelte';
  import type { Key } from '../lib/i18n';
  import { billingAmount, billingSaving, groupDigits, usdCents, MONTH_CHOICES, type AccountKind, type MethodCode } from '../lib/domain/billing';

  /** Subscription. MonCash / NatCash: price in gourdes. Binance Pay / Meru: price in US dollars at the BRH rate set by the admin.
   *  The business sends the money to the platform account, enters the transaction ID and a screenshot; an admin confirms.
   *  The server recomputes every amount (the payer never chooses it). */
  type Method = { code: MethodCode; label: string; account_number: string; account_name: string; instructions: string; account_kind?: AccountKind; currency?: 'HTG' | 'USD'; pay_link?: string; qr_path?: string };
  type Req = { id: string; plan: string; months: number; amount_htg: number; method: string; transaction_ref: string; status: 'pending' | 'approved' | 'rejected'; admin_note: string | null; created_at: string; currency?: 'HTG' | 'USD'; amount_usd_cents?: number | null };
  let plans = $state<PlanRow[]>([]), methods = $state<Method[]>([]), reqs = $state<Req[]>([]), loaded = $state(false), loadErr = $state('');
  let f = $state({ plan: 'basic', months: 1, method: '', phone: '', ref: '' }), err = $state(''), busy = $state(false);
  const ws = $derived(auth.workspace);
  const rate = $derived(appSettings.usdRate);
  const price = $derived(plans.find((p) => p.code === f.plan)?.price_htg ?? 0);
  const method = $derived(methods.find((m) => m.code === f.method));
  const isUsd = (m: Method | undefined) => m?.currency === 'USD';
  const kind = (m: Method): AccountKind => m.account_kind ?? 'phone';
  /** same formulas as the server: SQL billing_amount (3 months -5 %, 6 months -10 %, 12 months = 10) and usd_cents */
  const total = $derived(billingAmount(price, f.months));
  const htg = (n: number) => new Intl.NumberFormat(locale(), { maximumFractionDigits: 0 }).format(n).replace(/ /g, ' ') + ' HTG';
  const usd = (cents: number) => '$' + new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100) + ' USD';
  /** the amount to send with the chosen method, in its own currency */
  const due = (htgAmount: number) => (isUsd(method) && rate ? usd(usdCents(htgAmount, rate)) : htg(htgAmount));
  // dollar methods are offered only once the admin has entered the BRH rate
  const usable = $derived(methods.filter((m) => !isUsd(m) || !!rate));

  // proof photo (screenshot of the confirmation): compressed on the phone, then private upload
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
    void appSettings.load();
    const [p, m, r] = await Promise.all([
      supabase.from('plans').select('*').order('price_htg'),
      supabase.from('payment_methods').select('*').eq('active', true).order('sort'),   // '*': works before and after the newer columns exist
      supabase.from('payment_requests').select('*').order('created_at', { ascending: false }).limit(20)
    ]);
    if (p.error || m.error) { loadErr = errText(p.error ?? m.error); console.error('billing load', p.error ?? m.error); }
    plans = (p.data ?? []) as PlanRow[]; methods = (m.data ?? []) as Method[]; reqs = (r.data ?? []) as Req[];
    if (!usable.some((x) => x.code === f.method)) f.method = usable[0]?.code ?? '';
    if (!loaded && ws && ws.plan !== 'free') f.plan = ws.plan;   // renewing is the common case
    loaded = true;
  }
  $effect(() => { if (ui.online) void load(); });
  $effect(() => { if (loaded && !usable.some((x) => x.code === f.method)) f.method = usable[0]?.code ?? ''; });

  async function submit(e: SubmitEvent) {
    e.preventDefault(); err = '';
    if (!usable.length) { err = t('bl_no_methods'); return; }
    if (!method) { err = t('bl_pick_method'); return; }
    if (isUsd(method) ? f.phone.trim().length < 3 : !/^[\d\s+()-]{8,20}$/.test(f.phone.trim())) { err = t(isUsd(method) ? 'bl_e_sender' : 'bl_e_phone'); return; }
    if (isUsd(method) && !/^[A-Za-z0-9-]{4,40}$/.test(f.ref.trim())) { err = t('bl_e_ref'); return; }   // MonCash / NatCash: the proof photo is enough
    if (!proof || !ws) { err = t('e_proof_required'); return; }
    busy = true;
    try {
      const path = `${ws.id}/${uuid()}.jpg`;
      const up = await supabase.storage.from('payment-proofs').upload(path, proof, { contentType: 'image/jpeg', upsert: false });
      if (up.error) {
        console.error('proof upload', up.error);
        const m = up.error.message ?? '';
        // network trouble, or the server refused the file (permissions / size / type): never blame the network for a refusal
        throw /fetch|network/i.test(m) ? up.error : Object.assign(new Error('upload_refused'), { code: 'upload_refused', detail: m });
      }
      const { error } = await supabase.rpc('submit_payment', { p_plan: f.plan, p_months: f.months, p_method: f.method, p_phone: f.phone.trim(), p_ref: isUsd(method) ? f.ref.trim() : '', p_proof: path });
      if (error) { console.error('submit_payment', error); throw error; }
      ui.say(t('bl_sent')); f.ref = ''; proof = null; if (preview) URL.revokeObjectURL(preview); preview = ''; await load();
    } catch (x) { err = errText(x); } finally { busy = false; }
  }
  async function copy(text: string) {
    const k = method ? kind(method) : 'phone';
    try { await navigator.clipboard.writeText(k === 'email' ? text.trim() : text.replace(/\s/g, '')); ui.say(t(k === 'agent' ? 'bl_copy_code' : 'bl_copied')); } catch { /* clipboard blocked: the account stays visible */ }
  }
  /** public image of the Binance / Meru QR code published by the admin ('' when none) */
  const qrUrl = (m: Method | undefined) => (m?.qr_path ? supabase.storage.from('pay-qr').getPublicUrl(m.qr_path).data.publicUrl : '');
  // the payer cannot scan a QR shown on their own phone: they save it, then open it from the gallery in the Binance / Meru app
  async function saveQr(m: Method) {
    try {
      const r = await fetch(qrUrl(m)); if (!r.ok) throw new Error('qr');
      const { deliver } = await import('../lib/export/download');
      if ((await deliver(await r.blob(), `${m.code}-qr.png`, 'image/png')) === 'downloaded') ui.say(t('image_saved'));
    } catch (x) { ui.say((x as Error).message === 'open_in_browser' ? t('dl_open_browser') : t('e_generic')); }
  }
  const accountLabel = (m: Method): Key => ({ phone: 'bl_number', agent: 'bl_agent_code', pay_id: 'bl_pay_id', email: 'bl_meru_email' } as const)[kind(m)];
  // what each plan gives, for every kind of business (not only Ti Kanè and Sabotay)
  // the admin can write the advantages (per language); otherwise they are listed from the limits
  const features = (p: PlanRow) => (p.features?.[ui.lang]?.length ? p.features[ui.lang] as string[] : autoFeatures(p));
  const autoFeatures = (p: PlanRow) => [
    ...(p.code === 'free' ? [t('pf_trial')] : []),
    p.max_modules === 1 ? t('pf_modules_one') : (p.max_modules ?? 6) < 5 ? t('pf_modules_n', { n: p.max_modules ?? 0 }) : t('pf_modules_all'),
    t('pf_tk', { n: p.max_tikane_month }), t('pf_sb', { n: p.max_sabotay_month }),
    ...(['solidarite', 'kredi', 'epay', 'ekonomi'] as const).map((k) => { const n = moduleCap(p, k); return t(`pf_${k === 'solidarite' ? 'kes' : k}` as Key, { n: n === null ? t('pf_nolimit') : n }); }),
    t('pf_users', { n: p.max_users == null ? t('pf_nolimit') : p.max_users }),
    t('pf_receipts'), t('pf_reports'),
    p.offline_enabled ? t('pf_offline') : t('pf_online'),
    ...(p.participant_links ? [p.code === 'plus' ? t('pf_links_premium') : t('pf_links')] : []),
    ...(p.code !== 'free' ? [t('pf_stats')] : [])];
  const mname = (c: string) => methods.find((m) => m.code === c)?.label ?? ({ moncash: 'MonCash', natcash: 'NatCash', binance: 'Binance Pay', meru: 'Meru' } as Record<string, string>)[c] ?? c;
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
          {#if p.recommended}<span class="reco">{t('bl_recommended')}</span>{/if}
          <b>{p.name}</b>{#if p.tagline?.[ui.lang]}<small class="tagl">{p.tagline[ui.lang]}</small>{/if}<span class="price">{htg(p.price_htg)}<small> / {t('per_month')}</small></span>
          {#if rate}<span class="usd">{t('bl_usd_approx', { usd: usd(usdCents(p.price_htg, rate)) })}</span>{/if}
          <ul>{#each features(p) as x (x)}<li>{x}</li>{/each}</ul>
        </button>
      {/each}
      <div class="card plan ent"><b>{t('bl_enterprise')}</b><span class="price" style="font-size:16px">{t('bl_enterprise_cta')}</span>
        <p class="muted" style="margin:0 0 4px;font-size:13px">{t('bl_enterprise_d')}</p>
        <div style="display:flex;flex-wrap:wrap;gap:6px">
          {#if appSettings.whatsappLink}<a class="btn sm" href={appSettings.whatsappLink} target="_blank" rel="noopener">WhatsApp</a>{/if}
          {#if appSettings.value.support_email}<a class="btn sm" href={`mailto:${appSettings.value.support_email}?subject=BN%20Kapital%20Antrepriz`}>{t('bl_contact')}</a>{/if}
        </div></div>
    </div>
    <p class="muted ratenote">{t('pf_keep')}</p>
    {#if rate && appSettings.value.usd_rate_date}<p class="muted ratenote">{t('bl_rate_note', { rate: String(rate), date: formatDate(appSettings.value.usd_rate_date) })}</p>{/if}

    <form class="card" style="padding:16px;margin-top:14px" onsubmit={submit} novalidate>
      <h2 style="margin-top:0">{t('bl_pay')}</h2>
      {#if usable.length}
        <div class="mpick" role="radiogroup" aria-label={t('bl_method')}>
          {#each usable as m (m.code)}
            <label class:on={f.method === m.code}><input type="radio" bind:group={f.method} value={m.code} /><b>{m.label}</b><small>{isUsd(m) ? t('bl_cur_usd') : t('bl_cur_htg')}</small></label>
          {/each}
        </div>
      {/if}
      <label class="field"><span>{t('bl_months')}</span><select bind:value={f.months}>{#each MONTH_CHOICES as n (n)}<option value={n}>{t('bl_months_opt', { n })} · {due(billingAmount(price, n))}{#if billingSaving(price, n) > 0} ({t('bl_save', { amount: due(billingSaving(price, n)) })}){/if}</option>{/each}</select></label>
      <div class="totalrow"><span>{t('bl_total')}</span><b>{due(total)}</b>{#if isUsd(method)}<small>= {htg(total)}</small>{/if}</div>

      {#if method}
        <ol class="steps">
          {#if method.code === 'binance' || method.code === 'meru'}
            {@const p = method.code === 'binance' ? 'bn' : 'mr'}
            <li>{t(`${p}_s1` as Key)}</li>
            <li>{t(`${p}_s2` as Key)}
              {#if qrUrl(method)}<figure class="qr">
                <img src={qrUrl(method)} alt={t('bl_qr_alt', { method: method.label })} width="220" height="220" loading="lazy" />
                <button type="button" class="btn sm" onclick={() => saveQr(method!)}><Icon name="download" size={14} /> {t('bl_qr_save')}</button>
                <figcaption>{t('bl_scan_qr', { method: method.label })}</figcaption>
              </figure>{/if}
              {#if method.account_number}<div class="payto">
                <small>{t(accountLabel(method))} · {method.label}</small>
                <b class="code" class:mail={kind(method) === 'email'}>{groupDigits(kind(method), method.account_number)}</b>
                <button type="button" class="btn sm" onclick={() => copy(method!.account_number)}><Icon name="copy" size={14} /> {t('bl_copy')}</button>
              </div>{/if}
              {#if method.pay_link}<a class="btn {method.account_number ? 'sm' : 'primary'}" style="margin-top:8px" href={method.pay_link} target="_blank" rel="noopener noreferrer"><Icon name="link" size={14} /> {t('bl_open_link')}</a>{/if}</li>
            <li>{t(`${p}_s3` as Key, { amount: due(total) })}</li>
            <li>{t(`${p}_s4` as Key, { name: method.account_name })}</li>
            <li>{t(`${p}_s5` as Key)}</li>
          {:else}
            <li>{kind(method) === 'agent' ? t('bl_step1_agent', { amount: htg(total), method: method.label }) : t('bl_step1', { amount: htg(total), method: method.label })}
              <div class="payto">
                <small>{t(accountLabel(method))} · {method.label}</small>
                <b class="code">{groupDigits(kind(method), method.account_number)}</b>
                <button type="button" class="btn sm" onclick={() => copy(method!.account_number)}><Icon name="copy" size={14} /> {t('bl_copy')}</button>
                {#if method.account_name}<span class="acct"><small>{t('bl_account_name')}</small>{method.account_name}</span>{/if}
              </div>
              {#if kind(method) === 'agent' && method.account_name}<p class="muted" style="margin:6px 0 0;font-size:13px">{t('bl_check_name', { name: method.account_name })}</p>{/if}</li>
            <li>{t('bl_step2')}</li>
          {/if}
          <li>{t('bl_step3')}</li>
        </ol>
        {#if isUsd(method)}<p class="muted" style="font-size:12.5px;margin:0 0 8px">{t('bl_usd_fee_note')}</p>{/if}
        {#if method.instructions}<div class="banner" style="white-space:pre-wrap">{method.instructions}</div>{/if}
      {:else}<div class="banner warn">{t('bl_no_methods')}{#if appSettings.whatsappLink} <a href={appSettings.whatsappLink} target="_blank" rel="noopener">WhatsApp</a>{/if}{#if appSettings.value.support_email} · <a href={`mailto:${appSettings.value.support_email}`}>{appSettings.value.support_email}</a>{/if}</div>{/if}

      {#if isUsd(method)}
        <label class="field"><span>{method?.code === 'binance' ? t('bl_sender_binance') : t('bl_sender_meru')}</span><input bind:value={f.phone} maxlength="80" autocomplete="off" /></label>
        <label class="field"><span>{method?.code === 'binance' ? t('bl_ref_binance') : t('bl_ref_meru')}</span><input bind:value={f.ref} maxlength="40" autocapitalize="characters" /></label>
      {:else}
        <label class="field"><span>{t('bl_phone')}</span><input type="tel" inputmode="tel" bind:value={f.phone} maxlength="20" autocomplete="tel" /></label>
      {/if}
      <div class="field"><span>{t('bl_proof')}</span>
        <label class="proof" class:has={!!preview}>
          <input type="file" accept="image/*" onchange={pick} disabled={busy} />
          {#if preview}<img src={preview} alt={t('bl_proof')} /><span class="muted">{t('bl_proof_change')}</span>
          {:else}<Icon name="download" size={22} /><span>{proofBusy ? t('loading') : t('bl_proof_help')}</span>{/if}
        </label>
      </div>
      <div class="err" role="alert">{err}</div>
      <p class="muted legal">{t('bl_terms_pre')} <a href="#/legal/terms">{t('ab_terms')}</a> · <a href="#/legal/privacy">{t('ab_privacy')}</a></p>
      <button class="btn primary block" disabled={busy || proofBusy || !method}>{busy ? t('loading') : t('bl_submit', { amount: due(total) })}</button>
    </form>

    {#if reqs.length}
      <h2>{t('bl_history')}</h2>
      <div class="list">
        {#each reqs as r (r.id)}
          <div class="row"><div class="mid"><b>{r.plan.toUpperCase()} · {r.months} {t('bl_month_s')} · {r.currency === 'USD' && r.amount_usd_cents ? usd(r.amount_usd_cents) : htg(r.amount_htg)}</b>
            <span>{mname(r.method)}{#if !r.transaction_ref.startsWith('FOTO-')} · {r.transaction_ref}{/if} · {formatDate(r.created_at.slice(0, 10))}{#if r.admin_note} · {r.admin_note}{/if}</span></div>
            <span class="badge" class:off={r.status === 'rejected'} class:wait={r.status === 'pending'}>{t(`st_${r.status}` as Key)}</span></div>
        {/each}
      </div>
    {/if}
  {/if}
</div>

<style>
  .reco{position:absolute;top:-10px;right:12px;background:#f2c94c;color:#3b2a00;font-size:11.5px;font-weight:800;padding:3px 10px;border-radius:999px;letter-spacing:.02em}
  .tagl{display:block;font-size:12.5px;color:var(--mute);margin:2px 0 4px;font-weight:500}
  .usd{display:block;margin:-4px 0 4px;font-size:14px;font-weight:700;color:var(--mute);font-variant-numeric:tabular-nums}
  .ratenote{font-size:13px;line-height:1.45;margin:8px 2px 0}
  .mpick{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin:0 0 12px}
  .mpick label{position:relative;display:flex;flex-direction:column;gap:2px;padding:12px;border-radius:14px;border:2px solid var(--line);cursor:pointer;min-height:56px}
  .mpick label.on{border-color:var(--ok);box-shadow:var(--shadow-1)}
  .mpick label:focus-within{outline:2px solid var(--ok);outline-offset:2px}
  .mpick input{position:absolute;opacity:0;pointer-events:none}
  .mpick small{color:var(--mute);font-size:13px}
  .totalrow{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin:2px 0 10px}
  .totalrow b{font-size:24px;font-variant-numeric:tabular-nums}
  .totalrow small{color:var(--mute)}
  /* where to send the money: big, monospace, grouped digits (easy to read aloud at an agent's counter) */
  .payto{display:grid;grid-template-columns:1fr auto;align-items:center;gap:2px 12px;margin:8px 0 2px;padding:12px 14px;border-radius:16px;border:2px solid var(--ok);background:var(--card)}
  .payto small{grid-column:1/-1;color:var(--mute);font-size:12.5px;font-weight:600;text-transform:uppercase;letter-spacing:.04em}
  .payto .code{font:800 clamp(26px,8vw,34px)/1.15 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:.06em;overflow-wrap:anywhere}
  .payto .code.mail{font-size:clamp(17px,5vw,22px);letter-spacing:0}
  .payto .acct{grid-column:1/-1;display:flex;flex-direction:column;font-size:17px;font-weight:700;margin-top:6px}
  .payto .acct small{font-size:11px}
  .qr{display:flex;flex-direction:column;align-items:center;gap:8px;margin:10px 0 4px;padding:14px;border-radius:16px;border:2px solid var(--ok);background:#fff;color:#111}
  .qr img{width:min(220px,70vw);height:auto;aspect-ratio:1;object-fit:contain;image-rendering:pixelated}
  .qr figcaption{font-size:14px;font-weight:600;text-align:center;max-width:32ch}
  .legal{font-size:12.5px;margin:4px 0 10px}
  .ent{cursor:default;display:flex;flex-direction:column;gap:6px;align-items:flex-start}
</style>
