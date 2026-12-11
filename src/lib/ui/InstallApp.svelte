<script lang="ts">
  import { t } from '../state/ui.svelte';
  import { install } from '../portalLink.svelte';
  /** "Put the app on your phone": native prompt where the browser offers one, otherwise how to do it by hand. */
  const standalone = typeof window !== 'undefined' && matchMedia('(display-mode: standalone)').matches;
  const ios = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent);
  let done = $state(false);
  async function go() {
    const e = install.evt; if (!e) return;
    await e.prompt(); const r = await e.userChoice; install.evt = null; done = r.outcome === 'accepted';
  }
</script>

{#if !standalone && !done}
  <section class="card ia">
    <img src="/logo.png" alt="" width="44" height="44" />
    <div><b>{t('ia_title')}</b><p class="muted">{t('ia_help')}</p>
      {#if install.evt}<button class="btn primary" onclick={go}>{t('ia_btn')}</button>
      {:else}<p class="muted"><small>{t(ios ? 'ia_ios' : 'ia_menu')}</small></p>{/if}</div>
  </section>
{/if}

<style>
  .ia{display:flex;gap:14px;align-items:flex-start;padding:16px;margin-top:14px}
  .ia img{border-radius:12px;flex:none}.ia p{margin:4px 0 10px}
</style>
