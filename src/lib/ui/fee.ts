import { t, locale } from '../state/ui.svelte';
import { parseAmountToCents, formatMoney } from '../domain/money';
import { bpToPercent, feeKind, feeValue, parsePercentToBp } from '../domain/fees';
import type { Currency, Fee, FeeKind } from '../domain/types';

export interface FeeForm { kind: FeeKind; value: string }
export const blankFee = (): FeeForm => ({ kind: 'none', value: '' });

/** Form text -> stored fee. null = invalid input. `maxDeposits`: Ti Kane deposits target (fee must leave at least one deposit). */
export function parseFee(f: FeeForm, maxDeposits: number): { fee_kind: FeeKind; fee_value: number } | null {
  if (f.kind === 'none') return { fee_kind: 'none', fee_value: 0 };
  if (f.kind === 'fixed') { const c = parseAmountToCents(f.value); return c ? { fee_kind: 'fixed', fee_value: c } : null; }
  if (f.kind === 'percent') { const bp = parsePercentToBp(f.value); return bp ? { fee_kind: 'percent', fee_value: bp } : null; }
  const n = Number(f.value.trim());
  return Number.isInteger(n) && n >= 1 && n < maxDeposits ? { fee_kind: 'deposits', fee_value: n } : null;
}

/** Human text for a fee, e.g. "5 %", "250,00 HTG", "1st deposit". */
export function feeText(f: Fee, currency: Currency, ctx: 'tk' | 'sb'): string {
  const v = feeValue(f);
  switch (feeKind(f)) {
    case 'fixed': return formatMoney(v, currency, locale()) + (ctx === 'tk' ? ` ${t('fee_per_member')}` : ` ${t('fee_per_payout')}`);
    case 'percent': return bpToPercent(v) + (ctx === 'tk' ? ` ${t('fee_per_deposit')}` : ` ${t('fee_per_payout')}`);
    case 'deposits': return ctx === 'tk' ? t('fee_first_n', { n: v }) : t('fee_n_ctb', { n: v });
    default: return t('fee_none');
  }
}
