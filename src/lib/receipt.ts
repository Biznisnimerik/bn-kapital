import type { Transaction } from './domain/types';
import { formatMoney } from './domain/money';
import { haitiParts } from './domain/dates';
import { t } from './state/ui.svelte';
import type { Key } from './i18n';
import { deliver } from './export/download';
import { drawQr, verifyUrl } from './qr';

const z2 = (n: number) => String(n).padStart(2, '0');
export type Row = [string, string];

/** Bank-style receipt lines: number, Haiti date/time, account, person, amount, balance after, deposit n of N. */
export function receiptRows(tx: Transaction, o: { person: string; account: string | null; locale: string }): Row[] {
  const p = haitiParts(Date.parse(tx.occurred_at));
  const rows: Row[] = [[t('r_no'), tx.receipt_no], [t('r_date'), `${z2(p.day)}/${z2(p.month)}/${p.year} ${z2(p.hour)}:${z2(p.minute)} (${t('haiti_time')})`]];
  if (o.account) rows.push([t('r_account'), o.account]);
  rows.push([t('r_person'), o.person]);
  rows.push([t(`tx_${tx.type}` as Key), (tx.effect_cents < 0 ? '− ' : '+ ') + formatMoney(tx.type === 'deposit' ? tx.amount_cents : Math.abs(tx.effect_cents), tx.currency, o.locale)]);
  const fee = tx.fee_cents ?? 0;
  if (fee > 0 && (tx.type === 'deposit' || tx.type === 'payout')) {
    rows.push([t('r_fee'), '− ' + formatMoney(fee, tx.currency, o.locale)]);
    rows.push([tx.type === 'payout' ? t('r_net_paid') : t('r_net'), formatMoney(tx.amount_cents - fee, tx.currency, o.locale)]);
  }
  if (tx.balance_after_cents != null) rows.push([t('r_balance'), formatMoney(tx.balance_after_cents, tx.currency, o.locale)]);
  if (tx.type === 'deposit' && tx.progress_done != null && tx.progress_total != null) rows.push([t('r_dep_no'), `${tx.progress_done} / ${tx.progress_total}`], [t('r_left'), String(tx.progress_total - tx.progress_done)]);
  if (tx.type === 'contribution' && tx.progress_done != null && tx.progress_total != null) rows.push([t('r_ctb_no'), `${tx.progress_done} / ${tx.progress_total}`]);
  if (tx.type === 'payout' && tx.progress_done != null && tx.progress_total != null) rows.push([t('sb_round'), `${tx.progress_done} / ${tx.progress_total}`]);
  if (tx.verify_code) rows.push([t('r_code'), tx.verify_code]);
  return rows;
}

/** Who issued the receipt: printed in the header (name, phone, location). */
export interface ReceiptHead { business: string; phone?: string | null; address?: string | null }
export const headLine = (h: ReceiptHead): string => [h.phone, h.address].filter(Boolean).join(' · ');

