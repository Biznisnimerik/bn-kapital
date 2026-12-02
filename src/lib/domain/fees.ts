import type { Fee, FeeKind, RuleError } from './types';

/**
 * Organizer fee, chosen when a Ti Kane / Sabotay is created and frozen afterwards.
 * Same formulas as the SQL function record_transaction (integer cents, no floats).
 *  - fixed:    fee_value = cents (Ti Kane: total per member, taken from the first deposits; Sabotay: per payout)
 *  - percent:  fee_value = basis points (100 = 1 %), max 5000 (50 %)
 *  - deposits: Ti Kane = the first N deposits go to the organizer; Sabotay = N contributions per payout
 */
export const feeKind = (f: Fee): FeeKind => f.fee_kind ?? 'none';
export const feeValue = (f: Fee): number => f.fee_value ?? 0;
const pct = (amount: number, bp: number): number => Math.floor((amount * bp + 5000) / 10000);

/** Fee on deposit number `number` (1-based) of `amount`; `feeSoFar` = fees already taken from this member in this session. */
export function depositFee(f: Fee, number: number, amount: number, feeSoFar: number): number {
  const v = feeValue(f);
  switch (feeKind(f)) {
    case 'deposits': return number <= v ? amount : 0;
    case 'percent': return pct(amount, v);
    case 'fixed': return Math.min(amount, Math.max(0, v - feeSoFar));
    default: return 0;
  }
}

/** Fee kept on a Sabotay payout of `pot` (amountPerHand = contribution of one hand). */
export function payoutFee(f: Fee, pot: number, amountPerHand: number): number {
  const v = feeValue(f);
  switch (feeKind(f)) {
    case 'deposits': return Math.min(pot, v * amountPerHand);
    case 'percent': return pct(pot, v);
    case 'fixed': return Math.min(pot, v);
    default: return 0;
  }
}

/** Mirrors the SQL checks tikane_fee_ok / sabotay_fee_ok. `maxDeposits` = Ti Kane deposits target (Sabotay: 51). */
export function checkFee(f: Fee, maxDeposits: number): { ok: true } | { ok: false; error: RuleError } {
  const k = feeKind(f), v = feeValue(f);
  const ok = Number.isInteger(v) && (
    (k === 'none' && v === 0) || (k === 'fixed' && v > 0) || (k === 'percent' && v >= 1 && v <= 5000) ||
    (k === 'deposits' && v >= 1 && v < maxDeposits));
  return ok ? { ok: true } : { ok: false, error: 'invalid_fee' };
}

/** "2.5" -> 250 basis points. null when invalid. */
export function parsePercentToBp(input: string): number | null {
  const s = input.trim().replace(',', '.').replace('%', '').trim();
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(s)) return null;
  const [w, f = ''] = s.split('.');
  const bp = Number(w) * 100 + Number((f + '00').slice(0, 2));
  return bp >= 1 && bp <= 5000 ? bp : null;
}
export const bpToPercent = (bp: number): string => `${(bp / 100).toLocaleString('en', { maximumFractionDigits: 2 })} %`;
