<script lang="ts">
  import { ruleItems } from './rules';
  let { text }: { text: string } = $props();
  const r = $derived(ruleItems(text));
</script>

{#if r.list}<ol class="rules">{#each r.items as it, i (i)}<li>{it}</li>{/each}</ol>
{:else}{#each r.items as it, i (i)}<p class="muted" style="margin:6px 0 0">{it}</p>{/each}{/if}
