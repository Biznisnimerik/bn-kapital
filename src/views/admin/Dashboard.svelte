<script lang="ts">
  import { a } from './i18n';
  import AIcon from './AIcon.svelte';
  import { adminData, htg, num, cents, pct, delta, monthLabel, dayLabel, type PlanCode } from './lib.svelte';
  import BarChart from './BarChart.svelte';
  import Tick from './Tick.svelte';
  import { auth } from '../../lib/state/auth.svelte';
  import { locale } from '../../lib/state/ui.svelte';
  const s = $derived(adminData.stats);
  const months = $derived((s?.months ?? []).map((m) => ({ label: monthLabel(m.month), ...m })));
  const days = $derived(s?.days ?? []);
  const plans: { code: PlanCode; name: string; color: string }[] = [
    { code: 'free', name: 'Free', color: 'var(--a-s1)' }, { code: 'basic', name: 'Basic', color: 'var(--a-s2)' }, { code: 'pro', name: 'Pro', color: 'var(--a-s4)' }, { code: 'plus', name: 'Plus', color: 'var(--a-s3)' }];
  const trend = (now: number, before: number) => { const d = delta(now, before); return { d, cls: d > 0 ? 'up' : d < 0 ? 'down' : '' }; };
  const money = (o: Record<string, number> | undefined) => Object.entries(o ?? {}).filter(([, v]) => Number(v) !== 0).map(([c, v]) => cents(v, c));
  const hour = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'America/Port-au-Prince' }));
  const hello = a(hour < 12 ? 'hi_m' : hour < 18 ? 'hi_a' : 'hi_e');
  const name = (auth.session?.user.email ?? '').split('@')[0];
  const today = new Date().toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Port-au-Prince' });
  const topMax = $derived(Math.max(1, ...(s?.top ?? []).map((x) => x.transactions)));
</script>

