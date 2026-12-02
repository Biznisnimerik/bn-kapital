<script lang="ts">
  import { t, ui, locale } from '../state/ui.svelte';
  import { formatMoney } from '../domain/money';
  import { haitiToday } from '../domain/dates';
  import { lastMonths, monthlyRevenue, revenueByAccount } from '../domain/stats';
  import { MONTHS } from '../i18n/calendar';
  import type { Currency, SabotayGroup, TikaneSession, Transaction } from '../domain/types';

  /**
   * Organizer revenue (fees) — bars by month (Ti Kanè / Sabotay stacked) or a donut (share by service),
   * plus revenue per account and money collected. Colours: validated palette (light + dark), fixed per entity.
   */
  let { txs, sessions, groups }: { txs: Transaction[]; sessions: TikaneSession[]; groups: SabotayGroup[] } = $props();
  let view = $state<'bars' | 'pie'>('bars'), cur = $state<Currency>('HTG'), active = $state<number | null>(null);
  const curs = $derived((['HTG', 'USD'] as Currency[]).filter((c) => c === 'HTG' || txs.some((x) => x.currency === c)));
  const months = lastMonths(haitiToday(), 6);
  const pts = $derived(monthlyRevenue(txs, cur, months));
  const byAcc = $derived(revenueByAccount(txs, cur, months, sessions, groups, t('st_other')));
  const tot = $derived(pts.reduce((a, p) => ({ tk: a.tk + p.tk, sb: a.sb + p.sb }), { tk: 0, sb: 0 }));
  const total = $derived(tot.tk + tot.sb);
  const thisM = $derived(pts[5].tk + pts[5].sb), lastM = $derived(pts[4].tk + pts[4].sb);
  const delta = $derived(lastM ? Math.round(((thisM - lastM) / lastM) * 100) : null);
  const m = (c: number) => formatMoney(c, cur, locale());
  const mShort = (ym: string) => MONTHS[ui.lang][Number(ym.slice(5, 7)) - 1].slice(0, 3);
  const compact = (c: number) => new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(c / 100);

  // ---- bars geometry (viewBox units) ----
  const W = 600, H = 230, L = 44, R = 8, T = 12, B = 28, gap = 2;
  const maxV = $derived(Math.max(1, ...pts.map((p) => p.tk + p.sb)));
  const nice = $derived.by(() => { const raw = maxV / 3, p = 10 ** Math.floor(Math.log10(raw)), s = [1, 2, 2.5, 5, 10].find((k) => k * p >= raw) as number; return s * p * 3; });
  const y = (v: number) => T + (H - T - B) * (1 - v / nice);
  const bw = (W - L - R) / 6, barW = Math.min(46, bw * 0.56);
  const bx = (i: number) => L + bw * i + (bw - barW) / 2;
  /** rounded top only (data end), flat on the baseline */
  const topRounded = (x: number, y0: number, w: number, h: number, r = 4) => h <= 0 ? '' : `M${x} ${y0 + h}V${y0 + Math.min(r, h)}Q${x} ${y0} ${x + Math.min(r, w / 2)} ${y0}H${x + w - Math.min(r, w / 2)}Q${x + w} ${y0} ${x + w} ${y0 + Math.min(r, h)}V${y0 + h}Z`;

  // ---- donut geometry ----
  const C = 70, RAD = 58, TH = 18;
  const arcs = $derived.by(() => {
    if (!total) return [];
    const parts = [{ k: 'tk', v: tot.tk }, { k: 'sb', v: tot.sb }].filter((p) => p.v > 0);
    let a0 = -Math.PI / 2;
    return parts.map((p) => {
      const sweep = (p.v / total) * Math.PI * 2, pad = parts.length > 1 ? 0.035 : 0, a1 = a0 + sweep;
      const s = a0 + pad / 2, e = a1 - pad / 2, large = e - s > Math.PI ? 1 : 0;
      const pt = (a: number, r: number) => `${C + r * Math.cos(a)} ${C + r * Math.sin(a)}`;
      const d = sweep >= Math.PI * 2 - 0.001
        ? `M${C} ${C - RAD}A${RAD} ${RAD} 0 1 1 ${C - 0.01} ${C - RAD}Z M${C} ${C - RAD + TH}A${RAD - TH} ${RAD - TH} 0 1 0 ${C + 0.01} ${C - RAD + TH}Z`
        : `M${pt(s, RAD)}A${RAD} ${RAD} 0 ${large} 1 ${pt(e, RAD)}L${pt(e, RAD - TH)}A${RAD - TH} ${RAD - TH} 0 ${large} 0 ${pt(s, RAD - TH)}Z`;
      a0 = a1; return { k: p.k, v: p.v, d };
    });
  });
  const maxAcc = $derived(Math.max(1, ...byAcc.map((s) => s.value)));
  const maxCol = $derived(Math.max(1, ...pts.map((p) => p.collected)));
