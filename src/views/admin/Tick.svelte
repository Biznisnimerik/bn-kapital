<script lang="ts">
  /** Number that counts up to its value (eased), then follows changes smoothly. Static when the user prefers reduced motion. */
  let { value, fmt = (n: number) => String(Math.round(n)), ms = 900 }: { value: number; fmt?: (n: number) => string; ms?: number } = $props();
  let shown = $state(0), prev = 0;
  $effect(() => {
    const to = Number(value) || 0, from = prev;
    if (from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) { shown = to; prev = to; return; }
    const t0 = performance.now(); let raf = 0;
    const step = (n: number) => {
      const p = Math.min(1, (n - t0) / ms);
      shown = from + (to - from) * (1 - (1 - p) ** 4);
      if (p < 1) raf = requestAnimationFrame(step); else { shown = to; prev = to; }
    };
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); prev = shown; };
  });
</script>

{fmt(Math.round(shown))}
