<script lang="ts">
  import { supabase } from '../../lib/supabase';
  import { ui } from '../../lib/state/ui.svelte';
  import { a } from './i18n';
  import AIcon from './AIcon.svelte';
  import { rpc, errMsg, adminData } from './lib.svelte';
  import { checkAccount, groupDigits, METHOD_KINDS, type AccountKind, type MethodCode } from '../../lib/domain/billing';
  import { appSettings } from '../../lib/state/settings.svelte';

  /** Where businesses send the subscription: a phone number or a 6-digit agent account (shown big, with the account name). */
  type Method = { code: MethodCode; label: string; account_number: string; account_name: string; instructions: string; active: boolean; account_kind: AccountKind; currency?: 'HTG' | 'USD'; pay_link?: string; qr_path?: string };
  const KIND_LABEL: Record<AccountKind, string> = { phone: 'm_kind_phone', agent: 'm_kind_agent', pay_id: 'm_kind_pay_id', email: 'm_kind_email' };
  const NEED: Record<string, string> = { invalid_agent: 'm_need_agent', invalid_phone: 'm_need_number', invalid_pay_id: 'm_need_pay_id', invalid_email: 'm_need_email' };
  let methods = $state<Method[]>([]), err = $state(''), busy = $state<string | null>(null);
  async function load() {
    let r: { data: unknown; error: { message: string } | null } = await supabase.from('payment_methods').select('*').order('sort');
    // database without the 20261203100000 migration yet: no account_kind column, every method is a phone number
    if (r.error) err = errMsg(r.error); else methods = (r.data as Method[]).map((m) => ({ ...m, account_kind: m.account_kind ?? 'phone', pay_link: m.pay_link ?? '', currency: m.currency ?? 'HTG' }));
  }
  void load();
  // ---- QR code of Binance / Meru (public bucket pay-qr, written by admins only)
  const qrUrl = (m: Method) => (m.qr_path ? supabase.storage.from('pay-qr').getPublicUrl(m.qr_path).data.publicUrl : '');
  async function uploadQr(m: Method, e: Event) {
    const input = e.currentTarget as HTMLInputElement, file = input.files?.[0]; input.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 1048576) { ui.say(a('m_qr_bad')); return; }
    busy = m.code;
    try {
      const path = `${m.code}/qr-${Date.now()}.${file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'}`;
      const up = await supabase.storage.from('pay-qr').upload(path, file, { contentType: file.type, upsert: true });
      if (up.error) throw up.error;
      const old = m.qr_path;
      await rpc('admin_set_payment_qr', { p_code: m.code, p_path: path });
      if (old) void supabase.storage.from('pay-qr').remove([old]);
      ui.say(a('m_qr_saved')); await load();
    } catch (x) { ui.say(errMsg(x)); } finally { busy = null; }
  }
  async function removeQr(m: Method) {
    busy = m.code;
    try { const old = m.qr_path; await rpc('admin_set_payment_qr', { p_code: m.code, p_path: '' }); if (old) void supabase.storage.from('pay-qr').remove([old]); ui.say(a('m_qr_removed')); await load(); }
    catch (x) { ui.say(errMsg(x)); } finally { busy = null; }
  }
  async function save(m: Method) {
    if (m.active) {
      const bad = checkAccount(m.account_kind, m.account_number, m.account_name, m.pay_link ?? '', !!m.qr_path);
      if (bad) { ui.say(a(NEED[bad] as never)); return; }
      if (m.currency === 'USD' && !appSettings.usdRate) { ui.say(a('m_need_rate')); return; }
    }
    if (m.pay_link && !/^https:\/\/\S{4,}$/.test(m.pay_link.trim())) { ui.say(a('m_need_link')); return; }
    busy = m.code;
    try {
      await rpc('admin_set_payment_method', { p_code: m.code, p_number: m.account_number, p_name: m.account_name, p_active: m.active, p_instructions: m.instructions, p_kind: m.account_kind, p_link: (m.pay_link ?? '').trim() });
      ui.say(a('saved')); await load(); void adminData.load();
    } catch (e) { ui.say(errMsg(e)); } finally { busy = null; }
  }
</script>

