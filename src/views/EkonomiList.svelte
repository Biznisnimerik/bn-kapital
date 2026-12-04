<script lang="ts">
  import { auth } from '../lib/state/auth.svelte';
  import { live } from '../lib/data/live.svelte';
  import { t, ui, errText, locale } from '../lib/state/ui.svelte';
  import { ctx } from '../lib/state/ctx';
  import { supabase } from '../lib/supabase';
  import { openGoal, postInterest } from '../lib/data/savings';
  import { goalLocked, goalProgress, previousMonth, savBalance, MAX_RATE_BP, type PlanFreq, type SavAccount, type SavInterest } from '../lib/domain/savings';
  import { parseAmountToCents, formatMoney } from '../lib/domain/money';
  import { formatDate, haitiToday } from '../lib/domain/dates';
  import { router } from '../lib/router.svelte';
  import Dialog from '../lib/ui/Dialog.svelte';
  import PlanCap from '../lib/ui/PlanCap.svelte';
  import { capReached } from '../lib/domain/plans';
  import ModuleIcon from '../lib/ui/ModuleIcon.svelte';
  import Icon from '../lib/ui/Icon.svelte';
  import type { Client, Currency, Transaction } from '../lib/domain/types';

  /** Kès Ekonomi: one savings goal per account (school fees, a house, stock for the shop...).
   *  Built on the Epay ledger: same receipts, statement, interest and reversal rules (see EpayDetail, shared). */
  const goals = live(async () => (await auth.db!.savAccounts.toArray()).filter((a) => a.kind === 'goal'), [] as SavAccount[]);
  const interest = live(() => auth.db!.savInterest.toArray(), [] as SavInterest[]);
  const txs = live(() => auth.db!.transactions.where('sav_account_id').above('').toArray(), [] as Transaction[]);
  const clients = live(() => auth.db!.clients.toArray(), [] as Client[]);
  const today = haitiToday(), prev = previousMonth(today);
  let cur = $state<Currency>('HTG');
  const money = (c: number, k: Currency = cur) => formatMoney(c, k, locale());
  const name = (id: string) => clients.value.find((c) => c.id === id)?.name ?? '';
  const bal = (id: string) => savBalance(txs.value, id);

  // dashboard of the chosen currency: money saved, number of goals, goals reached, goals behind their plan
  const tot = $derived.by(() => {
    const mine = goals.value.filter((g) => g.currency === cur && g.status === 'active');
    const p = mine.map((g) => goalProgress(g, bal(g.id), today));
    return { saved: p.reduce((s, x) => s + x.saved, 0), target: p.reduce((s, x) => s + x.target, 0), n: mine.length,
      reached: p.filter((x) => x.reached).length, behind: p.filter((x) => x.onTrack === false).length };
  });
  let q = $state(''), filter = $state<'all' | 'active' | 'reached' | 'closed'>('active');
  const shown = $derived(goals.value.filter((g) => {
    const s = q.trim().toLowerCase();
    if (s && !name(g.client_id).toLowerCase().includes(s) && !g.account_no.toLowerCase().includes(s) && !(g.goal_name ?? '').toLowerCase().includes(s)) return false;
    const reached = goalProgress(g, bal(g.id), today).reached;
    return filter === 'all' || (filter === 'closed' ? g.status === 'closed' : g.status === 'active' && (filter === 'reached' ? reached : !reached));
  }).sort((a, b) => (a.target_date ?? '9999').localeCompare(b.target_date ?? '9999') || name(a.client_id).localeCompare(name(b.client_id))));
  const needsPost = $derived(goals.value.some((a) => a.status === 'active' && a.rate_bp > 0 && a.opened_at.slice(0, 7) <= prev && !interest.value.some((i) => i.account_id === a.id && i.month === prev)));

  // ---- new goal
  type Form = { client: string; currency: Currency; goal: string; target: string; date: string; freq: '' | PlanFreq; plan: string; locked: boolean; rate: string; min: string; note: string };
  const blank = (): Form => ({ client: '', currency: 'HTG', goal: '', target: '', date: '', freq: '', plan: '', locked: false, rate: '0', min: '', note: '' });
  let open = $state(false), busy = $state(false), err = $state(''), f = $state<Form>(blank());
  /** open items vs the plan's limit inside this module (the server enforces it too) */
  const capUsed = $derived(goals.value.filter((x) => x.status === 'active').length);
  const capFull = $derived(capReached(auth.plan, 'ekonomi', capUsed));
  function show() { if (capFull) return; f = blank(); err = ''; open = true; }
  // live preview: what the client must put aside per period to reach the goal on time
  const preview = $derived.by(() => {
    const target = parseAmountToCents(f.target);
    if (!target || !f.date || f.date <= today) return null;
    const fake = { kind: 'goal', target_cents: target, target_date: f.date, plan_freq: f.freq || 'monthly', plan_cents: null } as unknown as SavAccount;
    return goalProgress(fake, 0, today);
  });
  const perLabel = (fr: string) => t(fr === 'daily' ? 'ek_per_day' : fr === 'weekly' ? 'ek_per_week' : 'ek_per_month');
  async function submit(e: SubmitEvent) {
    e.preventDefault(); err = '';
    const target = parseAmountToCents(f.target), plan = f.freq ? parseAmountToCents(f.plan) : null;
    const rateBp = Math.round(Number(f.rate.replace(',', '.')) * 100), min = f.min.trim() ? parseAmountToCents(f.min) : 0;
    if (!f.client) { err = t('e_invalid_input'); return; }
    if (f.goal.trim().length < 2) { err = t('ek_e_name'); return; }
    if (!target) { err = t('e_invalid_amount'); return; }
    if (f.date && f.date <= today) { err = t('e_invalid_date'); return; }
    if (f.locked && !f.date) { err = t('ek_e_lock_date'); return; }
    if (f.freq && !plan) { err = t('e_invalid_amount'); return; }
    if (!(rateBp >= 0 && rateBp <= MAX_RATE_BP) || min === null) { err = t('e_invalid_input'); return; }
    busy = true;
    try {
      const a = await openGoal(ctx(), supabase, { clientId: f.client, currency: f.currency, goalName: f.goal, target, targetDate: f.date || null,
        planFreq: f.freq || null, planCents: f.freq ? plan : null, locked: f.locked, rateBp, minInterest: min, note: f.note });
      open = false; router.go(`/ekonomi/${a.id}`);
    } catch (x) { err = errText(x); } finally { busy = false; }
  }
  let askPost = $state(false);
  async function doPost() {
    askPost = false; busy = true;
    try { const n = await postInterest(ctx(), supabase, prev); ui.say(n ? t('ep_posted', { month: prev, n }) : t('ep_already_posted', { month: prev })); }
    catch (x) { ui.say(errText(x)); } finally { busy = false; }
  }
  const FILTERS = [['active', 'ek_f_active'], ['reached', 'ek_f_reached'], ['closed', 'ek_f_closed'], ['all', 'ek_f_all']] as const;
