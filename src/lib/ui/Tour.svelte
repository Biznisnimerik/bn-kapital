<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { tour } from '../state/tour.svelte';
  import { auth } from '../state/auth.svelte';
  import { ui, t } from '../state/ui.svelte';
  import { router } from '../router.svelte';
  import { hasModule, calendarInNav } from '../domain/modules';
  import { playApp } from '../platform';
  import type { ModuleCode } from '../domain/types';
  import type { Key } from '../i18n';

  /** one stop of the guide: `sel` is the element lit up (none = a centered card), `go` the page opened behind it */
  type Step = { sel?: string; go?: string; title: Key; body: Key };
  const MODS: ModuleCode[] = ['tikane', 'sabotay', 'solidarite', 'kredi', 'epay', 'ekonomi'];
  const navKey: Record<ModuleCode, Key> = { tikane: 'nav_tikane', sabotay: 'nav_sabotay', solidarite: 'nav_solidarite', kredi: 'nav_kredi', epay: 'nav_epay', ekonomi: 'nav_ekonomi' };
  const path: Record<ModuleCode, string> = { tikane: '/tikane', sabotay: '/sabotay', solidarite: '/kes', kredi: '/kredi', epay: '/epay', ekonomi: '/ekonomi' };
  const nav = (href: string) => `.nav a[href="#${href}"]`;

  const steps = $derived.by((): Step[] => {
    const ws = auth.workspace;
    const s: Step[] = [
      { title: 'tour_start_t', body: 'tour_start_b' },
      { sel: nav('/'), go: '/', title: 'nav_home', body: 'tour_home_b' },
      { sel: '.hero-card', go: '/', title: 'tour_total_t', body: 'tour_total_b' },
      { sel: 'a.meta[href="#/reports"]', go: '/', title: 'nav_reports', body: 'tour_reports_b' },
      { sel: nav('/people'), go: '/people', title: 'nav_people', body: 'tour_people_b' },
      { sel: '.toolbar .btn.primary', go: '/people', title: 'new_person', body: 'tour_add_b' }
    ];
    for (const m of MODS) if (hasModule(ws, m)) s.push({ sel: nav(path[m]), go: path[m], title: navKey[m], body: `mod_${m}_d` as Key });
    if (calendarInNav(ws)) s.push({ sel: nav('/calendar'), go: '/calendar', title: 'nav_calendar', body: 'tour_cal_b' });
    s.push({ sel: '.top .mailb', title: 'nav_messages', body: 'tour_msg_b' });
    s.push({ sel: '.top .tools', title: 'tour_tools_t', body: 'tour_tools_b' });
    s.push({ sel: nav('/settings'), go: '/settings', title: 'nav_settings', body: 'tour_settings_b' });
    // plan and modules tiles exist only for the owner; the Play app never shows payment steps (Google Play rule)
    if (auth.isOwner) {
      if (!playApp) s.push({ sel: 'a.qt[href="#/billing"]', go: '/settings', title: 'nav_billing', body: 'tour_plan_b' });
      s.push({ sel: 'a.qt[href="#/modules"]', go: '/settings', title: 'mod_settings', body: 'tour_mods_b' });
    }
    s.push({ sel: 'a.qt[href="#/team"]', go: '/settings', title: 'nav_team', body: 'tour_team_b' });
    s.push({ title: 'tour_end_t', body: 'tour_end_b' });
    return s;
  });

  let i = $state(0);
  const step = $derived(steps[Math.min(i, steps.length - 1)]);
  const last = $derived(i >= steps.length - 1);
  let rect = $state<DOMRect | null>(null);
  let card = $state<HTMLElement>();
  let cardH = $state(0), vw = $state(innerWidth), vh = $state(innerHeight);

  // offer only once the business app is really on screen (after the splash and any celebration)
  onMount(() => {
    const id = setTimeout(() => tour.maybeOffer(), 1400);
    return () => clearTimeout(id);
  });

  // each stop opens its page behind the guide; the bottom bar scrolls the lit button into view
  $effect(() => {
    if (!tour.active || !step) return;
    if (step.go && router.path !== step.go) router.go(step.go);
    void tick().then(() => {
      const el = step.sel ? document.querySelector<HTMLElement>(step.sel) : null;
      el?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
      card?.focus();
    });
  });

  // follow the lit element while the page and the bar move (cheap: one rect per frame, only while the guide runs)
  $effect(() => {
    if (!tour.active) return;
    let raf = 0;
    const loop = () => {
      const el = step?.sel ? document.querySelector<HTMLElement>(step.sel) : null;
      const r = el?.getBoundingClientRect() ?? null;
      const usable = r && r.width > 0 && r.height > 0 ? r : null;
      if (usable?.x !== rect?.x || usable?.y !== rect?.y || usable?.width !== rect?.width || usable?.height !== rect?.height) rect = usable;
      vw = innerWidth; vh = innerHeight;
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  });

  const PAD = 6, GAP = 14, CW = 340;
  /** where the explanation card sits: beside the side menu on a wide screen, otherwise above or below the lit element */
  const place = $derived.by(() => {
    const w = Math.min(CW, vw - 24);
    if (!rect) return { w, left: (vw - w) / 2, top: Math.max(12, (vh - cardH) / 2), arrow: '' };
    if (vw >= 1024 && rect.right < 320) {
      return { w, left: rect.right + PAD + GAP, top: Math.min(Math.max(12, rect.top + rect.height / 2 - cardH / 2), vh - cardH - 12), arrow: 'left' };
    }
    const left = Math.min(Math.max(12, rect.left + rect.width / 2 - w / 2), vw - w - 12);
    const below = rect.top + rect.height / 2 < vh / 2;
    const top = below ? rect.bottom + PAD + GAP : rect.top - PAD - GAP - cardH;
    return { w, left, top: Math.min(Math.max(12, top), vh - cardH - 12), arrow: below ? 'up' : 'down' };
  });
  const arrowX = $derived(rect ? Math.min(Math.max(18, rect.left + rect.width / 2 - place.left), place.w - 18) : 0);
  const arrowY = $derived(rect ? Math.min(Math.max(18, rect.top + rect.height / 2 - place.top), cardH - 18) : 0);

  function next() { if (last) end(); else i++; }
  function prev() { if (i > 0) i--; }
  function end() { tour.finish(); i = 0; rect = null; router.go('/'); }
  function keys(e: KeyboardEvent) {
    if (!tour.active) return;
    if (e.key === 'Escape') { e.preventDefault(); end(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); next(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); prev(); }
  }
</script>

<svelte:window onkeydown={keys} />

{#if tour.offer && !ui.celebration}
  <div class="tr-back" role="presentation">
    <div class="card tr-offer" role="dialog" aria-modal="true" aria-labelledby="tr-o-t" aria-describedby="tr-o-b">
      <div class="tr-badge" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="30" height="30"><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" /></svg>
      </div>
      <h3 id="tr-o-t">{t('tour_offer_t', { name: auth.workspace?.business_name ?? '' })}</h3>
      <p id="tr-o-b" class="muted">{t('tour_offer_b')}</p>
      <div class="tr-acts">
        <button class="btn" type="button" onclick={() => tour.decline()}>{t('tour_no')}</button>
        <button class="btn primary" type="button" onclick={() => { i = 0; tour.accept(); }}>{t('tour_yes')}</button>
      </div>
      <p class="muted tr-later">{t('tour_later')}</p>
    </div>
  </div>
{/if}

{#if tour.active && step}
  <div class="tr-layer" role="presentation">
    {#if rect}
      <div class="tr-spot" style:left="{rect.left - PAD}px" style:top="{rect.top - PAD}px" style:width="{rect.width + PAD * 2}px" style:height="{rect.height + PAD * 2}px"></div>
    {:else}
      <div class="tr-dim"></div>
    {/if}
    <div class="card tr-card" class:center={!rect} bind:this={card} bind:clientHeight={cardH} tabindex="-1"
      role="dialog" aria-modal="true" aria-labelledby="tr-t" aria-describedby="tr-b"
      style:left="{place.left}px" style:top="{place.top}px" style:width="{place.w}px">
      {#if place.arrow === 'up' || place.arrow === 'down'}<i class="tr-arrow {place.arrow}" style:left="{arrowX}px"></i>{/if}
      {#if place.arrow === 'left'}<i class="tr-arrow left" style:top="{arrowY}px"></i>{/if}
      {#key i}
        <div class="tr-body">
          <small class="tr-count">{t('tour_step', { n: i + 1, total: steps.length })}</small>
          <h3 id="tr-t">{t(step.title)}</h3>
          <p id="tr-b">{t(step.body)}</p>
        </div>
      {/key}
      <div class="tr-dots" aria-hidden="true">{#each steps as _, n (n)}<i class:on={n === i}></i>{/each}</div>
      <div class="tr-acts">
        {#if !last}<button class="link tr-skip" type="button" onclick={end}>{t('tour_skip')}</button>{/if}
        <span class="tr-grow"></span>
        {#if i > 0}<button class="btn sm" type="button" onclick={prev}>{t('back')}</button>{/if}
        <button class="btn primary sm" type="button" onclick={next}>{last ? t('tour_done') : i === 0 ? t('tour_go') : t('tour_next')}</button>
      </div>
    </div>
  </div>
{/if}

<style>
  .tr-back{position:fixed;inset:0;z-index:70;display:grid;place-items:center;padding:16px;background:rgba(4,14,32,.55);backdrop-filter:blur(3px);animation:tr-fade .25s ease-out both}
  .tr-offer{width:min(100%,420px);padding:26px 20px 18px;text-align:center;animation:tr-pop .4s var(--ease-enter) both}
  .tr-offer h3{font-size:19px;margin-top:12px}.tr-offer p{margin:8px 0 0;line-height:1.5;font-size:14.5px}
  .tr-badge{width:58px;height:58px;margin:0 auto;border-radius:50%;display:grid;place-items:center;background:var(--sage);color:var(--forest);animation:tr-spin 1.4s var(--ease-enter) both}
  .tr-offer .tr-acts{margin-top:18px}.tr-offer .tr-acts .btn{flex:1}
  .tr-later{font-size:12.5px!important;margin-top:12px!important}
  .tr-layer{position:fixed;inset:0;z-index:70}
  .tr-dim{position:absolute;inset:0;background:rgba(4,14,32,.6);animation:tr-fade .25s ease-out both}
  .tr-spot{position:absolute;border-radius:18px;box-shadow:0 0 0 3px #f2c94c,0 0 0 9999px rgba(4,14,32,.6);pointer-events:none;
    transition:left .35s var(--ease-move),top .35s var(--ease-move),width .35s var(--ease-move),height .35s var(--ease-move)}
  .tr-spot::after{content:"";position:absolute;inset:-3px;border-radius:inherit;border:2px solid #f2c94c;animation:tr-pulse 1.8s ease-out infinite}
  .tr-card{position:absolute;padding:16px 16px 12px;box-shadow:var(--shadow-2);outline:none;
    transition:left .35s var(--ease-move),top .35s var(--ease-move)}
  .tr-card.center{text-align:center}
  .tr-body{animation:tr-in .3s var(--ease-enter) both}
  .tr-count{display:block;font-size:12px;font-weight:700;color:var(--warn);letter-spacing:.02em}
  .tr-card h3{font-size:17px;margin-top:4px}.tr-card p{margin:6px 0 0;font-size:14px;line-height:1.5;color:var(--mute)}
  .tr-dots{display:flex;gap:5px;justify-content:center;margin-top:12px}
  .tr-dots i{width:6px;height:6px;border-radius:6px;background:var(--line);transition:width .3s var(--ease-move),background-color .3s}
  .tr-dots i.on{width:18px;background:var(--gold)}
  .tr-acts{display:flex;align-items:center;gap:8px;margin-top:12px}.tr-grow{flex:1}
  .tr-skip{padding:0;min-height:0;font-size:13px;color:var(--mute)}
  .tr-arrow{position:absolute;width:14px;height:14px;background:var(--card);border:1px solid var(--line);transform:rotate(45deg)}
  .tr-arrow.up{top:-8px;margin-left:-7px;border-right:0;border-bottom:0}
  .tr-arrow.down{bottom:-8px;margin-left:-7px;border-left:0;border-top:0}
  .tr-arrow.left{left:-8px;margin-top:-7px;border-right:0;border-top:0}
  @keyframes tr-fade{from{opacity:0}}
  @keyframes tr-pop{from{opacity:0;transform:translateY(14px) scale(.96)}}
  @keyframes tr-in{from{opacity:0;transform:translateY(6px)}}
  @keyframes tr-spin{from{opacity:0;transform:rotate(-120deg) scale(.6)}}
  @keyframes tr-pulse{from{opacity:.9;transform:scale(1)}to{opacity:0;transform:scale(1.18)}}
  @media(prefers-reduced-motion:reduce){.tr-spot,.tr-card{transition:none}.tr-spot::after{animation:none}}
</style>
