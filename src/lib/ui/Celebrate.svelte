<script lang="ts">
  import { ui, t } from '../state/ui.svelte';
  import type { Key } from '../i18n';
  import ThanksSurvey from './ThanksSurvey.svelte';

  /** Business side: shown after a cycle ends (ui.celebrate(...)). The survey is offered at most once every 30 days. */
  const c = $derived(ui.celebration);
  const askSurvey = $derived.by(() => {
    void c;
    try { return Date.now() - Number(localStorage.getItem('bnk-fb-business') ?? 0) > 30 * 864e5; } catch { return true; }
  });
</script>

{#if c}
  <div class="cel-back" role="presentation" onclick={(e) => { if (e.target === e.currentTarget) ui.celebration = null; }}>
    <div class="card cel" >
      <ThanksSurvey mode="business" trigger={c.trigger} refKey={c.ref} survey={askSurvey && ui.online}
        title={t(`cel_${c.trigger}_t` as Key)} message={t(`cel_${c.trigger}_m` as Key, { name: c.name })} ondone={() => (ui.celebration = null)} />
    </div>
  </div>
{/if}

<style>
  .cel-back{position:fixed;inset:0;z-index:60;display:grid;place-items:center;padding:16px;background:rgba(6,20,14,.55);backdrop-filter:blur(3px);overflow:auto}
  .cel{width:min(100%,480px);padding:22px 18px 18px;max-height:calc(100vh - 32px);overflow:auto}
</style>
