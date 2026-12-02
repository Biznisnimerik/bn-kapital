<script lang="ts">
  import { fade } from 'svelte/transition';
  import { t } from '../state/ui.svelte';
  const coins = [8, 22, 35, 48, 61, 74, 86, 15, 68].map((x, i) => ({ x, d: 3.2 + (i % 4) * 0.7, s: 10 + (i % 3) * 5, w: i * 0.35 }));
</script>

<div class="splash" role="status" aria-label={t('loading')} out:fade|global={{ duration: 400 }}>
  <div class="coins" aria-hidden="true">{#each coins as c}<i style="--x:{c.x}%;--d:{c.d}s;--s:{c.s}px;--w:{c.w}s"></i>{/each}</div>
  <div class="mark"><img src="/splash-logo.png" alt="" width="140" height="140" /><span class="shine"></span></div>
  <h1>Biznis Nimerik Kapital</h1>
  <p>{t('hero_title')}</p>
  <div class="load"><i></i></div>
</div>
