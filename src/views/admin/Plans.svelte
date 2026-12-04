<script lang="ts">
  import { supabase } from '../../lib/supabase';
  import { ui } from '../../lib/state/ui.svelte';
  import { auth } from '../../lib/state/auth.svelte';
  import type { PlanRow } from '../../lib/domain/types';
  import { a } from './i18n';
  import { rpc, errMsg, num, adminData } from './lib.svelte';

  /** Everything a plan offers is edited here: price, limits, services, client page, offline, badge, tagline and the advantages text. */
  type L = 'ht' | 'fr' | 'en';
  const LANGS: [L, string][] = [['ht', 'Kreyòl'], ['fr', 'Français'], ['en', 'English']];
  type Edit = PlanRow & { feat: Record<L, string>; tag: Record<L, string>; lang: L };
  let plans = $state<Edit[]>([]), err = $state(''), busy = $state<string | null>(null);
  async function load() {
    const { data, error } = await supabase.from('plans').select('*').order('price_htg');
    if (error) { err = errMsg(error); return; }
    plans = (data as PlanRow[]).map((p) => ({
      ...p, max_modules: p.max_modules ?? 6, recommended: !!p.recommended, lang: 'ht',
      feat: { ht: (p.features?.ht ?? []).join('\n'), fr: (p.features?.fr ?? []).join('\n'), en: (p.features?.en ?? []).join('\n') },
      tag: { ht: p.tagline?.ht ?? '', fr: p.tagline?.fr ?? '', en: p.tagline?.en ?? '' }
    }));
  }
  void load();
  const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 12).map((x) => x.slice(0, 120));
  /** empty field = no limit */
  const cap = (v: unknown) => (v === null || v === undefined || String(v).trim() === '' ? null : Math.max(0, Math.round(Number(v))));
  async function save(p: Edit) {
    busy = p.code;
    try {
      const features: Partial<Record<L, string[]>> = {}, tagline: Partial<Record<L, string>> = {};
      for (const [l] of LANGS) { const f = lines(p.feat[l]); if (f.length) features[l] = f; const tg = p.tag[l].trim().slice(0, 80); if (tg) tagline[l] = tg; }
      await rpc('admin_update_plan_full', { p_code: p.code, p_name: p.name, p_price: Number(p.price_htg), p_max_tikane: Number(p.max_tikane_month), p_max_sabotay: Number(p.max_sabotay_month),
        p_offline: p.offline_enabled, p_links: p.participant_links, p_max_modules: Number(p.max_modules), p_features: features, p_tagline: tagline, p_recommended: !!p.recommended });
      await rpc('admin_set_plan_caps', { p_code: p.code, p_sol_funds: cap(p.max_sol_funds), p_loans: cap(p.max_loans), p_epay: cap(p.max_epay), p_goals: cap(p.max_goals) });
      await rpc('admin_set_plan_users', { p_code: p.code, p_users: cap(p.max_users) === null ? null : Math.max(1, cap(p.max_users) as number) });
      ui.say(a('saved')); await load();
      if (auth.plan?.code === p.code) auth.plan = plans.find((x) => x.code === p.code) ?? auth.plan;
    } catch (e) { ui.say(errMsg(e)); } finally { busy = null; }
  }
</script>

<p class="panel-help" style="margin:0 0 14px">{a('pl_help')}</p>
{#if err}<div class="al bad">{err}</div>{/if}
<div class="cols" style="margin-top:0">
  {#each plans as p (p.code)}
    <form class="apanel c6" onsubmit={(e) => { e.preventDefault(); void save(p); }}>
      <div class="ph"><span class="plan-tag" class:plus={p.code === 'plus'}>{p.code.toUpperCase()}</span><span class="sp"></span>
        <small style="color:var(--a-mute);font-weight:600">{a('pl_count', { n: num(adminData.stats?.by_plan[p.code] ?? 0) })}</small></div>
      <div class="grid2" style="grid-template-columns:1fr 1fr">
        <label class="fld"><span>{a('pl_name')}</span><input bind:value={p.name} maxlength="30" required /></label>
        <label class="fld"><span>{a('pl_price')}</span><input type="number" min={p.code === 'free' ? 0 : 1} max="1000000" bind:value={p.price_htg} disabled={p.code === 'free'} /></label>
      </div>
      <div class="grid2" style="grid-template-columns:1fr 1fr 1fr">
        <label class="fld"><span>{a('pl_mods')}</span><input type="number" min="1" max="6" bind:value={p.max_modules} /></label>
        <label class="fld"><span>{a('pl_tk')}</span><input type="number" min="0" max="1000" bind:value={p.max_tikane_month} /></label>
        <label class="fld"><span>{a('pl_sb')}</span><input type="number" min="0" max="1000" bind:value={p.max_sabotay_month} /></label>
      </div>
      <span class="fld" style="margin:4px 0 0"><span>{a('pl_caps')}</span></span>
      <div class="grid2" style="grid-template-columns:1fr 1fr">
        {#each [['max_sol_funds', 'pl_kes'], ['max_loans', 'pl_kredi'], ['max_epay', 'pl_epay'], ['max_goals', 'pl_ekonomi'], ['max_users', 'pl_users']] as [k, l] (k)}
          <label class="fld"><span>{a(l as 'pl_kes')}</span><input type="number" min="0" max="100000" placeholder={a('pl_nolimit')} bind:value={p[k as 'max_loans']} /></label>
        {/each}
      </div>
      <div class="chks">
        <label class="chk"><input type="checkbox" bind:checked={p.offline_enabled} /><b>{a('pl_offline')}</b></label>
        <label class="chk"><input type="checkbox" bind:checked={p.participant_links} /><b>{a('pl_links')}</b></label>
        <label class="chk"><input type="checkbox" bind:checked={p.recommended} /><b>{a('pl_reco')}</b></label>
      </div>
      <div class="ltabs" role="tablist" aria-label={a('pl_texts')}>
        <span class="lt-title">{a('pl_texts')}</span>
        {#each LANGS as [l, name] (l)}<button type="button" role="tab" aria-selected={p.lang === l} onclick={() => (p.lang = l)}>{name}</button>{/each}
      </div>
      <label class="fld"><span>{a('pl_tagline')}</span><input bind:value={p.tag[p.lang]} maxlength="80" placeholder={a('pl_tagline_ph')} /></label>
      <label class="fld"><span>{a('pl_features')}</span><textarea rows="6" bind:value={p.feat[p.lang]} placeholder={a('pl_features_ph')}></textarea>
        <small style="color:var(--a-mute)">{a('pl_features_help', { n: lines(p.feat[p.lang]).length })}</small></label>
      <div class="actions"><button class="abtn pri" disabled={busy === p.code}>{a('pl_save', { name: p.name })}</button></div>
    </form>
  {/each}
</div>

<style>
  .chks{display:flex;flex-wrap:wrap;gap:4px 16px;margin:4px 0 8px}
  .ltabs{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:10px 0 6px;padding-top:12px;border-top:1px solid var(--a-line,rgba(0,0,0,.1))}
  .lt-title{font-weight:700;font-size:13px;margin-right:auto}
  .ltabs button{border:1.5px solid var(--a-line,rgba(0,0,0,.15));background:none;color:inherit;font:inherit;font-size:12.5px;font-weight:600;padding:5px 11px;border-radius:999px;cursor:pointer}
  .ltabs button[aria-selected='true']{background:var(--a-accent,#1d7a4a);border-color:var(--a-accent,#1d7a4a);color:#fff}
  textarea{width:100%;font:inherit;resize:vertical}
</style>
