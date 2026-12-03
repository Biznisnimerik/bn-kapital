<script lang="ts">
  import { supabase } from '../../lib/supabase';
  import { ui } from '../../lib/state/ui.svelte';
  import { a } from './i18n';
  import AIcon from './AIcon.svelte';
  import { rpc, errMsg, adminData } from './lib.svelte';

  type Method = { code: string; label: string; account_number: string; account_name: string; instructions: string; active: boolean };
  let methods = $state<Method[]>([]), err = $state(''), busy = $state<string | null>(null);
  async function load() {
    const { data, error } = await supabase.from('payment_methods').select('code, label, account_number, account_name, instructions, active').order('sort');
    if (error) err = errMsg(error); else methods = data as Method[];
  }
  void load();
  async function save(m: Method) {
    if (m.active && m.account_number.replace(/\D/g, '').length < 8) { ui.say(a('m_need_number')); return; }
    busy = m.code;
    try { await rpc('admin_set_payment_method', { p_code: m.code, p_number: m.account_number, p_name: m.account_name, p_active: m.active, p_instructions: m.instructions }); ui.say(a('saved')); await load(); void adminData.load(); }
    catch (e) { ui.say(errMsg(e)); } finally { busy = null; }
  }
</script>

<p class="panel-help" style="margin:0 0 14px">{a('m_help')}</p>
{#if err}<div class="al bad">{err}</div>{/if}
<div class="cols" style="margin-top:0">
  {#each methods as m (m.code)}
    <form class="apanel c6" onsubmit={(e) => { e.preventDefault(); void save(m); }}>
      <div class="ph"><i class="kic"><AIcon name="phone" size={15} /></i><span>{m.label}</span><span class="sp"></span><span class="pill2 {m.active ? 'ok' : 'mute'}">{m.active ? a('m_on') : a('m_off')}</span></div>
      <div class="grid2">
        <label class="fld"><span>{a('m_number')}</span><input bind:value={m.account_number} inputmode="tel" maxlength="30" placeholder="509 …" /></label>
        <label class="fld"><span>{a('m_name')}</span><input bind:value={m.account_name} maxlength="60" /></label>
      </div>
      <label class="fld"><span>{a('m_instr')}</span><textarea bind:value={m.instructions} maxlength="500" placeholder={a('m_instr_ph')}></textarea></label>
      <label class="chk"><input type="checkbox" bind:checked={m.active} /><b>{a('m_active')}</b></label>
      <div class="actions"><button class="abtn pri" disabled={busy === m.code}><AIcon name="save" size={16} />{a('m_save')}</button></div>
    </form>
  {/each}
</div>
