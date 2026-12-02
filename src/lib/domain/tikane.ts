import type { Client, RuleError, TikaneSession } from './types';
import { addPeriod } from './dates';
import { depositFee } from './fees';

export const expectedDeposit = (s: TikaneSession, made: number): number => (s.kind === 'fixed' ? s.base_cents : s.base_cents * (made + 1));
export type Check<T> = ({ ok: true } & T) | { ok: false; error: RuleError };

export function checkDeposit(a: { session: TikaneSession; client: Client; isMember: boolean; made: number; today: string; amount?: number; feeSoFar?: number }): Check<{ amount: number; number: number; fee: number }> {
  const { session: s, client, isMember, made, today } = a;
  if (!isMember) return { ok: false, error: 'not_a_member' };
  if (client.status !== 'active') return { ok: false, error: 'client_suspended' };
  if (s.end_date && today > s.end_date) return { ok: false, error: 'session_ended' };
  if (made >= s.deposits_target) return { ok: false, error: 'deposits_complete' };
  const amount = expectedDeposit(s, made);
  if (a.amount !== undefined && a.amount !== amount) return { ok: false, error: 'wrong_amount' };
  return { ok: true, amount, number: made + 1, fee: depositFee(s, made + 1, amount, a.feeSoFar ?? 0) };
}

export function checkWithdrawal(a: { session: TikaneSession; isMember: boolean; made: number; balance: number; amount: number; today: string }): Check<object> {
  const { session: s } = a;
  if (!a.isMember) return { ok: false, error: 'not_a_member' };
  if (s.withdrawal_policy === 'completed' && a.made < s.deposits_target) return { ok: false, error: 'withdrawal_not_allowed' };
  if (s.withdrawal_policy === 'date' && (!s.withdrawal_date || a.today < s.withdrawal_date)) return { ok: false, error: 'withdrawal_not_allowed' };
  if (!(a.amount > 0)) return { ok: false, error: 'invalid_amount' };
  if (a.amount > a.balance) return { ok: false, error: 'insufficient_balance' };
  return { ok: true };
}

export const nextDueDate = (s: TikaneSession, made: number): string => addPeriod(s.start_date, made, s.frequency, s.frequency_days);
export const isLate = (s: TikaneSession, made: number, today: string): boolean =>
  made < s.deposits_target && !(s.end_date && today > s.end_date) && nextDueDate(s, made) < today;
