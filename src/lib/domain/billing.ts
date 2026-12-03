/** Price of N months of a plan, in whole HTG. Same formula as SQL billing_amount():
 *  1 month = price, 3 months -5 %, 6 months -10 %, 12 months = 10 months (2 free). Rounded to the nearest gourde. */
export const MONTH_CHOICES = [1, 3, 6, 12] as const;
export function billingAmount(price: number, months: number): number {
  switch (months) {
    case 1: return price;
    case 3: return Math.floor((price * 3 * 95 + 50) / 100);
    case 6: return Math.floor((price * 6 * 90 + 50) / 100);
    case 12: return price * 10;
    default: throw new Error('invalid_months');
  }
}
/** What the payer saves compared with paying month by month. */
export const billingSaving = (price: number, months: number): number => price * months - billingAmount(price, months);

/** Payment account published by the platform: a phone number, or a 6-digit agent code (with its account name). */
export type AccountKind = 'phone' | 'agent' | 'pay_id' | 'email';
/** MonCash / NatCash are paid in gourdes; Binance / Meru in US dollars (decided by the platform owner). */
export type MethodCode = 'moncash' | 'natcash' | 'binance' | 'meru';
export const METHOD_KINDS: Record<MethodCode, AccountKind[]> = { moncash: ['phone', 'agent'], natcash: ['phone', 'agent'], binance: ['pay_id'], meru: ['email'] };
/** HTG -> US cents at the BRH reference rate, rounded half up. Same formula as SQL usd_cents(). */
export const usdCents = (htg: number, rate: number): number => Math.round((htg * 100) / rate);
/** Same rules as SQL admin_set_payment_method (20261204090000). */
export function checkAccount(kind: AccountKind, number: string, name: string, link = '', hasQr = false): 'invalid_agent' | 'invalid_phone' | 'invalid_pay_id' | 'invalid_email' | null {
  const d = number.replace(/\D/g, ''), num = number.trim(), hasLink = /^https:\/\/\S{4,}$/.test(link.trim());
  // Binance / Meru: a Pay ID / e-mail, a link or a QR code; the holder's name is optional (never shown to payers)
  if (kind === 'pay_id') return (num || hasLink || hasQr) && (!num || /^\d{6,12}$/.test(d)) ? null : 'invalid_pay_id';
  if (kind === 'email') return (num || hasLink || hasQr) && (!num || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(num)) ? null : 'invalid_email';
  if (kind === 'agent') return /^\d{6}$/.test(d) && name.trim().length >= 2 ? null : 'invalid_agent';
  return d.length >= 8 && d.length <= 11 ? null : 'invalid_phone';
}
/** "123456" -> "123 456", "37123456" -> "3712 3456": easy to read aloud and to type on a phone. */
export function groupDigits(kind: AccountKind, number: string): string {
  if (kind === 'email') return number.trim().toLowerCase();
  const d = number.replace(/\D/g, '');
  if (kind === 'pay_id') return d.replace(/(\d{3})(?=\d)/g, '$1 ');
  if (kind === 'agent' && d.length === 6) return `${d.slice(0, 3)} ${d.slice(3)}`;
  if (d.length === 8) return `${d.slice(0, 4)} ${d.slice(4)}`;
  if (d.length === 11 && d.startsWith('509')) return `+509 ${d.slice(3, 7)} ${d.slice(7)}`;
  return number.trim();
}
