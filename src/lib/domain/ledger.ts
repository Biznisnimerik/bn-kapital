import type { Transaction } from './types';
export const reversedIds = (txs: Transaction[]): Set<string> => new Set(txs.filter((t) => t.reverses_id).map((t) => t.reverses_id as string));
export function activeDeposits(txs: Transaction[], sessionId: string, clientId: string): Transaction[] {
  const rev = reversedIds(txs);
  return txs.filter((t) => t.session_id === sessionId && t.client_id === clientId && t.type === 'deposit' && !rev.has(t.id));
}
export const balance = (txs: Transaction[], sessionId: string, clientId: string): number =>
  txs.filter((t) => t.session_id === sessionId && t.client_id === clientId).reduce((a, t) => a + t.effect_cents, 0);
/** Money held for people (Ti Kane, Sabotay, Kès Solidarite). Loans are the business's own capital: they are shown in Mikwo-kredi, not here. */
export const totalHeld = (txs: Transaction[], currency: string): number =>
  txs.filter((t) => t.currency === currency && !t.loan_id).reduce((a, t) => a + t.effect_cents, 0);

import type { RuleError } from './types';
/** Organizer fees earned (deposits and payouts that were not reversed). */
export function feesEarned(txs: Transaction[], currency?: string): number {
  const rev = reversedIds(txs);
  return txs.filter((t) => (!currency || t.currency === currency) && (t.type === 'deposit' || t.type === 'payout') && !rev.has(t.id)).reduce((a, t) => a + (t.fee_cents ?? 0), 0);
}
/** Fees already taken from one member in one Ti Kane session. */
export const memberFees = (txs: Transaction[], sessionId: string, clientId: string): number => activeDeposits(txs, sessionId, clientId).reduce((a, t) => a + (t.fee_cents ?? 0), 0);
/** Same rules as the SQL function: a reversal can't be reversed, can't be repeated, and a deposit can't be reversed below zero balance. */
export function checkReversal(orig: Transaction | undefined, all: Transaction[]): { ok: true } | { ok: false; error: RuleError } {
  if (!orig) return { ok: false, error: 'original_not_found' };
  if (orig.type === 'reversal') return { ok: false, error: 'cannot_reverse_a_reversal' };
  const rev = reversedIds(all);
  if (rev.has(orig.id)) return { ok: false, error: 'already_reversed' };
  if (orig.type === 'contribution' && all.some((t) => t.group_id === orig.group_id && t.type === 'payout' && t.cycle === orig.cycle && !rev.has(t.id))) return { ok: false, error: 'reverse_payout_first' };
  if (orig.type === 'deposit' && orig.session_id && balance(all, orig.session_id, orig.client_id) - orig.effect_cents < 0) return { ok: false, error: 'balance_too_low' };
  // Kès Solidarite: help paid out is final; a contribution can be reversed only while the fund still holds it
  if (orig.type === 'sol_aid') return { ok: false, error: 'aid_cannot_be_reversed' };
  // Mikwo-kredi: a disbursement is undone by cancelling the loan; only the last repayment can be reversed
  if (orig.type === 'loan_out') return { ok: false, error: 'cancel_loan_instead' };
  // Epay: credited interest is final; a deposit cannot be reversed below zero
  if (orig.type === 'sav_int') return { ok: false, error: 'interest_cannot_be_reversed' };
  if (orig.sav_account_id && all.filter((t) => t.sav_account_id === orig.sav_account_id).reduce((a, t) => a + t.effect_cents, 0) - orig.effect_cents < 0) return { ok: false, error: 'balance_too_low' };
  if (orig.type === 'loan_in' && all.some((t) => t.loan_id === orig.loan_id && t.type === 'loan_in' && !rev.has(t.id) && t.id !== orig.id && t.occurred_at > orig.occurred_at)) return { ok: false, error: 'reverse_last_payment_first' };
  if (orig.type === 'sol_in' && orig.fund_id && all.filter((t) => t.fund_id === orig.fund_id).reduce((a, t) => a + t.effect_cents, 0) - orig.effect_cents < 0) return { ok: false, error: 'balance_too_low' };
  return { ok: true };
}
