import type { Currency } from './types';
/** "1250.50" or "1250,5" -> 125050 cents. Returns null when invalid or zero. Never uses floats. */
export function parseAmountToCents(input: string): number | null {
  const s = input.trim().replace(',', '.');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  const cents = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  return cents > 0 ? cents : null;
}
export function formatMoney(cents: number, currency: Currency, locale = 'en'): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(cents / 100);
}
