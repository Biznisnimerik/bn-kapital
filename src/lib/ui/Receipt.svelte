<script lang="ts">
  import Dialog from './Dialog.svelte';
  import { live } from '../data/live.svelte';
  import { auth } from '../state/auth.svelte';
  import { t, ui, locale } from '../state/ui.svelte';
  import { receiptRows, shareReceiptImage, headLine } from '../receipt';
  import { qrSvgPath, verifyUrl } from '../qr';
  import type { Client, SabotayGroup, SolFund, TikaneSession, Transaction } from '../domain/types';
  import type { Key } from '../i18n';

  const tx = live<Transaction | undefined>(async () => {
    const ref = ui.receiptRef; if (!ref || !auth.db) return undefined;
    return (await auth.db.transactions.get(ref)) ?? (await auth.db.transactions.where('client_ref').equals(ref).first());
  }, undefined, () => ui.receiptRef);
  const clients = live(() => auth.db?.clients.toArray() ?? [], [] as Client[]);
  const sessions = live(() => auth.db?.sessions.toArray() ?? [], [] as TikaneSession[]);
  const groups = live(() => auth.db?.groups.toArray() ?? [], [] as SabotayGroup[]);
  const funds = live(() => auth.db?.funds.toArray() ?? [], [] as SolFund[]);
  const savs = live(() => auth.db?.savAccounts.toArray() ?? [], [] as { id: string; account_no: string }[]);
  const head = $derived({ business: auth.workspace?.business_name ?? '', phone: auth.workspace?.phone, address: auth.workspace?.address, logo: auth.workspace?.logo_path });
  let logoSrc = $state<string | null>(null);
  $effect(() => { const p = head.logo; logoSrc = null; if (p) void import('../logo').then((m) => m.logoDataUrl(p)).then((u) => { if (head.logo === p) logoSrc = u; }); });
  // QR only once the server has confirmed the receipt (it then has its verification code)
  const qr = $derived(tx.value?.verify_code && tx.value.sync === 'synced' ? qrSvgPath(verifyUrl(tx.value.receipt_no, tx.value.verify_code)) : null);
  const rows = $derived(tx.value ? receiptRows(tx.value, {
    person: clients.value.find((c) => c.id === tx.value?.client_id)?.name ?? '',
    account: tx.value.session_id ? sessions.value.find((s) => s.id === tx.value?.session_id)?.name ?? null
      : tx.value.group_id ? `${groups.value.find((g) => g.id === tx.value?.group_id)?.name ?? ''} · ${t('sb_round')} ${tx.value.cycle ?? ''}`
      : tx.value.fund_id ? funds.value.find((f) => f.id === tx.value?.fund_id)?.name ?? null
      : tx.value.loan_id ? t('mod_kredi')
      : tx.value.sav_account_id ? `${t('nav_epay')} ${savs.value.find((s) => s.id === tx.value?.sav_account_id)?.account_no ?? ''}` : null, locale: locale() }) : []);
  const amount = $derived(tx.value ? rows.find(([l]) => l === t(`tx_${tx.value!.type}` as Key)) : undefined);
  const close = () => (ui.receiptRef = null);
  async function share() {
    if (!tx.value) return;
    try { if ((await shareReceiptImage(head, tx.value, rows)) === 'downloaded') ui.say(t('image_saved')); } catch (x) { ui.say((x as Error).message === 'open_in_browser' ? t('dl_open_browser') : t('e_generic')); }
  }
</script>

<Dialog open={!!ui.receiptRef && !!tx.value} onclose={close}>
  <div class="slip">
    <div class="rh">{#if logoSrc}<img class="rlogo" src={logoSrc} alt="" width="56" height="56" />{/if}<b>{head.business}</b>{#if headLine(head)}<small>{headLine(head)}</small>{/if}
      <span class="rtitle">{t('r_title')}</span><span class="rno">{t('r_no')} <span>{rows[0]?.[1] ?? ''}</span></span></div>
    {#if amount}<div class="ramount"><span>{amount[0]}</span><b>{amount[1]}</b></div>{/if}
    {#each rows.slice(1).filter((r) => r !== amount) as [label, value]}<div class="rrow" class:code={label === t('r_code')}><span>{label}</span><b>{value}</b></div>{/each}
    {#if tx.value && tx.value.sync !== 'synced'}<div class="banner warn" style="margin-top:12px">{tx.value.sync === 'failed' ? t('failed') : t('provisional')}</div>{/if}
    {#if qr}<figure class="rqr"><svg viewBox="0 0 {qr.size} {qr.size}" role="img" aria-label={t('r_scan')}><rect width={qr.size} height={qr.size} fill="#fff" /><path d={qr.d} fill="#12261d" /></svg><figcaption>{t('r_scan')}</figcaption></figure>{/if}
    <div class="rcopy">{t('r_copy')}</div>
    <div class="rthanks"><b>{t('r_thanks')}</b><a href="https://www.biznimerik.com" target="_blank" rel="noopener">www.biznimerik.com</a></div>
  </div>
  <div class="bar"><button class="btn primary" onclick={share}>{t('share_image')}</button></div>
  <button class="btn block" style="margin-top:10px" onclick={close}>{t('close')}</button>
</Dialog>
