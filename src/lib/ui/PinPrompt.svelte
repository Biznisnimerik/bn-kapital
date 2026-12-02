<script lang="ts">
  import Dialog from './Dialog.svelte';
  import PinPad from './PinPad.svelte';
  import { t } from '../state/ui.svelte';
  import { lock } from '../state/lock.svelte';
</script>

<!-- PIN / fingerprint before a money-out action (withdrawal, pot payout, reversal) -->
<Dialog open={!!lock.asking} onclose={() => lock.answer(false)}>
  {#if lock.asking}
    <PinPad verify="confirm" title={t('pin_confirm_action')} onok={() => lock.answer(true)} />
    <button class="btn block" type="button" style="margin-top:10px" onclick={() => lock.answer(false)}>{t('cancel')}</button>
  {/if}
</Dialog>