/** Bank-style receipt image. `qr` = verification link (absent while the receipt is provisional/offline). */
export function drawReceipt(head: ReceiptHead, rows: Row[], provisional: boolean, highlight: string, qr: string | null = null): HTMLCanvasElement {
  const contact = headLine(head), HEAD = contact ? 200 : 170, QR = qr ? 250 : 0;
  const W = 720, RH = 62, H = HEAD + 80 + rows.length * RH + (provisional ? 90 : 40) + QR + 76;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d') as CanvasRenderingContext2D, F = 'system-ui,-apple-system,Segoe UI,Roboto,sans-serif';
  const fit = (x: string, w: number) => { while (x.length > 3 && g.measureText(x).width > w) x = x.slice(0, -2); return x; };
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.fillStyle = '#1b3c31'; g.fillRect(0, 0, W, HEAD);
  g.fillStyle = '#fff'; g.font = `700 36px ${F}`; g.fillText(fit(head.business || '—', W - 80), 40, 76);
  if (contact) { g.fillStyle = '#f2e3a8'; g.font = `600 19px ${F}`; g.fillText(fit(contact, W - 80), 40, 108); }
  const y0 = contact ? 30 : 0;
  g.fillStyle = '#d5e9d0'; g.font = `600 20px ${F}`; g.fillText(t('receipt').toUpperCase(), 40, 118 + y0);
  g.font = `500 20px ${F}`; g.fillText(rows[0]?.[1] ?? '', 40, 146 + y0);
  g.setLineDash([8, 8]); g.strokeStyle = '#c9d3cb'; g.lineWidth = 2; let y = HEAD + 30;
  rows.slice(1).forEach(([label, value]) => {
    const big = label === highlight;
    g.fillStyle = '#5d6f65'; g.font = `500 20px ${F}`; g.textAlign = 'left'; g.fillText(fit(label, 240), 40, y);
    g.fillStyle = '#12261d'; g.font = `${big ? '800 34px' : '700 22px'} ${F}`; g.textAlign = 'right'; g.fillText(fit(value, W - 340), W - 40, y + (big ? 4 : 0));
    g.beginPath(); g.moveTo(40, y + 22); g.lineTo(W - 40, y + 22); g.stroke(); y += RH;
  });
  g.textAlign = 'left'; g.setLineDash([]);
  if (provisional) { g.fillStyle = '#9a6200'; g.font = `600 18px ${F}`; g.fillText(fit(t('provisional'), W - 80), 40, y + 20); y += 50; }
  if (qr) {
    // scan-to-verify: any phone camera opens the check page with this receipt filled in
    const size = 190, qx = (W - size) / 2, qy = y + 10;
    drawQr(g, qr, qx, qy, size);
    g.textAlign = 'center'; g.fillStyle = '#5d6f65'; g.font = `600 16px ${F}`; g.fillText(t('r_scan'), W / 2, qy + size + 26); g.textAlign = 'left';
  }
  // signature of the platform: thank-you line + website, centred under a thin gold rule
  g.fillStyle = '#e9d9a0'; g.fillRect(W / 2 - 40, H - 104, 80, 3);
  g.textAlign = 'center';
  g.fillStyle = '#1b3c31'; g.font = `700 18px ${F}`;
  // wrap the thank-you sentence on at most two centred lines (long in French)
  const thanks = t('r_thanks'), words = thanks.split(' ');
  let lines = [thanks];
  if (g.measureText(thanks).width > W - 100) {          // balanced break: two lines of similar length
    let best = 1, diff = Infinity;
    for (let i = 1; i < words.length; i++) {
      const d = Math.abs(g.measureText(words.slice(0, i).join(' ')).width - g.measureText(words.slice(i).join(' ')).width);
      if (d < diff) { diff = d; best = i; }
    }
    lines = [words.slice(0, best).join(' '), words.slice(best).join(' ')];
  }
  lines.slice(0, 2).forEach((l, i, a) => g.fillText(fit(l, W - 80), W / 2, H - 50 - (a.length - 1 - i) * 24));
  g.fillStyle = '#5d6f65'; g.font = `600 16px ${F}`; g.fillText('www.biznimerik.com', W / 2, H - 22);
  g.textAlign = 'left';
  return c;
}

/** Share the receipt as a PNG (WhatsApp via the system share sheet); download it when sharing files isn't supported. */
export async function shareReceiptImage(head: ReceiptHead, tx: Transaction, rows: Row[]): Promise<'shared' | 'downloaded'> {
  const qr = tx.verify_code && tx.sync === 'synced' ? verifyUrl(tx.receipt_no, tx.verify_code) : null;
  const canvas = drawReceipt(head, rows, tx.sync !== 'synced', t(`tx_${tx.type}` as Key), qr);
  const blob: Blob | null = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  if (!blob) throw new Error('image_failed');
  // receipts are meant for WhatsApp: prefer the share sheet, fall back to a real download
  return deliver(blob, `${tx.receipt_no}.png`, 'image/png', true);
}
