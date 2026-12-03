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
  // a loan disbursement shows the amount lent, the opening fee kept and the cash handed over; a repayment shows its split
  rows.push([t(`tx_${tx.type}` as Key), (tx.effect_cents < 0 ? '− ' : '+ ') + formatMoney(tx.type === 'deposit' || tx.type === 'loan_out' ? tx.amount_cents : Math.abs(tx.effect_cents), tx.currency, o.locale)]);
  if (tx.type === 'loan_out') { rows.push([t('r_loan_fee'), formatMoney(tx.fee_cents ?? 0, tx.currency, o.locale)], [t('r_loan_net'), formatMoney(tx.amount_cents - (tx.fee_cents ?? 0), tx.currency, o.locale)]); }
  if (tx.type === 'loan_in') {
    if (tx.loan_penalty_cents) rows.push([t('r_loan_penalty'), formatMoney(tx.loan_penalty_cents, tx.currency, o.locale)]);
    rows.push([t('r_loan_interest'), formatMoney(tx.loan_interest_cents ?? 0, tx.currency, o.locale)], [t('r_loan_principal'), formatMoney(tx.loan_principal_cents ?? 0, tx.currency, o.locale)]);
  }
  const fee = tx.fee_cents ?? 0;
  if (fee > 0 && (tx.type === 'deposit' || tx.type === 'payout')) {
    rows.push([t('r_fee'), '− ' + formatMoney(fee, tx.currency, o.locale)]);
    rows.push([tx.type === 'payout' ? t('r_net_paid') : t('r_net'), formatMoney(tx.amount_cents - fee, tx.currency, o.locale)]);
  }
  if (tx.balance_after_cents != null) rows.push([tx.loan_id ? t('r_loan_left') : t('r_balance'), formatMoney(tx.balance_after_cents, tx.currency, o.locale)]);
  if (tx.type === 'loan_in' && tx.progress_done != null && tx.progress_total != null) rows.push([t('r_loan_inst'), `${tx.progress_done} / ${tx.progress_total}`]);
  if (tx.type === 'deposit' && tx.progress_done != null && tx.progress_total != null) rows.push([t('r_dep_no'), `${tx.progress_done} / ${tx.progress_total}`], [t('r_left'), String(tx.progress_total - tx.progress_done)]);
  if (tx.type === 'contribution' && tx.progress_done != null && tx.progress_total != null) rows.push([t('r_ctb_no'), `${tx.progress_done} / ${tx.progress_total}`]);
  if (tx.type === 'payout' && tx.progress_done != null && tx.progress_total != null) rows.push([t('sb_round'), `${tx.progress_done} / ${tx.progress_total}`]);
  if (tx.type === 'sol_in' && tx.progress_done != null) rows.push([t('r_sol_no'), String(tx.progress_done)]);
  if (tx.verify_code) rows.push([t('r_code'), tx.verify_code]);
  return rows;
}

/** Who issued the receipt: printed in the header (name, phone, location). */
export interface ReceiptHead { business: string; phone?: string | null; address?: string | null; /** storage path of the business logo */ logo?: string | null }
export const headLine = (h: ReceiptHead): string => [h.phone, h.address].filter(Boolean).join(' · ');

/** Bank-slip receipt image (like a teller receipt): issuer header, title + number, the amount in a framed box,
 *  label/value lines in a monospace column, verification QR, two signature lines, "customer copy", torn bottom edge.
 *  `highlight` = label of the amount row. `qr` = verification link (absent while the receipt is provisional/offline). */
