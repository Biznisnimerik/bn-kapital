<script lang="ts">
  import { LANGS, type Lang } from '../i18n';
  import { ui } from '../state/ui.svelte';
  /** Each language with its flag: Kreyòl = Haiti, Français = France, English = United States. Simplified, drawn (no emoji). */
  const names: Record<Lang, string> = { ht: 'Kreyòl', fr: 'Français', en: 'English' };
</script>

<div class="lang" role="group" aria-label="Language / Lang">
  {#each LANGS as l (l.code)}
    <button type="button" aria-pressed={ui.lang === l.code} aria-label={names[l.code]} title={names[l.code]} onclick={() => ui.setLang(l.code)}>
      <svg class="flag" viewBox="0 0 30 20" aria-hidden="true">
        {#if l.code === 'ht'}
          <rect width="30" height="10" fill="#00209F" /><rect y="10" width="30" height="10" fill="#D21034" />
          <rect x="11" y="6.5" width="8" height="7" fill="#fff" /><path d="M15 7.6v4.6M13 12.4h4" stroke="#1d7a4a" stroke-width="1.2" />
        {:else if l.code === 'fr'}
          <rect width="10" height="20" fill="#0055A4" /><rect x="10" width="10" height="20" fill="#fff" /><rect x="20" width="10" height="20" fill="#EF4135" />
        {:else}
          <rect width="30" height="20" fill="#fff" />
          {#each [0, 2, 4, 6] as i (i)}<rect y={i * 20 / 7} width="30" height={20 / 7} fill="#B22234" />{/each}
          <rect width="13" height={20 * 4 / 7} fill="#3C3B6E" />
        {/if}
      </svg>
      <span>{l.label}</span>
    </button>
  {/each}
</div>
