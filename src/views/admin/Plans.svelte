<script lang="ts">
  import { supabase } from '../../lib/supabase';
  import { ui } from '../../lib/state/ui.svelte';
  import { auth } from '../../lib/state/auth.svelte';
  import type { PlanRow } from '../../lib/domain/types';
  import { a } from './i18n';
  import { rpc, errMsg, num, adminData } from './lib.svelte';

  let plans = $state<PlanRow[]>([]), err = $state(''), busy = $state<string | null>(null);
  async function load() {
    const { data, error } = await supabase.from('plans').select('*').order('price_htg');
    if (error) err = errMsg(error); else plans = data as PlanRow[];
  }
  void load();
  async function save(p: PlanRow) {
    busy = p.code;
    try {
      await rpc('admin_update_plan', { p_code: p.code, p_name: p.name, p_price: Number(p.price_htg), p_max_tikane: Number(p.max_tikane_month), p_max_sabotay: Number(p.max_sabotay_month), p_offline: p.offline_enabled, p_links: p.participant_links });
      ui.say(a('saved')); await load();
      if (auth.plan?.code === p.code) auth.plan = plans.find((x) => x.code === p.code) ?? auth.plan;
    } catch (e) { ui.say(errMsg(e)); } finally { busy = null; }
  }
</script>

<p class="panel-help" style="margin:0 0 14px">{a('pl_help')}</p>
{#if err}<div class="al bad">{err}</div>{/if}
<div class="cols" style="margin-top:0">
  {#each plans as p (p.code)}
    <form class="apanel c4" onsubmit={(e) => { e.preventDefault(); void save(p); }}>
      <div class="ph"><span class="plan-tag" class:plus={p.code === 'plus'}>{p.code.toUpperCase()}</span><span class="sp"></span>
        <small style="color:var(--a-mute);font-weight:600">{a('pl_count', { n: num(adminData.stats?.by_plan[p.code] ?? 0) })}</small></div>
      <label class="fld"><span>{a('pl_name')}</span><input bind:value={p.name} maxlength="30" required /></label>
      <label class="fld"><span>{a('pl_price')}</span><input type="number" min={p.code === 'free' ? 0 : 1} max="1000000" bind:value={p.price_htg} disabled={p.code === 'free'} /></label>
      <div class="grid2" style="grid-template-columns:1fr 1fr">
        <label class="fld"><span>{a('pl_tk')}</span><input type="number" min="0" max="1000" bind:value={p.max_tikane_month} /></label>
        <label class="fld"><span>{a('pl_sb')}</span><input type="number" min="0" max="1000" bind:value={p.max_sabotay_month} /></label>
      </div>
      <label class="chk"><input type="checkbox" bind:checked={p.offline_enabled} /><b>{a('pl_offline')}</b></label>
      <label class="chk"><input type="checkbox" bind:checked={p.participant_links} /><b>{a('pl_links')}</b></label>
      <div class="actions"><button class="abtn pri" disabled={busy === p.code}>{a('pl_save', { name: p.name })}</button></div>
    </form>
  {/each}
</div>
