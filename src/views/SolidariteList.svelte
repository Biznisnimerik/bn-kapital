<script lang="ts">
  import RulesInput from '../lib/ui/RulesInput.svelte';
  import { auth } from '../lib/state/auth.svelte';
  import { live } from '../lib/data/live.svelte';
  import { t, errText, locale } from '../lib/state/ui.svelte';
  import { ctx } from '../lib/state/ctx';
  import { isClosed } from '../lib/data/repo';
  import { createFund } from '../lib/data/solidarity';
  import { fundBalance, SOL_EVENTS } from '../lib/domain/solidarity';
  import { parseAmountToCents, formatMoney } from '../lib/domain/money';
  import { haitiToday, isValidDate } from '../lib/domain/dates';
  import { freqLabel } from '../lib/ui/format';
  import { router } from '../lib/router.svelte';
  import Dialog from '../lib/ui/Dialog.svelte';
  import PlanCap from '../lib/ui/PlanCap.svelte';
  import { capReached } from '../lib/domain/plans';
  import ModuleIcon from '../lib/ui/ModuleIcon.svelte';
  import type { Key } from '../lib/i18n';
  import type { Currency, Frequency, SolEvent, SolFund, SolMember, SolRequest, Transaction } from '../lib/domain/types';

  const funds = live(() => auth.db!.funds.toArray(), [] as SolFund[]);
  const members = live(() => auth.db!.solMembers.toArray(), [] as SolMember[]);
  const requests = live(() => auth.db!.solRequests.toArray(), [] as SolRequest[]);
  const txs = live(() => auth.db!.transactions.where('fund_id').above('').toArray(), [] as Transaction[]);
  let open = $state(false), busy = $state(false), err = $state('');
  const blank = () => ({ name: '', amount: '', currency: 'HTG' as Currency, freq: 'monthly' as Frequency, days: '', start: haitiToday(), end: '',
    waiting: '0', approvals: '2', maxAid: '', events: ['deces', 'maladi', 'aksidan', 'dife', 'katastwof'] as SolEvent[], rules: '' });
  let f = $state(blank());
  /** open items vs the plan's limit inside this module (the server enforces it too) */
  const capUsed = $derived(funds.value.filter((x) => !x.end_date || x.end_date >= haitiToday()).length);
  const capFull = $derived(capReached(auth.plan, 'solidarite', capUsed));
  function show() { if (capFull) return; f = blank(); err = ''; open = true; }
  function toggleEvent(e: SolEvent) { f.events = f.events.includes(e) ? f.events.filter((x) => x !== e) : [...f.events, e]; }
  async function submit(ev: SubmitEvent) {
    ev.preventDefault(); err = '';
    const amount = parseAmountToCents(f.amount), days = Number(f.days), waiting = Number(f.waiting), approvals = Number(f.approvals);
    const maxAid = f.maxAid.trim() ? parseAmountToCents(f.maxAid) : null;
    if (f.name.trim().length < 2) err = t('e_invalid_name');
    else if (!amount) err = t('e_invalid_amount');
    else if (f.freq === 'custom' && !(Number.isInteger(days) && days >= 1 && days <= 365)) err = t('e_invalid_input');
    else if (!isValidDate(f.start) || (f.end && (!isValidDate(f.end) || f.end < f.start))) err = t('e_date');
    else if (!(Number.isInteger(waiting) && waiting >= 0 && waiting <= 365) || !(Number.isInteger(approvals) && approvals >= 1 && approvals <= 9)) err = t('e_invalid_input');
    else if (f.maxAid.trim() && !maxAid) err = t('e_invalid_amount');
    else if (!f.events.length) err = t('e_invalid_input');
    if (err) return;
    busy = true;
    try {
      const x = await createFund(ctx(), { name: f.name, currency: f.currency, contribution_cents: amount as number, frequency: f.freq, frequency_days: f.freq === 'custom' ? days : null,
        start_date: f.start, end_date: f.end || null, waiting_days: waiting, approvals_required: approvals, max_aid_cents: maxAid, events: SOL_EVENTS.filter((e) => f.events.includes(e)), rules: f.rules.trim() });
      open = false; router.go(`/kes/${x.id}`);
    } catch (x) { err = errText(x); } finally { busy = false; }
  }
  const money = (c: number, cur: Currency) => formatMoney(c, cur, locale());
</script>

<p class="muted intro">{t('sol_intro')}</p>
<div style="display:flex;justify-content:flex-end;margin:6px 0">
  <button class="btn primary" onclick={show} disabled={capFull} aria-describedby={capFull ? 'cap-solidarite' : undefined}>+ {t('sol_new')}</button>
