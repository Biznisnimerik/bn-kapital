<script lang="ts">
  import { LANGS } from '../i18n';
  import { ui } from '../state/ui.svelte';
</script>

<div class="lang" role="group" aria-label="Language">
  {#each LANGS as l (l.code)}
    <button type="button" aria-pressed={ui.lang === l.code} onclick={() => ui.setLang(l.code)}>{l.label}</button>
  {/each}
</div>
