<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { supabase } from '../lib/supabase';
  import { router } from '../lib/router.svelte';
  import { t, locale, errText } from '../lib/state/ui.svelte';
  import { formatMoney } from '../lib/domain/money';
  import { formatDate, haitiToday } from '../lib/domain/dates';
  import { parseVerifyText } from '../lib/qr';
  import LangSwitch from '../lib/ui/LangSwitch.svelte';
  import Icon from '../lib/ui/Icon.svelte';
  import type { Currency, TxType } from '../lib/domain/types';
  import type { Key } from '../lib/i18n';

  /**
   * Anyone holding a receipt can check it was really issued: type the number + code, scan the receipt's QR code
   * here, or point the phone's own camera at it (the QR is a link to this page, pre-filled and checked at once).
   */
  let no = $state(''), code = $state('');
  let busy = $state(false), err = $state('');
  let res = $state<{ valid: boolean; business?: string; business_phone?: string | null; receipt_no?: string; at?: string; type?: TxType; amount_cents?: number; fee_cents?: number; currency?: Currency; client?: string; reversed?: boolean } | null>(null);

  async function check(e?: SubmitEvent) {
    e?.preventDefault(); err = ''; res = null;
    if (!/^BNK-\d{8}-\d{6}$/.test(no.trim().toUpperCase()) || !/^[0-9A-F]{8}$/i.test(code.trim())) { err = t('vf_format'); return; }
    busy = true;
    try {
      const { data, error } = await supabase.rpc('verify_receipt', { p_receipt_no: no.trim().toUpperCase(), p_code: code.trim() });
      if (error) throw error;
      res = (data as typeof res) ?? { valid: false };
    } catch (x) { err = errText(x); } finally { busy = false; }
  }
  // opened from a scanned QR code (also when another QR is opened while this page is already showing): check right away
  $effect(() => {
    const qn = router.query.get('no'), qc = router.query.get('code');
    if (qn && qc) untrack(() => { no = qn.toUpperCase(); code = qc.toUpperCase(); void check(); });
  });

  // ---------- in-app scanner ----------
  let scanning = $state(false), video = $state<HTMLVideoElement>(), stream: MediaStream | null = null, raf = 0;
  type Detector = { detect: (s: CanvasImageSource) => Promise<{ rawValue: string }[]> };
  async function scan() {
    err = ''; res = null;
    if (!navigator.mediaDevices?.getUserMedia) { err = t('sc_unsupported'); return; }
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }); }
    catch { err = t('sc_denied'); return; }
    scanning = true;
    await Promise.resolve(); if (!video) return;
    video.srcObject = stream; await video.play().catch(() => {});
    const BD = (window as unknown as { BarcodeDetector?: new (o: object) => Detector }).BarcodeDetector;
    const det: Detector | null = BD ? new BD({ formats: ['qr_code'] }) : null;
    const jsqr = det ? null : (await import('jsqr')).default;          // iPhone / old Android: pure-JS decoder, loaded only now
    const canvas = document.createElement('canvas'), g = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
    const tick = async () => {
      if (!scanning || !video) return;
      let text: string | null = null;
      if (video.readyState >= 2) {
        if (det) { const r = await det.detect(video).catch(() => []); text = r[0]?.rawValue ?? null; }
        else if (jsqr) {
          canvas.width = video.videoWidth; canvas.height = video.videoHeight; g.drawImage(video, 0, 0);
          text = jsqr(g.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)?.data ?? null;
        }
      }
      const hit = text ? parseVerifyText(text) : null;
      if (hit) { stop(); no = hit.no; code = hit.code; navigator.vibrate?.(60); await check(); return; }
      if (text) err = t('sc_not_ours');
      raf = requestAnimationFrame(() => void tick());
    };
    void tick();
  }
  function stop() { scanning = false; cancelAnimationFrame(raf); stream?.getTracks().forEach((tr) => tr.stop()); stream = null; }
  onDestroy(stop);
</script>

<div class="public">
  <header class="pub-top"><a class="brand" href="#/" style="color:inherit;text-decoration:none"><img src="/logo.png" alt="" width="34" height="34" />Biznis Nimerik Kapital</a><LangSwitch /></header>
  <form class="card pub-msg" onsubmit={check} novalidate>
    <h2>{t('vf_title')}</h2>
    <p class="muted">{t('vf_help')}</p>
    {#if scanning}
      <div class="scanner"><video bind:this={video} playsinline muted></video><i aria-hidden="true"></i></div>
      <button class="btn block" type="button" onclick={stop}>{t('cancel')}</button>
    {:else}
      <button class="btn primary block" type="button" onclick={scan}><Icon name="qr" size={18} /> {t('sc_scan')}</button>
      <div class="divider">{t('sc_or_type')}</div>
      <label class="field"><span>{t('r_no')}</span><input bind:value={no} placeholder="BNK-20261202-000123" autocapitalize="characters" maxlength="20" /></label>
      <label class="field"><span>{t('r_code')}</span><input bind:value={code} placeholder="A1B2C3D4" autocapitalize="characters" maxlength="8" /></label>
      <div class="err" role="alert">{err}</div>
      <button class="btn block" disabled={busy}>{busy ? t('loading') : t('vf_check')}</button>
    {/if}
    {#if res}
      {#if res.valid}
        <div class="vf-ok" class:warn={res.reversed} role="status"><Icon name="check" size={22} /><b>{res.reversed ? t('vf_reversed') : t('vf_valid')}</b></div>
        <div class="rrow"><span>{t('business')}</span><b>{res.business}</b></div>
        {#if res.business_phone}<div class="rrow"><span>{t('phone').split(' (')[0]}</span><b><a href={`tel:${res.business_phone.replace(/[^\d+]/g, '')}`}>{res.business_phone}</a></b></div>{/if}
        <div class="rrow"><span>{t('r_no')}</span><b>{res.receipt_no}</b></div>
        <div class="rrow"><span>{t('r_person')}</span><b>{res.client}</b></div>
        <div class="rrow"><span>{t('r_date')}</span><b>{res.at ? formatDate(haitiToday(Date.parse(res.at))) : ''}</b></div>
        <div class="rrow"><span>{t(`tx_${res.type}` as Key)}</span><b>{formatMoney(res.amount_cents ?? 0, res.currency ?? 'HTG', locale())}</b></div>
        {#if res.fee_cents}<div class="rrow"><span>{t('r_fee')}</span><b>{formatMoney(res.fee_cents, res.currency ?? 'HTG', locale())}</b></div>{/if}
      {:else}<div class="banner warn" role="alert" style="margin-top:14px;color:var(--err)">{t('vf_invalid')}</div>{/if}
    {/if}
  </form>
</div>
