<script lang="ts">
  import { fade } from 'svelte/transition';
  import { t } from '../state/ui.svelte';
  /**
   * Rising coins = the Haitian 5-gourde coin (7-sided, gold), the coin people use most. Drawn once as an SVG symbol
   * and reused (no photo to download: the splash stays instant even on slow mobile data). Faces alternate:
   * "5 GOURDES" side and the palm of the coat of arms.
   */
  const coins = [8, 22, 35, 48, 61, 74, 86, 15, 68].map((x, i) => ({ x, d: 3.4 + (i % 4) * 0.7, s: 30 + (i % 3) * 9, w: i * 0.35, face: i % 2 ? 'g5-palm' : 'g5-five', r: (i % 2 ? -1 : 1) * (200 + (i % 3) * 80) }));
</script>

<div class="splash" role="status" aria-label={t('loading')} out:fade|global={{ duration: 400 }}>
  <svg width="0" height="0" style="position:absolute" aria-hidden="true">
    <defs>
      <linearGradient id="g5-gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff1b0" /><stop offset=".45" stop-color="#f2c94c" /><stop offset="1" stop-color="#b8862a" /></linearGradient>
      <symbol id="g5-rim" viewBox="0 0 100 100">
        <polygon points="50,2 87.5,20.1 96.8,60.7 70.8,93.2 29.2,93.2 3.2,60.7 12.5,20.1" fill="url(#g5-gold)" stroke="#9a6d1c" stroke-width="2.5" stroke-linejoin="round" />
        <polygon points="50,9 82.1,24.4 90,59.1 67.8,86.9 32.2,86.9 10,59.1 17.9,24.4" fill="none" stroke="#a8782080" stroke-width="1.6" stroke-linejoin="round" />
      </symbol>
      <symbol id="g5-five" viewBox="0 0 100 100">
        <use href="#g5-rim" />
        <text x="50" y="62" text-anchor="middle" font-family="Georgia,'Times New Roman',serif" font-size="40" font-weight="700" fill="#8a5f14">5</text>
        <text x="50" y="76" text-anchor="middle" font-family="Georgia,'Times New Roman',serif" font-size="9.5" font-weight="700" letter-spacing="1.2" fill="#8a5f14">GOURDES</text>
      </symbol>
      <symbol id="g5-palm" viewBox="0 0 100 100">
        <use href="#g5-rim" />
        <g fill="none" stroke="#8a5f14" stroke-width="2.6" stroke-linecap="round">
          <path d="M50 70V38" />
          <path d="M50 38c-6-6-13-6-18-2M50 38c6-6 13-6 18-2M50 38c-3-7-9-10-14-9M50 38c3-7 9-10 14-9M50 38c0-6 0-9 0-12" />
          <path d="M30 70h40M34 64l-6-6M66 64l6-6" />
        </g>
      </symbol>
    </defs>
  </svg>
  <div class="coins" aria-hidden="true">{#each coins as c, i (i)}<svg viewBox="0 0 100 100" style="--x:{c.x}%;--d:{c.d}s;--s:{c.s}px;--w:{c.w}s;--r:{c.r}deg"><use href="#{c.face}" /></svg>{/each}</div>
  <div class="mark"><img src="/splash-logo.png" alt="" width="140" height="140" /><span class="shine"></span></div>
  <h1>Biznis Nimerik Kapital</h1>
  <p>{t('hero_title')}</p>
  <div class="load"><i></i></div>
</div>
