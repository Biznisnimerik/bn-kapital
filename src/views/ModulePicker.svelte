<script lang="ts">
  import { auth } from '../lib/state/auth.svelte';
  import { t, errText, ui } from '../lib/state/ui.svelte';
  import { MODULES, canChoose, maxModules, modulesOf } from '../lib/domain/modules';
  import { supabase } from '../lib/supabase';
  import Icon from '../lib/ui/Icon.svelte';
  import ModuleIcon from '../lib/ui/ModuleIcon.svelte';
  import LangSwitch from '../lib/ui/LangSwitch.svelte';
  import type { ModuleCode } from '../lib/domain/types';
  import type { Key } from '../lib/i18n';

  /** "Which services does your business offer?" — first screen after sign-in (modules not chosen yet), and in Settings.
   *  Modules that are not built yet are shown as "coming soon" and cannot be ticked (no promise the app does not keep). */
  let { embedded = false, ondone }: { embedded?: boolean; ondone?: () => void } = $props();
  const ws = $derived(auth.workspace);
  let picked = $state<ModuleCode[]>(auth.workspace?.modules ?? (auth.workspace?.modules === null ? [] : modulesOf(auth.workspace)));
  let err = $state(''), busy = $state(false);
  const max = $derived(ws ? maxModules(ws, auth.plan) : 6);
  /** modules that already hold data: they stay on for good (the server refuses to remove them too) */
  let used = $state<ModuleCode[]>([]);
  async function loadUsed() {
    const db = auth.db;
    const local: ModuleCode[] = [];
    if (db) {
      const sav = await db.savAccounts.toArray();
      if (await db.sessions.count()) local.push('tikane');
      if (await db.groups.count()) local.push('sabotay');
      if (await db.funds.count()) local.push('solidarite');
      if (await db.loans.count()) local.push('kredi');
      if (sav.some((a) => a.kind !== 'goal')) local.push('epay');
      if (sav.some((a) => a.kind === 'goal')) local.push('ekonomi');
    }
    used = local;
    if (!ui.online) return;
    const { data, error } = await supabase.rpc('my_used_modules');
    if (!error && Array.isArray(data)) used = [...new Set([...local, ...(data as ModuleCode[])])];
  }
  $effect(() => { void loadUsed(); });
  const locked = (m: ModuleCode) => used.includes(m) && (ws?.modules ?? []).includes(m);
  const full = $derived(picked.length >= max);
  function toggle(m: ModuleCode) {
    err = '';
    if (picked.includes(m)) {
      if (locked(m)) { err = t('e_module_has_data'); return; }
      picked = picked.filter((x) => x !== m);
    } else if (!full) picked = [...picked, m];
    else if (max === 1 && !picked.some(locked)) picked = [m];   // one-module plan: choosing another replaces it, only while it holds no data
    else err = ws?.plan === 'free' ? t('mod_trial_full', { n: max }) : t('mod_plan_full', { plan: (ws?.plan ?? '').toUpperCase(), n: max });
  }
  async function save() {
    if (!ws) return;
    if (!picked.length) { err = t('mod_pick_one'); return; }
    const c = canChoose(ws, auth.plan, picked, used.filter((m) => (ws.modules ?? []).includes(m)));
    if (!c.ok) { err = t(`e_${c.error}` as Key); return; }
    busy = true;
    try { await auth.setModules(picked); ui.say(t('saved')); ondone?.(); } catch (x) { err = errText(x); } finally { busy = false; }
  }
</script>

<div class:panel={!embedded} class="mods-wrap">
  <div class="mods">
    {#if !embedded}<div style="display:flex;justify-content:flex-end"><LangSwitch /></div>{/if}
    <h1 class:sm={embedded}>{t('mod_title')}</h1>
    <p class="muted">{t('mod_help')}</p>
    {#if ws && max < 6}<div class="banner" role="status">{ws.plan === 'free' ? t('mod_trial_rule', { n: max }) : t('mod_limit', { plan: ws.plan.toUpperCase(), n: max })} <a href="#/billing">{t('bl_choose')}</a></div>{/if}
    <p class="muted rule">{t('mod_data_rule')}</p>
    <div class="mgrid" role="group" aria-label={t('mod_title')}>
      {#each MODULES as m (m.code)}
        {@const on = picked.includes(m.code)}
        <button type="button" class="mcard" class:on class:soon={!m.ready} aria-pressed={m.ready ? on : undefined} disabled={!m.ready || busy} onclick={() => toggle(m.code)}>
          <span class="mic"><ModuleIcon code={m.code} /></span>
          <span class="mtxt"><b>{t(`mod_${m.code}` as Key)}</b><small>{t(`mod_${m.code}_d` as Key)}</small></span>
          {#if !m.ready}<span class="badge">{t('mod_soon')}</span>
          {:else if locked(m.code)}<span class="badge lk" title={t('mod_in_use')}><Icon name="lock" size={12} /> {t('mod_in_use')}</span>
          {:else}<span class="tick" aria-hidden="true">{#if on}<svg viewBox="0 0 24 24" width="16" height="16"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>{/if}</span>{/if}
        </button>
      {/each}
    </div>
    <div class="err" role="alert">{err}</div>
    <button class="btn primary block" type="button" disabled={busy || !picked.length} onclick={save}>{busy ? t('loading') : embedded ? t('save') : t('mod_continue')}</button>
    {#if !embedded}<button class="btn block" type="button" style="margin-top:10px" onclick={() => auth.signOut()}>{t('signout')}</button>{/if}
  </div>
</div>

<style>
  .mods-wrap.panel{min-height:100vh;align-items:center}
  .mods{width:min(100%,640px);margin:0 auto;padding:8px 0 24px}
  h1{margin:16px 0 6px}
  h1.sm{font-size:20px;margin-top:4px}
  .mgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px;margin:14px 0 6px}
  .mcard{display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:12px;text-align:left;padding:14px;border-radius:18px;border:2px solid var(--line);background:var(--card);color:inherit;font:inherit;cursor:pointer;min-height:76px;transition:border-color .2s,box-shadow .2s,transform .12s}
  .mcard:active:not(:disabled){transform:scale(.985)}
  .mcard.on{border-color:var(--ok);box-shadow:var(--shadow-2)}
  .mcard.soon{cursor:default;opacity:.62}
  .mcard:focus-visible{outline:3px solid var(--ok);outline-offset:2px}
  .mic{display:grid;place-items:center;width:44px;height:44px;border-radius:14px;background:var(--sage,#dcebdf);color:var(--forest,#1e4234)}
  .mcard.on .mic{background:var(--forest,#1e4234);color:#fff}
  .mtxt{display:flex;flex-direction:column;gap:2px;min-width:0}
  .mtxt b{font-size:16.5px}
  .mtxt small{color:var(--mute);font-size:13.5px;line-height:1.45}
  .tick{display:grid;place-items:center;width:24px;height:24px;border-radius:50%;border:2px solid var(--line)}
  .mcard.on .tick{background:var(--ok);border-color:var(--ok)}
  .rule{font-size:13.5px;margin:8px 0 0}
  .lk{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
  .tick svg{stroke:#fff;fill:none;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}
</style>
