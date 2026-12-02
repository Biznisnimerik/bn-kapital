<script lang="ts">
  import { supabase } from '../lib/supabase';
  import { t, locale, errText } from '../lib/state/ui.svelte';
  import { formatMoney } from '../lib/domain/money';
  import { formatDate, haitiToday } from '../lib/domain/dates';
  import LangSwitch from '../lib/ui/LangSwitch.svelte';
  import type { Currency, TxType } from '../lib/domain/types';
  import type { Key } from '../lib/i18n';

  /** Anyone holding a receipt can check it was really issued (receipt number + 8-character code). */
  let no = $state(''), code = $state(''), busy = $state(false), err = $state('');
  let res = $state<{ valid: boolean; business?: string; receipt_no?: string; at?: string; type?: TxType; amount_cents?: number; fee_cents?: number; currency?: Currency; client?: string; reversed?: boolean } | null>(null);
  async function check(e: SubmitEvent) {
    e.preventDefault(); err = ''; res = null;
    if (!/^BNK-\d{8}-\d{6}$/.test(no.trim().toUpperCase()) || !/^[0-9A-F]{8}$/i.test(code.trim())) { err = t('vf_format'); return; }
    busy = true;
    try {
      const { data, error } = await supabase.rpc('verify_receipt', { p_receipt_no: no.trim().toUpperCase(), p_code: code.trim() });
      if (error) throw error;
      res = (data as typeof res) ?? { valid: false };
    } catch (x) { err = errText(x); } finally { busy = false; }
  }
</script>

<div class="public">
  <header class="pub-top"><a class="brand" href="#/" style="color:inherit;text-decoration:none"><img src="/logo.png" alt="" width="34" height="34" />Biznis Nimerik Kapital</a><LangSwitch /></header>
  <form class="card pub-msg" onsubmit={check} novalidate>
    <h2>{t('vf_title')}</h2>
    <p class="muted">{t('vf_help')}</p>
    <label class="field"><span>{t('r_no')}</span><input bind:value={no} placeholder="BNK-20261202-000123" autocapitalize="characters" maxlength="20" /></label>
    <label class="field"><span>{t('r_code')}</span><input bind:value={code} placeholder="A1B2C3D4" autocapitalize="characters" maxlength="8" /></label>
    <div class="err" role="alert">{err}</div>
    <button class="btn primary block" disabled={busy}>{busy ? t('loading') : t('vf_check')}</button>
    {#if res}
      {#if res.valid}
        <div class="banner" class:warn={res.reversed} style="margin-top:14px">{res.reversed ? t('vf_reversed') : t('vf_valid')}</div>
        <div class="rrow"><span>{t('business')}</span><b>{res.business}</b></div>
        <div class="rrow"><span>{t('r_person')}</span><b>{res.client}</b></div>
        <div class="rrow"><span>{t('r_date')}</span><b>{res.at ? formatDate(haitiToday(Date.parse(res.at))) : ''}</b></div>
        <div class="rrow"><span>{t(`tx_${res.type}` as Key)}</span><b>{formatMoney(res.amount_cents ?? 0, res.currency ?? 'HTG', locale())}</b></div>
        {#if res.fee_cents}<div class="rrow"><span>{t('r_fee')}</span><b>{formatMoney(res.fee_cents, res.currency ?? 'HTG', locale())}</b></div>{/if}
      {:else}<div class="banner warn" style="margin-top:14px;color:var(--err)">{t('vf_invalid')}</div>{/if}
    {/if}
  </form>
</div>
