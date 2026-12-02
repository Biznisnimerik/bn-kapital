<script lang="ts">
  import { t } from '../state/ui.svelte';
  import type { FeeForm } from './fee';
  /** ctx: 'tk' = Ti Kane (fee on deposits), 'sb' = Sabotay (fee on each payout) */
  let { fee = $bindable(), ctx }: { fee: FeeForm; ctx: 'tk' | 'sb' } = $props();
  const valueLabel = $derived(fee.kind === 'fixed' ? t('fee_v_fixed') : fee.kind === 'percent' ? t('fee_v_percent') : ctx === 'tk' ? t('fee_v_deposits') : t('fee_v_ctb'));
</script>

<fieldset class="fee">
  <legend>{t('fee_label')}</legend>
  <div class="row2">
    <label class="field"><span>{t('fee_kind')}</span>
      <select bind:value={fee.kind} onchange={() => (fee.value = '')}>
        <option value="none">{t('fee_none')}</option>
        <option value="fixed">{t('fee_fixed')}</option>
        <option value="percent">{t('fee_percent')}</option>
        <option value="deposits">{ctx === 'tk' ? t('fee_deposits') : t('fee_ctb')}</option>
      </select></label>
    {#if fee.kind !== 'none'}
      <label class="field"><span>{valueLabel}</span><input inputmode="decimal" bind:value={fee.value} maxlength="12" /></label>
    {/if}
  </div>
  <p class="muted" style="margin:8px 0 0">{ctx === 'tk' ? t('fee_help_tk') : t('fee_help_sb')} {t('fee_locked')}</p>
</fieldset>
