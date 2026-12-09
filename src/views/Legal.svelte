<script lang="ts">
  import { t, ui } from '../lib/state/ui.svelte';
  import { LEGAL, type LegalDoc } from '../lib/legal';
  import { appSettings } from '../lib/state/settings.svelte';
  import LangSwitch from '../lib/ui/LangSwitch.svelte';

  /** Public page (no account needed): privacy policy or terms of service, in the app language. */
  let { doc }: { doc: LegalDoc } = $props();
  const d = $derived(LEGAL[ui.lang][doc]);
  const email = $derived(appSettings.value.support_email || 'biznimerik@gmail.com');
  // a legal page always opens at its title (not where the previous page was scrolled)
  $effect(() => { void doc; window.scrollTo({ top: 0 }); });
  function back() { if (history.length > 1) history.back(); else location.hash = '#/'; }
</script>

<div class="public legal">
  <header class="pub-top"><a class="brand" href="#/" style="color:inherit;text-decoration:none"><img src="/logo.png" alt="" width="34" height="34" />Biznis Nimerik Kapital</a><LangSwitch /></header>
  <button class="link" type="button" onclick={back}>‹ {t('back')}</button>
  <nav class="tabs" aria-label={t('ab_legal')}>
    <a href="#/legal/privacy" aria-current={doc === 'privacy' ? 'page' : undefined}>{LEGAL[ui.lang].privacy.title}</a>
    <a href="#/legal/terms" aria-current={doc === 'terms' ? 'page' : undefined}>{LEGAL[ui.lang].terms.title}</a>
    <a href="#/legal/delete" aria-current={doc === 'delete' ? 'page' : undefined}>{LEGAL[ui.lang].delete.title}</a>
  </nav>
  <article class="card doc">
    <h1>{d.title}</h1>
    <p class="upd">{d.updated}</p>
    <p class="lead">{d.intro}</p>
    {#each d.sections as s (s.h)}
      <section>
        <h2>{s.h}</h2>
        {#each s.p ?? [] as x (x)}<p>{x}</p>{/each}
        {#if s.li}<ul>{#each s.li as x (x)}<li>{x}</li>{/each}</ul>{/if}
      </section>
    {/each}
    <section class="contact">
      <h2>{t('ab_contact')}</h2>
      <p>Biznis Nimerik · <a href={`mailto:${email}`}>{email}</a>{#if appSettings.whatsappLink} · <a href={appSettings.whatsappLink} target="_blank" rel="noopener">WhatsApp {appSettings.value.support_whatsapp}</a>{/if} · <a href="https://www.biznimerik.com" target="_blank" rel="noopener">www.biznimerik.com</a></p>
    </section>
  </article>
</div>

<style>
  .legal{max-width:760px}
  .tabs{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0 12px}
  .tabs a{padding:9px 14px;border-radius:999px;border:1.5px solid var(--line);color:inherit;text-decoration:none;font-weight:600;font-size:14px}
  .tabs a[aria-current='page']{background:var(--ok);border-color:var(--ok);color:#fff}
  .doc{padding:22px clamp(16px,4vw,32px) 26px}
  h1{margin:0 0 4px;font-size:clamp(24px,5vw,30px);letter-spacing:-.01em}
  .upd{margin:0 0 16px;color:var(--mute);font-size:13.5px;font-weight:600}
  .lead{font-size:16px;line-height:1.65;margin:0 0 8px}
  section{margin-top:20px}
  h2{font-size:17px;margin:0 0 6px}
  p,li{font-size:15px;line-height:1.7;max-width:72ch}
  p{margin:0 0 8px}
  ul{margin:0;padding-left:20px}
  li{margin:4px 0}
  .contact{border-top:1px solid var(--line);padding-top:16px}
  .doc a{color:var(--ok);font-weight:600;text-underline-offset:3px}
</style>
