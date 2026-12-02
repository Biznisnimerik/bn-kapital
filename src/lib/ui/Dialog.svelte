<script lang="ts">
  import type { Snippet } from 'svelte';
  let { open, title, onclose, children }: { open: boolean; title?: string; onclose: () => void; children: Snippet } = $props();
  let el = $state<HTMLDialogElement>();
  $effect(() => {
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });
</script>

<dialog bind:this={el} {onclose}>
  {#if open}
    {#if title}<h3>{title}</h3>{/if}
    {@render children()}
  {/if}
</dialog>
