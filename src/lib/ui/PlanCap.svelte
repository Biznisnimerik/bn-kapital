<script lang="ts">
  import { auth } from '../state/auth.svelte';
  import { t } from '../state/ui.svelte';
  import { moduleCap, type CapKind } from '../domain/plans';
  import type { Key } from '../i18n';
  /** "3/15 open" next to a module's New button; when the plan's limit is reached, explains it and points to a bigger plan. */
  let { kind, used }: { kind: CapKind; used: number } = $props();
  const max = $derived(moduleCap(auth.plan, kind));
  const full = $derived(max !== null && used >= max);
</script>

{#if max !== null}
  <span class="muted cap" class:full>{t(`cap_${kind}` as Key, { n: used, max })}</span>
  {#if full}
    <div class="banner warn capbox" role="status" id="cap-{kind}">
      <b>{t('cap_full_t')}</b>
      <span>{t('cap_full_d', { plan: auth.plan?.name ?? '' })}</span>
      <a class="btn sm primary" href="#/billing">{t('cap_upgrade')}</a>
    </div>
  {/if}
{/if}

<style>
  .cap{font-variant-numeric:tabular-nums}
  .cap.full{color:var(--warn);font-weight:700}
  .capbox{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;width:100%;margin:8px 0 4px;animation:capin .32s var(--ease-enter,ease) both}
  .capbox b{flex-basis:100%;font-size:14px}
  .capbox span{flex:1 1 220px}
  .capbox a{text-decoration:none;color:#fff}
  @keyframes capin{from{opacity:0;transform:translateY(-4px)}}
  @media (prefers-reduced-motion:reduce){.capbox{animation:none}}
</style>