export function drawReceipt(head: ReceiptHead, rows: Row[], provisional: boolean, highlight: string, qr: string | null = null, logo: HTMLImageElement | null = null): HTMLCanvasElement {
  const contact = headLine(head);
  const amountRow = rows.find(([l]) => l === highlight);
  const no = rows[0]?.[1] ?? '';
  const lines = rows.slice(1).filter(([l]) => l !== highlight);
  const W = 720, PAD = 48, RH = 50;
  const LOGO = logo ? 92 : 0;
  const HEAD = (contact ? 236 : 206) + LOGO, BOX = amountRow ? 150 : 0, QR = qr ? 250 : 0, SIGN = 120, FOOT = 150, TEAR = 18;
  const H = HEAD + BOX + 24 + lines.length * RH + (provisional ? 64 : 16) + QR + SIGN + FOOT + TEAR;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const F = 'system-ui,-apple-system,Segoe UI,Roboto,sans-serif', M = 'ui-monospace,SFMono-Regular,Menlo,Consolas,"Roboto Mono",monospace';
  const INK = '#12261d', MUTE = '#5d6f65', FOREST = '#1b3c31', GOLD = '#c9a646', RULE = '#cfd8d1';
  const fit = (x: string, w: number) => { while (x.length > 3 && g.measureText(x).width > w) x = x.slice(0, -2); return x; };
  const hr = (y: number, dash = false, color = RULE, w = 2) => { g.setLineDash(dash ? [6, 6] : []); g.strokeStyle = color; g.lineWidth = w; g.beginPath(); g.moveTo(PAD, y); g.lineTo(W - PAD, y); g.stroke(); g.setLineDash([]); };
  const center = (txt: string, y: number, font: string, color: string, max = W - 2 * PAD) => { g.font = font; g.fillStyle = color; g.textAlign = 'center'; g.fillText(fit(txt, max), W / 2, y); g.textAlign = 'left'; };

  // paper + faint security pattern
  g.fillStyle = '#fbfaf5'; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(27,60,49,.035)'; g.lineWidth = 1;
  for (let x = -H; x < W; x += 14) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + H, H); g.stroke(); }
  // top band
  g.fillStyle = FOREST; g.fillRect(0, 0, W, 14); g.fillStyle = GOLD; g.fillRect(0, 14, W, 4);

  // issuer
  // business logo, centred above the name (kept in proportion inside an 80 px box)
  if (logo) {
    const k = Math.min(80 / logo.naturalWidth, 80 / logo.naturalHeight), lw = logo.naturalWidth * k, lh = logo.naturalHeight * k;
    g.drawImage(logo, (W - lw) / 2, 34 + (80 - lh) / 2, lw, lh);
  }
  center(head.business || '·', 78 + LOGO, `800 34px ${F}`, FOREST);
  let y = 78 + LOGO;
  if (contact) { y += 32; center(contact, y, `500 19px ${F}`, MUTE); }
  y += 28; hr(y, false, FOREST, 3); hr(y + 6, false, FOREST, 1);
  // title + receipt number
  y += 46; g.save(); g.font = `700 20px ${F}`; (g as unknown as { letterSpacing: string }).letterSpacing = '4px'; center(t('r_title').toUpperCase(), y, `700 20px ${F}`, INK); g.restore();
  y += 34; center(`${t('r_no')} ${no}`, y, `600 22px ${M}`, MUTE);
  y = HEAD;

  // amount box
  if (amountRow) {
    const bx = PAD, by = y, bw = W - 2 * PAD, bh = BOX - 22;
    g.fillStyle = '#eef4ef'; g.fillRect(bx, by, bw, bh);
    g.strokeStyle = FOREST; g.lineWidth = 2; g.strokeRect(bx, by, bw, bh);
    g.fillStyle = FOREST; g.fillRect(bx, by, 8, bh);
    center(amountRow[0].toUpperCase(), by + 40, `700 18px ${F}`, MUTE);
    center(amountRow[1], by + 96, `800 46px ${M}`, INK, bw - 40);
    y += BOX;
  }

  // detail lines
  y += 8;
  for (const [label, value] of lines) {
    y += RH - 16;
    g.textAlign = 'left'; g.fillStyle = MUTE; g.font = `600 17px ${F}`; g.fillText(fit(label.toUpperCase(), 280), PAD, y);
    g.textAlign = 'right'; g.fillStyle = INK; g.font = `700 21px ${M}`; g.fillText(fit(value, W - 2 * PAD - 300), W - PAD, y);
    g.textAlign = 'left'; hr(y + 14, true); y += 16;
  }
  if (provisional) {
    y += 16; g.fillStyle = '#fff4dc'; g.fillRect(PAD, y, W - 2 * PAD, 40); g.strokeStyle = '#d9a440'; g.lineWidth = 1.5; g.strokeRect(PAD, y, W - 2 * PAD, 40);
    center(t('provisional'), y + 27, `600 17px ${F}`, '#8a5a00'); y += 48;
  } else y += 16;

  if (qr) {
    const size = 180, qx = (W - size) / 2, qy = y + 14;
    g.fillStyle = '#fff'; g.fillRect(qx - 10, qy - 10, size + 20, size + 20); g.strokeStyle = RULE; g.lineWidth = 2; g.strokeRect(qx - 10, qy - 10, size + 20, size + 20);
    drawQr(g, qr, qx, qy, size);
    center(t('r_scan'), qy + size + 40, `600 16px ${F}`, MUTE);
    y += QR;
  }

  // signatures
  const sy = y + 70, half = (W - 2 * PAD - 40) / 2;
  g.strokeStyle = INK; g.lineWidth = 1.5;
  for (const [i, lbl] of [t('r_sign_agent'), t('r_sign_client')].entries()) {
    const x0 = PAD + i * (half + 40);
    g.beginPath(); g.moveTo(x0, sy); g.lineTo(x0 + half, sy); g.stroke();
    g.fillStyle = MUTE; g.font = `500 15px ${F}`; g.textAlign = 'center'; g.fillText(fit(lbl, half), x0 + half / 2, sy + 24); g.textAlign = 'left';
  }
  y += SIGN;

  // footer: customer copy, thanks, website
  hr(y, false, FOREST, 1);
  center(t('r_copy').toUpperCase(), y + 30, `700 15px ${F}`, FOREST);
  g.font = `600 17px ${F}`;
  const thanks = t('r_thanks'), words = thanks.split(' ');
  let tl = [thanks];
  if (g.measureText(thanks).width > W - 2 * PAD) {                // balanced break on two lines
    let best = 1, diff = Infinity;
    for (let i = 1; i < words.length; i++) {
      const d = Math.abs(g.measureText(words.slice(0, i).join(' ')).width - g.measureText(words.slice(i).join(' ')).width);
      if (d < diff) { diff = d; best = i; }
    }
    tl = [words.slice(0, best).join(' '), words.slice(best).join(' ')];
  }
  tl.slice(0, 2).forEach((l, i) => center(l, y + 64 + i * 24, `600 17px ${F}`, INK));
  center('www.biznimerik.com', y + 64 + tl.length * 24 + 12, `800 17px ${F}`, FOREST);

  // torn bottom edge
  g.fillStyle = '#e9ece8'; g.beginPath(); g.moveTo(0, H);
  for (let x = 0; x <= W; x += 24) { g.lineTo(x, H - TEAR + 4); g.lineTo(x + 12, H - 4); }
  g.lineTo(W, H); g.closePath(); g.fill();
  return c;
}

/** Share the receipt as a PNG (WhatsApp via the system share sheet); download it when sharing files isn't supported. */
export async function shareReceiptImage(head: ReceiptHead, tx: Transaction, rows: Row[]): Promise<'shared' | 'downloaded'> {
  const qr = tx.verify_code && tx.sync === 'synced' ? verifyUrl(tx.receipt_no, tx.verify_code) : null;
  const canvas = drawReceipt(head, rows, tx.sync !== 'synced', t(`tx_${tx.type}` as Key), qr, head.logo ? await (await import('./logo')).logoImage(head.logo) : null);
  const blob: Blob | null = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  if (!blob) throw new Error('image_failed');
  // receipts are meant for WhatsApp: prefer the share sheet, fall back to a real download
  return deliver(blob, `${tx.receipt_no}.png`, 'image/png', true);
}
