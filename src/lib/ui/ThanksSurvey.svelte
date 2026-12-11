<script lang="ts">
  import { supabase } from '../supabase';
  import { t, ui } from '../state/ui.svelte';

  /**
   * "Thank you" when a cycle ends, with an encouraging word to keep going, then a 3-question survey
   * (stars, would-recommend 0-10, optional comment). Business: signed in. Client: from the personal page (link token).
   * Answers go to the platform admins only. The survey is optional: "Not now" always closes it.
   */
  let { mode, trigger, refKey, title, message, token = '', survey = true, ondone }: {
    mode: 'business' | 'client'; trigger: string; refKey: string; title: string; message: string; token?: string; survey?: boolean; ondone?: () => void;
  } = $props();

  let stars = $state(0), nps = $state<number | null>(null), comment = $state(''), busy = $state(false), sent = $state(false), err = $state('');
  const LABELS = ['sv_star_1', 'sv_star_2', 'sv_star_3', 'sv_star_4', 'sv_star_5'] as const;
  async function send(e: SubmitEvent) {
    e.preventDefault(); err = '';
    if (!stars) { err = t('sv_need_stars'); return; }
    busy = true;
    try {
      const args = { p_trigger: trigger, p_ref: refKey.slice(0, 80), p_rating: stars, p_recommend: nps, p_comment: comment.trim().slice(0, 1000), p_lang: ui.lang };
      const { error } = mode === 'client' ? await supabase.rpc('submit_client_feedback', { p_token: token, ...args }) : await supabase.rpc('submit_feedback', args);
      if (error) throw error;
      sent = true;
      try { localStorage.setItem(`bnk-fb-${mode}`, String(Date.now())); } catch { /* storage unavailable */ }
    } catch { err = ui.online ? t('e_generic') : t('needs_online'); } finally { busy = false; }
  }
</script>

<div class="thanks" role="dialog" aria-labelledby="thx-title">
  <div class="burst" aria-hidden="true"><svg viewBox="0 0 24 24" width="30" height="30"><path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6-4.5-4.2 6.1-.7z" /></svg></div>
  <h2 id="thx-title">{title}</h2>
  <p class="msg">{message}</p>

  {#if sent || !survey}
    {#if sent}<p class="ok" role="status">{t('sv_thanks')}</p>{/if}
    <button class="btn primary block" type="button" onclick={() => ondone?.()}>{t('close')}</button>
  {:else}
    <form onsubmit={send} novalidate>
      <h3>{t('sv_title')}</h3>
      <fieldset class="stars"><legend>{mode === 'client' ? t('sv_q1_client') : t('sv_q1')}</legend>
        {#each LABELS as k, i (k)}
          <button type="button" class:on={stars > i} aria-pressed={stars === i + 1} aria-label={t(k)} title={t(k)} onclick={() => (stars = i + 1)}>
            <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6-4.5-4.2 6.1-.7z" /></svg>
          </button>
        {/each}
        {#if stars}<span class="slabel">{t(LABELS[stars - 1])}</span>{/if}
      </fieldset>
      <fieldset class="nps"><legend>{t('sv_q2')}</legend>
        <div class="scale">{#each Array.from({ length: 11 }, (_, i) => i) as n (n)}<button type="button" class:on={nps === n} aria-pressed={nps === n} onclick={() => (nps = n)}>{n}</button>{/each}</div>
        <div class="ends"><span>{t('sv_not_likely')}</span><span>{t('sv_very_likely')}</span></div>
      </fieldset>
      <label class="field"><span>{t('sv_q3')}</span><textarea bind:value={comment} rows="3" maxlength="1000" placeholder={t('sv_q3_ph')}></textarea></label>
      <div class="err" role="alert">{err}</div>
      <div class="bar"><button class="btn" type="button" onclick={() => ondone?.()}>{t('sv_later')}</button><button class="btn primary" disabled={busy}>{busy ? t('loading') : t('sv_send')}</button></div>
      <p class="muted priv">{t('sv_privacy')}</p>
    </form>
  {/if}
</div>

<style>
  .thanks{text-align:center}
  .burst{display:inline-grid;place-items:center;width:64px;height:64px;border-radius:50%;background:linear-gradient(150deg,#1d7a4a,#13366b);box-shadow:0 0 0 6px rgba(242,201,76,.25);margin:4px auto 10px;animation:pop .5s cubic-bezier(.2,1.4,.4,1)}
  .burst svg{fill:#f2c94c}
  @keyframes pop{from{transform:scale(.4);opacity:0}to{transform:scale(1);opacity:1}}
  @media (prefers-reduced-motion:reduce){.burst{animation:none}}
  h2{margin:0 0 6px;font-size:22px}
  .msg{margin:0 auto 14px;max-width:46ch;line-height:1.6;font-size:15px}
  form{text-align:left;border-top:1px solid var(--line);padding-top:12px}
  h3{font-size:15px;margin:0 0 8px}
  fieldset{border:0;padding:0;margin:0 0 12px}
  legend{font-size:14px;font-weight:600;margin-bottom:6px}
  .stars{display:flex;align-items:center;gap:2px;flex-wrap:wrap}
  .stars legend{width:100%}
  .stars button{background:none;border:0;padding:4px;cursor:pointer;min-width:44px;min-height:44px;display:grid;place-items:center}
  .stars svg{fill:none;stroke:var(--mute);stroke-width:1.6;stroke-linejoin:round;transition:transform .15s}
  .stars button.on svg{fill:#f2c94c;stroke:#c9a227}
  .stars button:active svg{transform:scale(.9)}
  .slabel{margin-left:6px;font-weight:700;font-size:14px}
  .scale{display:grid;grid-template-columns:repeat(11,1fr);gap:4px}
  .scale button{min-height:40px;border-radius:10px;border:1.5px solid var(--line);background:var(--card);color:inherit;font:inherit;font-weight:700;cursor:pointer;padding:0}
  .scale button.on{background:var(--ok);border-color:var(--ok);color:#fff}
  .ends{display:flex;justify-content:space-between;font-size:12px;color:var(--mute);margin-top:4px}
  .ok{font-weight:700;color:var(--ok);margin:10px 0 14px}
  .priv{font-size:12px;margin:10px 0 0}
</style>
