<script lang="ts">
  import { ui } from '../state/ui.svelte';
</script>

{#if ui.message}<div class="toast" role="status">{ui.message}</div>{/if}