<p class="panel-help" style="margin:0 0 14px">{a('m_help')}</p>
{#if err}<div class="al bad">{err}</div>{/if}
<div class="cols" style="margin-top:0">
  {#each methods as m (m.code)}
    <form class="apanel c6" onsubmit={(e) => { e.preventDefault(); void save(m); }}>
      <div class="ph"><i class="kic"><AIcon name="phone" size={15} /></i><span>{m.label}</span><span class="sp"></span><span class="pill2 mute">{m.currency === 'USD' ? a('m_cur_usd') : a('m_cur_htg')}</span><span class="pill2 {m.active ? 'ok' : 'mute'}">{m.active ? a('m_on') : a('m_off')}</span></div>
      {#if METHOD_KINDS[m.code]?.length > 1}<div class="seg" role="radiogroup" aria-label={a('m_kind')}>
        {#each METHOD_KINDS[m.code] as k (k)}<label class:on={m.account_kind === k}><input type="radio" bind:group={m.account_kind} value={k} />{a(KIND_LABEL[k] as never)}</label>{/each}
      </div>{/if}
      <div class="grid2">
        <label class="fld"><span>{m.account_kind === 'agent' ? a('m_agent_code') : m.account_kind === 'phone' ? a('m_number') : a(KIND_LABEL[m.account_kind] as never)}</span>
          <input bind:value={m.account_number} inputmode={m.account_kind === 'email' ? 'email' : 'numeric'} type={m.account_kind === 'email' ? 'email' : 'text'} maxlength={m.account_kind === 'agent' ? 7 : 60}
            placeholder={m.account_kind === 'agent' ? '123 456' : m.account_kind === 'pay_id' ? '123 456 789' : m.account_kind === 'email' ? 'kont@…' : '509 …'} /></label>
        <label class="fld"><span>{m.code === 'binance' || m.code === 'meru' ? a('m_name_private') : a('m_name')}</span><input bind:value={m.account_name} maxlength="60" required={m.account_kind === 'agent'} /></label>
      </div>
      {#if m.account_number.trim()}
        <div class="preview"><small>{a('m_preview')}</small><b class="code">{groupDigits(m.account_kind, m.account_number)}</b>{#if m.account_name.trim() && m.code !== 'binance' && m.code !== 'meru'}<span>{m.account_name}</span>{/if}</div>
      {/if}
      {#if m.code === 'binance' || m.code === 'meru'}<label class="fld"><span>{a('m_link')}</span><input type="url" bind:value={m.pay_link} maxlength="300" placeholder="https://…" /><small>{a('m_link_help')}</small></label>
        <div class="fld"><span>{a('m_qr')}</span>
          <div class="qrrow">
            {#if qrUrl(m)}<img src={qrUrl(m)} alt={a('m_qr')} width="120" height="120" />{/if}
            <div class="qract">
              <label class="abtn"><input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={busy === m.code} onchange={(e) => uploadQr(m, e)} />{m.qr_path ? a('m_qr_change') : a('m_qr_upload')}</label>
              {#if m.qr_path}<button type="button" class="abtn" disabled={busy === m.code} onclick={() => removeQr(m)}>{a('m_qr_remove')}</button>{/if}
            </div>
          </div>
          <small>{a('m_qr_help')}</small>
        </div>{/if}
      <label class="fld"><span>{a('m_instr')}</span><textarea bind:value={m.instructions} maxlength="500" placeholder={a('m_instr_ph')}></textarea></label>
      <label class="chk"><input type="checkbox" bind:checked={m.active} /><b>{a('m_active')}</b></label>
      <div class="actions"><button class="abtn pri" disabled={busy === m.code}><AIcon name="save" size={16} />{a('m_save')}</button></div>
    </form>
  {/each}
</div>

<style>
  .seg{display:inline-grid;grid-auto-flow:column;gap:4px;padding:4px;border-radius:12px;background:var(--a-soft,rgba(127,127,127,.12));margin:4px 0 10px}
  .seg label{display:flex;align-items:center;gap:6px;padding:7px 12px;border-radius:9px;font-size:13px;font-weight:600;cursor:pointer}
  .seg label.on{background:var(--a-card,#fff);box-shadow:0 1px 3px rgba(0,0,0,.12)}
  .seg input{position:absolute;opacity:0;pointer-events:none}
  .preview{display:flex;flex-direction:column;gap:2px;padding:10px 12px;border-radius:12px;border:1px dashed currentColor;margin:0 0 10px;opacity:.95}
  .preview small{opacity:.7}
  .qrrow{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:4px 0 6px}
  .qrrow img{border-radius:10px;background:#fff;padding:6px;object-fit:contain}
  .qract{display:flex;gap:8px;flex-wrap:wrap}
  .qract label{cursor:pointer}
  .preview .code{font:700 26px/1.2 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:.08em}
</style>
