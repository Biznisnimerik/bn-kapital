<script lang="ts">
  import { onDestroy } from 'svelte';
  import { t } from '../state/ui.svelte';
  /** Two taps needed: the 1st arms the button (red, "tap again"), the 2nd within 5 s runs the action. */
  let { label, onconfirm, disabled = false }: { label: string; onconfirm: () => Promise<void> | void; disabled?: boolean } = $props();
  let armed = $state(false), busy = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  function disarm() { armed = false; clearTimeout(timer); }
  async function tap() {
    if (!armed) { armed = true; clearTimeout(timer); timer = setTimeout(disarm, 5000); return; }
    disarm(); busy = true;
    try { await onconfirm(); } finally { busy = false; }
  }
  onDestroy(() => clearTimeout(timer));
</script>

<div class="card closebox">
  <button type="button" class="btn block danger" class:armed disabled={disabled || busy} onclick={tap} aria-live="polite">
    {armed ? t('close_again') : label}
  </button>
  <p class="muted">{t('close_help')}</p>
</div>