</div>
<PlanCap kind="solidarite" used={capUsed} />
{#if funds.value.length}
  <div class="grid" style="margin-top:10px">
    {#each funds.value as x (x.id)}
      {@const mine = members.value.filter((m) => m.fund_id === x.id && m.status === 'active')}
      {@const waiting = requests.value.filter((r) => r.fund_id === x.id && (r.status === 'submitted' || r.status === 'verified' || r.status === 'approved')).length}
      <button class="card tile" onclick={() => router.go(`/kes/${x.id}`)}>
        <b>{x.name}</b>{#if isClosed(x, haitiToday())}<span class="badge off">{t('closed')}</span>{/if}<span class="badge">{freqLabel(x.frequency, x.frequency_days)}</span>
        <div class="bal">{money(fundBalance(txs.value, x.id), x.currency)}</div>
        <small>{money(x.contribution_cents, x.currency)} / {t('sol_members').toLowerCase()} · {mine.length} {t('sol_members').toLowerCase()}{#if waiting}&nbsp;·&nbsp;<span class="due">{waiting} {t('sol_requests').toLowerCase()}</span>{/if}</small>
      </button>
    {/each}
  </div>
{:else}
  <div class="empty emp"><ModuleIcon code="solidarite" size={36} /><span>{t('sol_none')}</span></div>
{/if}

<Dialog {open} title={t('sol_new')} onclose={() => (open = false)}>
  <form onsubmit={submit} novalidate>
    <label class="field"><span>{t('tk_name')}</span><input bind:value={f.name} maxlength="60" placeholder="Kès Solidarite Lakou" /></label>
    <div class="row2"><label class="field"><span>{t('sol_contrib')}</span><input inputmode="decimal" bind:value={f.amount} maxlength="12" /></label><label class="field"><span>{t('tk_currency')}</span><select bind:value={f.currency}><option>HTG</option><option>USD</option></select></label></div>
    <div class="row2"><label class="field"><span>{t('tk_freq')}</span><select bind:value={f.freq}><option value="daily">{t('f_daily')}</option><option value="weekly">{t('f_weekly')}</option><option value="monthly">{t('f_monthly')}</option><option value="custom">{t('f_custom')}</option></select></label>
      {#if f.freq === 'custom'}<label class="field"><span>{t('tk_custom_days')}</span><input inputmode="numeric" bind:value={f.days} maxlength="3" /></label>{/if}</div>
    <div class="row2"><label class="field"><span>{t('tk_start')}</span><input type="date" bind:value={f.start} /></label><label class="field"><span>{t('tk_end')}</span><input type="date" bind:value={f.end} /></label></div>
    <fieldset class="evs"><legend>{t('sol_events')}</legend>
      {#each SOL_EVENTS as e (e)}<label class="ev" class:on={f.events.includes(e)}><input type="checkbox" checked={f.events.includes(e)} onchange={() => toggleEvent(e)} />{t(`ev_${e}` as Key)}</label>{/each}
    </fieldset>
    <div class="row2">
      <label class="field"><span>{t('sol_approvals')}</span><input inputmode="numeric" bind:value={f.approvals} maxlength="1" /></label>
      <label class="field"><span>{t('sol_waiting')}</span><input inputmode="numeric" bind:value={f.waiting} maxlength="3" /></label>
    </div>
    <p class="muted hint">{t('sol_waiting_help')}</p>
    <label class="field"><span>{t('sol_max_aid')}</span><input inputmode="decimal" bind:value={f.maxAid} maxlength="12" /></label>
    <RulesInput bind:value={f.rules} label={t('tk_rules')} />
    <div class="err" role="alert">{err}</div>
    <div class="bar"><button class="btn" type="button" onclick={() => (open = false)}>{t('cancel')}</button><button class="btn primary" disabled={busy}>{t('save')}</button></div>
  </form>
</Dialog>

<style>
  .intro{margin:0 0 4px;font-size:14.5px;line-height:1.55;max-width:70ch}
  .bal{font-size:26px;font-weight:800;letter-spacing:-.01em;margin-top:8px;font-variant-numeric:tabular-nums}
  .due{color:var(--warn);font-weight:700}
  .emp{display:flex;flex-direction:column;align-items:center;gap:10px;color:var(--mute)}
  .evs{border:0;padding:0;margin:4px 0 10px;display:flex;flex-wrap:wrap;gap:6px}
  .evs legend{font-size:13px;font-weight:600;margin-bottom:6px;padding:0}
  .ev{display:inline-flex;align-items:center;gap:6px;padding:8px 12px;border-radius:999px;border:1.5px solid var(--line);font-size:14px;cursor:pointer;min-height:40px}
  .ev.on{border-color:var(--ok);background:var(--sage);color:var(--forest)}
  .ev input{position:absolute;opacity:0;pointer-events:none}
  .ev:focus-within{outline:2px solid var(--ok);outline-offset:2px}
  .hint{font-size:13px;margin:-4px 0 10px;line-height:1.45}
</style>
