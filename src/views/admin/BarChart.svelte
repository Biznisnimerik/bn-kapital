<script lang="ts">
  import { a } from './i18n';
  /** One series, vertical bars: rounded data end anchored to the baseline, recessive grid, hover tooltip, table view. */
  let { data, title, fmt = (n: number) => String(n), labelEvery = 1, height = 180, colLabel = a('ch_month') }:
    { data: { label: string; value: number; tip?: string }[]; title: string; fmt?: (n: number) => string; labelEvery?: number; height?: number; colLabel?: string } = $props();
  let table = $state(false), hover = $state<number | null>(null), cw = $state(0);
  const W = $derived(cw || 600), padL = 40, padB = 22, padT = 16;
  const max = $derived(Math.max(1, ...data.map((d) => d.value)));
  // nice top value for the axis (1, 2, 2.5, 5 x 10^n)
  const top = $derived.by(() => { const p = 10 ** Math.floor(Math.log10(max)), m = max / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p; });
  const plotH = $derived(height - padB - padT);
  const step = $derived((W - padL) / Math.max(1, data.length));
  const bw = $derived(Math.max(2, Math.min(36, step - 4)));
  // never let x labels collide: keep at least ~52px between two labels
  const every = $derived(Math.max(labelEvery, Math.ceil((data.length * 52) / Math.max(1, W - padL))));
  const y = (v: number) => padT + plotH - (v / top) * plotH;
  function barPath(i: number, v: number) {
    const x = padL + i * step + (step - bw) / 2, h = Math.max(v > 0 ? 2 : 0, (v / top) * plotH), yb = padT + plotH, r = Math.min(4, bw / 2, h);
    if (h <= 0) return '';
    return `M${x},${yb}V${yb - h + r}Q${x},${yb - h} ${x + r},${yb - h}H${x + bw - r}Q${x + bw},${yb - h} ${x + bw},${yb - h + r}V${yb}Z`;
  }
  const tipX = $derived(hover === null ? 0 : ((padL + hover * step + step / 2) / W) * 100);
  const tipY = $derived(hover === null ? 0 : (y(data[hover].value) / height) * 100);
  const short = (n: number) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : String(Math.round(n * 10) / 10));
</script>

<div class="ph"><span>{title}</span><button type="button" class="abtn sm ghost ctoggle" onclick={() => (table = !table)}>{table ? a('ch_chart') : a('ch_table')}</button></div>
{#if table}
  <div style="max-height:{height + 40}px;overflow:auto">
    <table class="mini"><thead><tr><th>{colLabel}</th><th>{a('ch_value')}</th></tr></thead>
      <tbody>{#each data as d (d.label)}<tr><td>{d.label}</td><td>{fmt(d.value)}</td></tr>{/each}</tbody></table>
  </div>
{:else}
  <div class="chart" class:hovering={hover !== null} bind:clientWidth={cw} role="img" aria-label={title}>
    <svg viewBox="0 0 {W} {height}" width={W} {height}>
      <g class="grid">
        {#each [0, 0.5, 1] as g (g)}<line x1={padL} x2={W} y1={y(top * g)} y2={y(top * g)} />{/each}
      </g>
      {#each [0, 0.5, 1] as g (g)}<text class="ax" x={padL - 6} y={y(top * g) + 3.5} text-anchor="end">{short(top * g)}</text>{/each}
      {#each data as d, i (d.label)}
        <path class="bar" class:on={hover === i} d={barPath(i, d.value)} style="--i:{i}" />
        {#if (data.length - 1 - i) % every === 0}<text class="ax" x={padL + i * step + step / 2} y={height - 6} text-anchor="middle">{d.label}</text>{/if}
        <rect class="hit" x={padL + i * step} y={padT} width={step} height={plotH} role="presentation"
          onmouseenter={() => (hover = i)} onmouseleave={() => (hover = null)} ontouchstart={() => (hover = i)} />
      {/each}
      {#if data.length && hover === null}
        {@const i = data.length - 1}
        <text class="lbl" x={padL + i * step + step / 2} y={y(data[i].value) - 5} text-anchor="middle">{short(data[i].value)}</text>
      {/if}
    </svg>
    {#if hover !== null}<div class="tip" style="left:{tipX}%;top:{tipY}%"><b>{fmt(data[hover].value)}</b>{data[hover].tip ?? data[hover].label}</div>{/if}
  </div>
{/if}