</script>

<section class="hero-card">
  <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
    <b style="font-size:15px">{t('ek_total')}</b>
    <div class="chips">{#each ['HTG', 'USD'] as c (c)}<button type="button" aria-pressed={cur === c} onclick={() => (cur = c as Currency)}>{c}</button>{/each}</div>
  </div>
  <div class="big" style="margin-top:6px">{money(tot.saved)}</div>
  {#if tot.target}<div class="hbar" aria-hidden="true"><i style:width={`${Math.min(100, Math.floor((tot.saved * 100) / tot.target))}%`}></i></div>{/if}
  <div class="mini">
    <div><span>{t('ek_goals')}</span><b>{tot.n}</b></div>
    <div><span>{t('ek_all_targets')}</span><b>{money(tot.target)}</b></div>
    <div><span>{t('ek_f_reached')}</span><b>{tot.reached}</b></div>
    <div><span>{t('ek_behind_n')}</span><b>{tot.behind}</b></div>
  </div>
</section>
<p class="muted intro">{t('ek_intro')}</p>

{#if needsPost}
  <div class="card post">
    <div><b>{t('ep_post', { month: prev })}</b><small class="muted">{t('ep_post_help')}</small></div>
    <button class="btn primary" disabled={busy || !ui.online} onclick={() => (askPost = true)}>{t('ep_post', { month: prev })}</button>
  </div>
{/if}

<div class="bar2">
  <input class="search" type="search" bind:value={q} placeholder={`${t('r_person')} / ${t('ek_goal')} / EK-…`} aria-label={t('r_person')} />
  <button class="btn primary" onclick={show} disabled={capFull} aria-describedby={capFull ? 'cap-ekonomi' : undefined}>+ {t('ek_new')}</button>
</div>
<PlanCap kind="ekonomi" used={capUsed} />
<div class="chips fil" role="group" aria-label={t('ek_goals')}>
  {#each FILTERS as [v, k] (v)}<button type="button" aria-pressed={filter === v} onclick={() => (filter = v)}>{t(k)}</button>{/each}
</div>

{#if shown.length}
  <div class="glist">
    {#each shown as g (g.id)}
      {@const p = goalProgress(g, bal(g.id), today)}
      <button class="card gcard" class:closed={g.status === 'closed'} onclick={() => router.go(`/ekonomi/${g.id}`)}>
        <div class="gh">
          <div class="gt"><b>{g.goal_name}</b><span>{name(g.client_id)} · <span class="no">{g.account_no}</span></span></div>
          {#if g.status === 'closed'}<span class="badge off">{t('ep_closed')}</span>
          {:else if p.reached}<span class="badge">{t('ek_reached')}</span>
          {:else if goalLocked(g, p.saved, today)}<span class="badge wait"><Icon name="lock" size={12} /> {t('ek_locked')}</span>{/if}
        </div>
        <div class="gbar" aria-hidden="true"><i style:width={`${p.pct}%`} class:done={p.reached}></i></div>
        <div class="gf">
          <span><b>{money(p.saved, g.currency)}</b> / {money(p.target, g.currency)}</span>
          <span>{p.pct} %{#if g.target_date && !p.reached} · {formatDate(g.target_date)}{/if}</span>
        </div>
        {#if p.onTrack === false && g.status === 'active'}<small class="behind">{t('ek_behind')}</small>{/if}
      </button>
    {/each}
  </div>
{:else}<div class="empty emp"><ModuleIcon code="ekonomi" size={36} /><span>{goals.value.length ? t('ek_none_filter') : t('ek_none')}</span></div>{/if}

<Dialog {open} title={t('ek_new')} onclose={() => (open = false)}>
  <form onsubmit={submit} novalidate>
    <label class="field"><span>{t('r_person')}</span><select bind:value={f.client}><option value="" disabled>{t('tk_pick')}</option>{#each clients.value.filter((c) => c.status === 'active') as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
    <label class="field"><span>{t('ek_goal')}</span><input bind:value={f.goal} maxlength="60" placeholder={t('ek_goal_ph')} /></label>
    <div class="row2">
      <label class="field"><span>{t('ek_target')}</span><input inputmode="decimal" bind:value={f.target} maxlength="14" /></label>
      <label class="field"><span>{t('tk_currency')}</span><select bind:value={f.currency}><option>HTG</option><option>USD</option></select></label>
    </div>
    <label class="field"><span>{t('ek_target_date')} <small class="muted">({t('ek_optional')})</small></span><input type="date" bind:value={f.date} min={today} /></label>
    <div class="row2">
      <label class="field"><span>{t('ek_plan')}</span><select bind:value={f.freq}><option value="">{t('ek_plan_none')}</option><option value="daily">{t('ek_daily')}</option><option value="weekly">{t('ek_weekly')}</option><option value="monthly">{t('ek_monthly')}</option></select></label>
      {#if f.freq}<label class="field"><span>{t('ek_plan_amount')}</span><input inputmode="decimal" bind:value={f.plan} maxlength="12" /></label>{/if}
    </div>
    {#if preview && preview.perPeriod}<p class="hint">{t('ek_preview', { amount: formatMoney(preview.perPeriod, f.currency, locale()), per: perLabel(f.freq || 'monthly') })}</p>{/if}
    <label class="lockopt"><input type="checkbox" bind:checked={f.locked} /><span><b>{t('ek_lock')}</b><small class="muted">{t('ek_lock_help')}</small></span></label>
    <div class="row2">
      <label class="field"><span>{t('ep_rate')}</span><input inputmode="decimal" bind:value={f.rate} maxlength="5" /></label>
      {#if Number(f.rate.replace(',', '.')) > 0}<label class="field"><span>{t('ep_min')}</span><input inputmode="decimal" bind:value={f.min} maxlength="12" placeholder="0" /></label>{/if}
    </div>
    <label class="field"><span>{t('ep_note')}</span><input bind:value={f.note} maxlength="200" /></label>
    {#if !ui.online}<div class="banner warn">{t('sol_online_only')}</div>{/if}
    <div class="err" role="alert">{err}</div>
    <div class="bar"><button class="btn" type="button" onclick={() => (open = false)}>{t('cancel')}</button><button class="btn primary" disabled={busy || !ui.online || !f.client}>{t('ek_new')}</button></div>
  </form>
</Dialog>

<Dialog open={askPost} title={t('ep_post', { month: prev })} onclose={() => (askPost = false)}>
  <p class="muted">{t('ep_post_confirm', { month: prev })}</p>
  <p class="muted" style="font-size:13.5px">{t('ep_post_help')}</p>
  <div class="bar"><button class="btn" onclick={() => (askPost = false)}>{t('cancel')}</button><button class="btn primary" onclick={doPost}>{t('confirm')}</button></div>
</Dialog>

<style>
  .intro{margin:12px 0 4px;font-size:14px;line-height:1.55;max-width:75ch}
  .hbar{height:8px;border-radius:999px;background:rgba(255,255,255,.18);overflow:hidden;margin:10px 0 4px}
  .hbar i{display:block;height:100%;background:#f2c94c;border-radius:inherit}
  .post{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:14px;margin-top:10px;border:2px solid var(--ok)}
  .post div{display:flex;flex-direction:column;gap:4px;flex:1 1 240px}
  .post small{font-size:13px;line-height:1.45}
  .bar2{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:10px}
  .search{flex:1 1 200px;min-height:44px}
  .fil{margin:10px 0 4px;flex-wrap:wrap}
  .glist{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:10px;margin-top:10px}
  .gcard{display:flex;flex-direction:column;gap:8px;text-align:left;padding:14px;font:inherit;color:inherit;cursor:pointer;border:1.5px solid var(--line)}
  .gcard:focus-visible{outline:3px solid var(--ok);outline-offset:2px}
  .gcard.closed{opacity:.6}
  .gh{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}
  .gt{display:flex;flex-direction:column;gap:2px;min-width:0}
  .gt b{font-size:16.5px;overflow-wrap:anywhere}
  .gt span{font-size:13px;color:var(--mute)}
  .no{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-weight:700;color:var(--ink)!important}
  .badge{display:inline-flex;gap:4px;align-items:center;white-space:nowrap}
  .gbar{height:10px;border-radius:999px;background:var(--line);overflow:hidden}
  .gbar i{display:block;height:100%;border-radius:inherit;background:var(--ok)}
  .gbar i.done{background:linear-gradient(90deg,var(--ok),#f2c94c)}
  .gf{display:flex;justify-content:space-between;gap:8px;font-size:14px;font-variant-numeric:tabular-nums;color:var(--mute)}
  .gf b{color:var(--ink)}
  .behind{color:var(--err);font-weight:600;font-size:13px}
  .hint{margin:-4px 0 10px;font-size:14px;font-weight:600;color:var(--ok)}
  .lockopt{display:flex;gap:10px;align-items:flex-start;padding:12px;border-radius:14px;border:1.5px solid var(--line);margin:4px 0 12px;cursor:pointer}
  .lockopt input{margin-top:3px;width:20px;height:20px;flex:none}
  .lockopt span{display:flex;flex-direction:column;gap:2px}
  .lockopt small{font-size:13px;line-height:1.45}
  .emp{display:flex;flex-direction:column;align-items:center;gap:10px;color:var(--mute)}
</style>