</script>

<section class="card stats" aria-labelledby="st-title">
  <div class="st-head">
    <h2 id="st-title">{t('st_title')}</h2>
    <div class="seg st-seg" role="group" aria-label={t('st_view')}>
      <button type="button" aria-pressed={view === 'bars'} onclick={() => (view = 'bars')}>{t('st_bars')}</button>
      <button type="button" aria-pressed={view === 'pie'} onclick={() => (view = 'pie')}>{t('st_pie')}</button>
    </div>
  </div>
  {#if curs.length > 1}<div class="chips st-cur">{#each curs as c (c)}<button type="button" aria-pressed={cur === c} onclick={() => (cur = c)}>{c}</button>{/each}</div>{/if}

  <div class="st-kpis">
    <div><span>{t('st_this_month')}</span><b>{m(thisM)}</b>{#if delta !== null}<small class:up={delta >= 0} class:down={delta < 0}>{delta >= 0 ? '▲' : '▼'} {Math.abs(delta)} % {t('st_vs_last')}</small>{/if}</div>
    <div><span>{t('st_six_months')}</span><b>{m(total)}</b></div>
  </div>

  <div class="st-legend" aria-hidden="true"><span><i class="sw tk"></i>Ti Kanè</span><span><i class="sw sb"></i>Sabotay</span></div>

  {#if view === 'bars'}
    <div class="st-plot">
      <svg viewBox="0 0 {W} {H}" role="img" aria-label={t('st_bars_label')}>
        {#each [0, 1, 2, 3] as k (k)}
          <line class="grid" x1={L} x2={W - R} y1={y((nice / 3) * k)} y2={y((nice / 3) * k)} />
          <text class="ax" x={L - 6} y={y((nice / 3) * k) + 4} text-anchor="end">{compact((nice / 3) * k)}</text>
        {/each}
        {#each pts as p, i (p.month)}
          {@const hTk = (H - T - B) * (p.tk / nice)}
          {@const hSb = (H - T - B) * (p.sb / nice)}
          {@const base = y(0)}
          <g class="bar" class:dim={active !== null && active !== i} role="button" tabindex="0" aria-label="{mShort(p.month)}: Ti Kanè {m(p.tk)}, Sabotay {m(p.sb)}"
             onmouseenter={() => (active = i)} onmouseleave={() => (active = null)} onfocus={() => (active = i)} onblur={() => (active = null)} onclick={() => (active = active === i ? null : i)} onkeydown={(e) => e.key === 'Escape' && (active = null)}>
            <rect class="hit" x={L + bw * i} y={T} width={bw} height={H - T - B} />
            {#if p.sb > 0 && p.tk > 0}
              <rect class="tk" x={bx(i)} y={base - hTk} width={barW} height={hTk} />
              <path class="sb" d={topRounded(bx(i), base - hTk - gap - hSb, barW, hSb)} />
            {:else if p.tk > 0}<path class="tk" d={topRounded(bx(i), base - hTk, barW, hTk)} />
            {:else if p.sb > 0}<path class="sb" d={topRounded(bx(i), base - hSb, barW, hSb)} />{/if}
            <text class="ax" x={bx(i) + barW / 2} y={H - 8} text-anchor="middle">{mShort(p.month)}</text>
          </g>
        {/each}
        <line class="base" x1={L} x2={W - R} y1={y(0)} y2={y(0)} />
      </svg>
      {#if active !== null}
        {@const p = pts[active]}
        <div class="st-tip" role="status" style="left:{((bx(active) + barW / 2) / W) * 100}%">
          <b>{MONTHS[ui.lang][Number(p.month.slice(5, 7)) - 1]} {p.month.slice(0, 4)}</b>
          <span><i class="sw tk"></i>Ti Kanè <b>{m(p.tk)}</b></span><span><i class="sw sb"></i>Sabotay <b>{m(p.sb)}</b></span>
          <span>{t('st_total')} <b>{m(p.tk + p.sb)}</b></span>
        </div>
      {/if}
    </div>
  {:else}
    <div class="st-donut">
      <svg viewBox="0 0 {C * 2} {C * 2}" role="img" aria-label={t('st_pie_label')}>
        {#if arcs.length}{#each arcs as a (a.k)}<path class={a.k} d={a.d} fill-rule="evenodd"><title>{a.k === 'tk' ? 'Ti Kanè' : 'Sabotay'}: {m(a.v)}</title></path>{/each}
        {:else}<circle cx={C} cy={C} r={RAD - TH / 2} fill="none" class="empty-ring" stroke-width={TH} />{/if}
        <text x={C} y={C - 2} text-anchor="middle" class="dn-v">{compact(total)}</text>
        <text x={C} y={C + 14} text-anchor="middle" class="dn-l">{cur} · 6 {t('bl_month_s')}</text>
      </svg>
      <ul class="dn-legend">
        <li><i class="sw tk"></i><span>Ti Kanè</span><b>{m(tot.tk)}</b><small>{total ? Math.round((tot.tk / total) * 100) : 0} %</small></li>
        <li><i class="sw sb"></i><span>Sabotay</span><b>{m(tot.sb)}</b><small>{total ? Math.round((tot.sb / total) * 100) : 0} %</small></li>
      </ul>
    </div>
  {/if}

  {#if !total}<p class="muted" style="margin:6px 0 0">{t('st_empty')}</p>{/if}

  {#if byAcc.length}
    <h3 class="st-h3">{t('st_by_account')}</h3>
    <ul class="st-rank">
      {#each byAcc as s (s.id)}
        <li><span class="nm"><i class="sw {s.kind}"></i>{s.label}</span><span class="track"><i style="width:{(s.value / maxAcc) * 100}%"></i></span><b>{m(s.value)}</b></li>
      {/each}
    </ul>
  {/if}

  <h3 class="st-h3">{t('st_collected')}</h3>
  <div class="st-spark" role="img" aria-label={t('st_collected')}>
    {#each pts as p (p.month)}
      <div title="{mShort(p.month)}: {m(p.collected)}"><i style="height:{(p.collected / maxCol) * 100}%"></i><span>{mShort(p.month)}</span></div>
    {/each}
  </div>

  <details class="st-table"><summary>{t('st_table')}</summary>
    <table><thead><tr><th>{t('st_month')}</th><th>Ti Kanè</th><th>Sabotay</th><th>{t('st_total')}</th><th>{t('st_collected_short')}</th></tr></thead>
      <tbody>{#each pts as p (p.month)}<tr><td>{mShort(p.month)} {p.month.slice(2, 4)}</td><td>{m(p.tk)}</td><td>{m(p.sb)}</td><td><b>{m(p.tk + p.sb)}</b></td><td>{m(p.collected)}</td></tr>{/each}</tbody></table>
  </details>
</section>
