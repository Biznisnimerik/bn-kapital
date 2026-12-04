<script lang="ts" module>
  /** Networks the platform admin can link (same list as SQL social_links_ok), in display order. */
  export const NETWORKS = [
    ['facebook', 'Facebook'], ['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['youtube', 'YouTube'],
    ['x', 'X'], ['linkedin', 'LinkedIn'], ['whatsapp', 'WhatsApp'], ['website', 'Web']
  ] as const;
  export type Network = (typeof NETWORKS)[number][0];
</script>

<script lang="ts">
  import { appSettings } from '../state/settings.svelte';
  import { t } from '../state/ui.svelte';
  /** "Follow us": the platform's social links set by the admin. Shows nothing when none is set. */
  // one stroke family with the app icons (24px grid, round caps)
  const P: Record<Network, string> = {
    facebook: 'M15 3h-2.5A3.5 3.5 0 0 0 9 6.5V10H7v3.5h2V21h3.5v-7.5H15l.5-3.5h-3V7a1 1 0 0 1 1-1H15z',
    instagram: 'M7.5 3h9A4.5 4.5 0 0 1 21 7.5v9a4.5 4.5 0 0 1-4.5 4.5h-9A4.5 4.5 0 0 1 3 16.5v-9A4.5 4.5 0 0 1 7.5 3zM12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6zM17.2 6.8h.01',
    tiktok: 'M14 3v11.8a3.7 3.7 0 1 1-3.7-3.7M14 3c.4 2.6 2.4 4.6 5 4.9',
    youtube: 'M4.5 6.2C7 5.7 9.5 5.5 12 5.5s5 .2 7.5.7a2 2 0 0 1 1.5 1.6c.3 1.4.4 2.8.4 4.2s-.1 2.8-.4 4.2a2 2 0 0 1-1.5 1.6c-2.5.5-5 .7-7.5.7s-5-.2-7.5-.7A2 2 0 0 1 3 16.4c-.3-1.4-.4-2.8-.4-4.2s.1-2.8.4-4.2a2 2 0 0 1 1.5-1.8zM10 9.2v5.6l4.8-2.8z',
    x: 'M4 4l16 16M20 4L4 20',
    linkedin: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 10.5V17M8 7.2v.01M12 17v-3.8a2.2 2.2 0 0 1 4.4 0V17M12 10.5V17',
    whatsapp: 'M3.5 20.5l1.3-4.2A8.5 8.5 0 1 1 8 19.4zM9 8.5c0 3.5 3 6.5 6.5 6.5l1-1.6-2-1-1 .9a5 5 0 0 1-2.8-2.8l.9-1-1-2z',
    website: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z'
  };
  const links = $derived(NETWORKS.filter(([k]) => /^https:\/\//.test(appSettings.value.social_links?.[k] ?? '')));
</script>

{#if links.length}
  <section class="soc" aria-labelledby="soc-h">
    <h2 id="soc-h">{t('soc_follow')}</h2>
    <ul>
      {#each links as [k, label] (k)}
        <li><a href={appSettings.value.social_links?.[k]} target="_blank" rel="noopener noreferrer" aria-label={label} title={label}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={P[k]} /></svg>
          <span>{label}</span>
        </a></li>
      {/each}
    </ul>
  </section>
{/if}

<style>
  .soc{margin:22px 0 8px;text-align:center}
  .soc h2{font-size:14px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:var(--mute);margin:0 0 12px}
  .soc ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;justify-content:center;gap:10px}
  .soc li{display:flex}
  .soc a{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;width:78px;height:68px;box-sizing:border-box;padding:8px 4px;border-radius:16px;background:var(--card);border:1px solid var(--line);
    color:var(--ink);text-decoration:none;font-size:11.5px;font-weight:700;touch-action:manipulation;transition:transform .14s cubic-bezier(.22,1,.36,1),border-color .2s}
  .soc a:active{transform:scale(.96)}
  @media (hover:hover) and (pointer:fine){.soc a:hover{border-color:var(--ok);transform:translateY(-2px)}}
  @media (prefers-reduced-motion:reduce){.soc a{transition:none}}
</style>
