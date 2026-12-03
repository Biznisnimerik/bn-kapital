<script lang="ts">
  import RulesInput from '../lib/ui/RulesInput.svelte';
  import { auth } from '../lib/state/auth.svelte';
  import { live } from '../lib/data/live.svelte';
  import { t, ui, errText, locale } from '../lib/state/ui.svelte';
  import { ctx } from '../lib/state/ctx';
  import { createSession, isClosed } from '../lib/data/repo';
  import { parseAmountToCents, formatMoney } from '../lib/domain/money';
  import { haitiToday, haitiMonth, isValidDate } from '../lib/domain/dates';
  import { router } from '../lib/router.svelte';
  import Dialog from '../lib/ui/Dialog.svelte';
  import FeeFields from '../lib/ui/FeeFields.svelte';
  import { blankFee, parseFee, feeText } from '../lib/ui/fee';
  import type { Currency, Frequency, TikaneMember, TikaneSession, Transaction } from '../lib/domain/types';
  const sessions = live(() => auth.db!.sessions.toArray(), [] as TikaneSession[]);
  const members = live(() => auth.db!.members.toArray(), [] as TikaneMember[]);
  const txs = live(() => auth.db!.transactions.toArray(), [] as Transaction[]);
  const created = $derived(sessions.value.filter((s) => haitiMonth(Date.parse(s.created_at)) === haitiMonth(Date.now())).length);
  const max = $derived(auth.plan?.max_tikane_month ?? 1);
  let open = $state(false), busy = $state(false), err = $state('');
  const blank = () => ({ name: '', kind: 'fixed' as 'fixed' | 'increasing', base: '', currency: 'HTG' as Currency, target: '31', freq: 'daily' as Frequency, days: '', start: haitiToday(), end: '', wdp: 'any' as 'any' | 'completed' | 'date', wdd: '', rules: '', fee: blankFee() });
  let f = $state(blank());
  function show() { f = blank(); err = ''; open = true; }
  async function submit(e: SubmitEvent) {
    e.preventDefault(); err = '';
    const base = parseAmountToCents(f.base), target = Number(f.target), days = Number(f.days), fee = parseFee(f.fee, target);
    if (f.name.trim().length < 2) err = t('e_invalid_name');
    else if (!base) err = t('e_invalid_amount');
    else if (!(Number.isInteger(target) && target >= 1 && target <= 366)) err = t('e_invalid_input');
    else if (f.freq === 'custom' && !(Number.isInteger(days) && days >= 1 && days <= 365)) err = t('e_invalid_input');
    else if (!isValidDate(f.start) || (f.end && (!isValidDate(f.end) || f.end < f.start)) || (f.wdp === 'date' && !isValidDate(f.wdd))) err = t('e_date');
    else if (!fee) err = t('e_invalid_fee');
    if (err || !fee) return;
    busy = true;
    try {
      const s = await createSession(ctx(), { name: f.name, kind: f.kind, base_cents: base as number, currency: f.currency, deposits_target: target, frequency: f.freq, frequency_days: f.freq === 'custom' ? days : null,
        start_date: f.start, end_date: f.end || null, withdrawal_policy: f.wdp, withdrawal_date: f.wdp === 'date' ? f.wdd : null, rules: f.rules.trim(), ...fee });
      open = false; router.go(`/tikane/${s.id}`);
    } catch (x) { err = errText(x); } finally { busy = false; }
  }
  const total = (id: string) => txs.value.filter((x) => x.session_id === id).reduce((a, x) => a + x.effect_cents, 0);
</script>

<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:6px">
  <span class="muted">{t('tk_quota', { n: created, max })}</span>
  <button class="btn primary" onclick={show}>+ {t('tk_new')}</button>
</div>
{#if sessions.value.length}
  <div class="grid" style="margin-top:10px">
    {#each sessions.value as s (s.id)}
      <button class="card tile" onclick={() => router.go(`/tikane/${s.id}`)}>
        <b>{s.name}</b>{#if isClosed(s, haitiToday())}<span class="badge off">{t('closed')}</span>{/if}<span class="badge">{s.kind === 'fixed' ? t('tk_fixed') : t('tk_increasing')}</span>
        <small>{formatMoney(s.base_cents, s.currency, locale())} · {t('fee_short')}: {feeText(s, s.currency, 'tk')} · {members.value.filter((m) => m.session_id === s.id).length} {t('tk_members').toLowerCase()} · {formatMoney(total(s.id), s.currency, locale())}</small>
      </button>
    {/each}
  </div>
{:else}<div class="empty">{t('tk_none')}</div>{/if}

<Dialog {open} title={t('tk_new')} onclose={() => (open = false)}>
  <form onsubmit={submit} novalidate>
    <label class="field"><span>{t('tk_name')}</span><input bind:value={f.name} maxlength="60" /></label>
    <label class="field"><span>{t('tk_kind')}</span><select bind:value={f.kind}><option value="fixed">{t('tk_fixed')}: {t('tk_fixed_d')}</option><option value="increasing">{t('tk_increasing')}: {t('tk_inc_d')}</option></select></label>
    <div class="row2"><label class="field"><span>{t('tk_base')}</span><input inputmode="decimal" bind:value={f.base} maxlength="12" /></label><label class="field"><span>{t('tk_currency')}</span><select bind:value={f.currency}><option>HTG</option><option>USD</option></select></label></div>
    <label class="field"><span>{t('tk_target')}</span><input inputmode="numeric" bind:value={f.target} maxlength="3" /></label>
    <div class="row2"><label class="field"><span>{t('tk_freq')}</span><select bind:value={f.freq}><option value="daily">{t('f_daily')}</option><option value="weekly">{t('f_weekly')}</option><option value="monthly">{t('f_monthly')}</option><option value="custom">{t('f_custom')}</option></select></label>
      {#if f.freq === 'custom'}<label class="field"><span>{t('tk_custom_days')}</span><input inputmode="numeric" bind:value={f.days} maxlength="3" /></label>{/if}</div>
    <div class="row2"><label class="field"><span>{t('tk_start')}</span><input type="date" bind:value={f.start} /></label><label class="field"><span>{t('tk_end')}</span><input type="date" bind:value={f.end} /></label></div>
    <div class="row2"><label class="field"><span>{t('tk_wd')}</span><select bind:value={f.wdp}><option value="any">{t('wd_any')}</option><option value="completed">{t('wd_done')}</option><option value="date">{t('wd_date')}</option></select></label>
      {#if f.wdp === 'date'}<label class="field"><span>{t('wd_date_label')}</span><input type="date" bind:value={f.wdd} /></label>{/if}</div>
    <FeeFields bind:fee={f.fee} ctx="tk" />
    <RulesInput bind:value={f.rules} label={t('tk_rules')} />
    <div class="err" role="alert">{err}</div>
    <div class="bar"><button class="btn" type="button" onclick={() => (open = false)}>{t('cancel')}</button><button class="btn primary" disabled={busy}>{t('save')}</button></div>
  </form>
</Dialog>