{#if s}
  {@const rev = trend(s.revenue_month_htg, s.revenue_last_month_htg)}
  {@const sign = trend(s.new_this_month, s.new_last_month)}
  {@const txm = trend(s.tx_this_month, s.tx_last_month)}
  <section class="hero2" aria-label={a('nav_dash')}>
    <div class="hero2-deco" aria-hidden="true"><i class="ring r1"></i><i class="ring r2"></i><i class="ring r3"></i></div>
    <div class="hero2-txt">
      <h2>{hello}{name ? ', ' + name : ''}</h2>
      <p>{a('hero_sub')} <span class="when">{today}</span></p>
    </div>
    <div class="hero2-nums">
      <div><span>{a('k_active7')}</span><b><Tick value={s.active_7d} fmt={num} /></b></div>
      <div><span>{a('k_clients')}</span><b><Tick value={s.clients} fmt={num} /></b></div>
      <div><span>{a('k_tx')} · {a('k_tx_month')}</span><b><Tick value={s.tx_this_month} fmt={num} /></b></div>
    </div>
  </section>

  <div class="kgrid stagger">
    <a class="kpi2 hl" href="#/admin/payments"><span class="l"><i class="kic"><AIcon name="trend" size={15} /></i>{a('k_rev_month')}</span><span class="v"><Tick value={s.revenue_month_htg} fmt={htg} /></span>
      <span class="s"><span class={rev.cls}>{rev.d > 0 ? '+' : ''}{rev.d}%</span> {a('k_mrr')} · {a('k_rev_total')} {htg(s.revenue_total_htg)}</span></a>
    <a class="kpi2" href="#/admin/businesses"><span class="l"><i class="kic"><AIcon name="building" size={15} /></i>{a('k_businesses')}</span><span class="v"><Tick value={s.businesses} fmt={num} /></span>
      <span class="s"><b>+{num(s.new_this_month)}</b> {a('k_new')} <span class={sign.cls}>({sign.d > 0 ? '+' : ''}{sign.d}%)</span></span></a>
    <a class="kpi2" href="#/admin/businesses?status=paid"><span class="l"><i class="kic"><AIcon name="badge" size={15} /></i>{a('k_paid')}</span><span class="v"><Tick value={s.active_paid} fmt={num} /></span>
      <span class="s">{pct(s.ever_paid, s.businesses)}% {a('k_conv')}</span></a>
    <a class="kpi2" href="#/admin/businesses?status=trial"><span class="l"><i class="kic"><AIcon name="hourglass" size={15} /></i>{a('k_trial')}</span><span class="v"><Tick value={s.trial_running} fmt={num} /></span>
      <span class="s">{num(s.trial_over)} {a('k_trial_over')}</span></a>
    <div class="kpi2"><span class="l"><i class="kic"><AIcon name="pulse" size={15} /></i>{a('k_active30')}</span><span class="v"><Tick value={s.active_30d} fmt={num} /></span>
      <span class="s">{num(s.active_7d)} {a('k_active7')}</span></div>
    <a class="kpi2" href="#/admin/payments"><span class="l"><i class="kic"><AIcon name="clock" size={15} /></i>{a('k_pending')}</span><span class="v"><Tick value={s.pending_payments} fmt={num} /></span>
      <span class="s">{htg(s.pending_htg)}</span></a>
  </div>

  <div class="cols stagger">
    <section class="apanel c8"><BarChart title={a('ch_revenue')} data={months.map((m) => ({ label: m.label, value: m.revenue_htg }))} fmt={htg} /></section>
    <section class="apanel c4">
      <h2><AIcon name="pie" size={17} />{a('ch_plans')}</h2>
      <div class="stack" role="img" aria-label={plans.map((p) => `${p.name} ${s.by_plan[p.code] ?? 0}`).join(', ')}>
        {#each plans as p, k (p.code)}{#if (s.by_plan[p.code] ?? 0) > 0}<i style="width:{pct(s.by_plan[p.code] ?? 0, s.businesses)}%;background:{p.color};--i:{k}" title="{p.name}: {s.by_plan[p.code]}"></i>{/if}{/each}
      </div>
      <div class="legend2">{#each plans as p (p.code)}<span><i style="background:{p.color}"></i>{p.name} <b>{num(s.by_plan[p.code] ?? 0)}</b> ({pct(s.by_plan[p.code] ?? 0, s.businesses)}%)</span>{/each}</div>
      <h2 style="margin-top:20px"><AIcon name="pulse" size={17} />{a('health')}</h2>
      <div class="hrow2"><span><span class="pill2 ok">{a('b_paid')}</span></span><b>{num(s.active_paid)}</b></div>
      <div class="hrow2"><span><span class="pill2 warn">{a('b_expiring')}</span></span><b>{num(s.expiring_7d)}</b></div>
      <div class="hrow2"><span><span class="pill2 warn">{a('b_grace')}</span></span><b>{num(s.grace)}</b></div>
      <div class="hrow2"><span><span class="pill2 bad">{a('b_expired')}</span></span><b>{num(s.expired_paid)}</b></div>
      <div class="hrow2"><span><span class="pill2 mute">{a('b_trial_over')}</span></span><b>{num(s.trial_over)}</b></div>
      <div class="hrow2"><span><span class="pill2 bad">{a('b_suspended')}</span></span><b>{num(s.suspended)}</b></div>
    </section>

    <section class="apanel c6"><BarChart title={a('ch_signups')} data={months.map((m) => ({ label: m.label, value: m.signups }))} fmt={(n) => num(n)} /></section>
    <section class="apanel c6"><BarChart title={a('ch_tx')} data={months.map((m) => ({ label: m.label, value: m.transactions }))} fmt={(n) => num(n)} /></section>

    <section class="apanel c8"><BarChart title={a('ch_days')} colLabel={a('ch_day')} labelEvery={5} data={days.map((d) => ({ label: dayLabel(d.day), value: d.transactions, tip: `${dayLabel(d.day)} · ${num(d.active)} biz` }))} fmt={(n) => num(n)} /></section>
    <section class="apanel c4">
      <h2><AIcon name="trophy" size={17} />{a('top')}</h2>
      {#if s.top.length}
        {#each s.top as x, i (x.id)}
          <a class="rank" style="--i:{i}" href="#/admin/businesses/{x.id}"><span class="i">{i + 1}</span><span class="n">{x.name}</span><span class="bar2"><i style="width:{(x.transactions / topMax) * 100}%;--i:{i}"></i></span><span class="v">{num(x.transactions)}</span></a>
        {/each}
      {:else}<div class="empty2">{a('top_empty')}</div>{/if}
    </section>

    <div class="c12">
      <div class="kgrid stagger">
        <div class="kpi2"><span class="l"><i class="kic"><AIcon name="users" size={15} /></i>{a('k_clients')}</span><span class="v"><Tick value={s.clients} fmt={num} /></span></div>
        <div class="kpi2"><span class="l"><i class="kic"><AIcon name="piggy" size={15} /></i>{a('k_tikane')}</span><span class="v"><Tick value={s.tikane} fmt={num} /></span></div>
        <div class="kpi2"><span class="l"><i class="kic"><AIcon name="coins" size={15} /></i>{a('k_sabotay')}</span><span class="v"><Tick value={s.sabotay} fmt={num} /></span></div>
        <div class="kpi2"><span class="l"><i class="kic"><AIcon name="swap" size={15} /></i>{a('k_tx')}</span><span class="v"><Tick value={s.transactions} fmt={num} /></span>
          <span class="s">{num(s.tx_this_month)} {a('k_tx_month')} <span class={txm.cls}>({txm.d > 0 ? '+' : ''}{txm.d}%)</span></span></div>
        <div class="kpi2"><span class="l"><i class="kic"><AIcon name="wallet" size={15} /></i>{a('k_volume')}</span><span class="v" style="font-size:18px">{money(s.volume).join(' · ') || '0 HTG'}</span>
          <span class="s">{money(s.volume_month).join(' · ') || '0'} {a('k_volume_month')}</span></div>
        <div class="kpi2"><span class="l"><i class="kic"><AIcon name="coins" size={15} /></i>{a('k_fees')}</span><span class="v" style="font-size:18px">{money(s.fees).join(' · ') || '0 HTG'}</span></div>
      </div>
    </div>
  </div>
{/if}
