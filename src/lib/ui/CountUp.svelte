<script lang="ts">
  import type { Currency } from '../domain/types';
  import { formatMoney } from '../domain/money';
  import { locale } from '../state/ui.svelte';
  let { value, currency }: { value: number; currency: Currency } = $props();
  let shown = $state(0);
  let prev = 0;
  $effect(() => {
    const to = value, from = prev;
    if (from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) { shown = to; prev = to; return; }
    const t0 = performance.now();
    let raf = 0;
    const step = (n: number) => {
      const p = Math.min(1, (n - t0) / 650);
      shown = Math.round(from + (to - from) * (1 - (1 - p) ** 3));
      if (p < 1) raf = requestAnimationFrame(step); else prev = to;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  });
</script>

{formatMoney(shown, currency, locale())}
