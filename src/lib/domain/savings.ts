import type { Currency, Transaction } from './types';
import { haitiToday } from './dates';

/** Epay. Same rules as the SQL functions sav_* (supabase/migrations/20261203150000_epay.sql). */
export interface SavAccount { id: string; workspace_id: string; client_id: string; account_no: string; currency: Currency; rate_bp: number; min_interest_cents: number;
  status: 'active' | 'closed'; note: string; opened_at: string; closed_at: string | null; created_at: string; updated_at?: string }
export interface SavInterest { id: string; workspace_id: string; account_id: string; month: string; avg_cents: number; amount_cents: number; tx_id: string | null; created_at: string; updated_at?: string }

export const MAX_RATE_BP = 2000;
const accTx = (txs: Transaction[], id: string) => txs.filter((t) => t.sav_account_id === id);
export const savBalance = (txs: Transaction[], id: string): number => accTx(txs, id).reduce((a, t) => a + t.effect_cents, 0);

const daysIn = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
/** Average of the end-of-day balances of a month (Haiti days), rounded to the cent. */
export function avgDailyBalance(txs: Transaction[], id: string, month: string): number {
  const mine = accTx(txs, id).map((t) => ({ d: haitiToday(Date.parse(t.occurred_at)), e: t.effect_cents }));
  const n = daysIn(month); let sum = 0;
  for (let k = 1; k <= n; k++) { const day = `${month}-${String(k).padStart(2, '0')}`; sum += mine.filter((x) => x.d <= day).reduce((a, x) => a + x.e, 0); }
  return Math.round(sum / n);
}
/** Interest of a finished month: average x yearly rate x days / 365; nothing below the account's minimum. */
export function monthInterest(a: Pick<SavAccount, 'rate_bp' | 'min_interest_cents'>, avg: number, month: string): number {
  if (a.rate_bp <= 0 || avg <= 0 || avg < a.min_interest_cents) return 0;
  return Math.round((avg * a.rate_bp / 10000) * daysIn(month) / 365);
}
/** 'YYYY-MM' of the previous month (Haiti). */
export function previousMonth(today: string): string {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/** Statement: transactions of the account in order, with the running balance (the "kanè" of the client). */
export function statement(txs: Transaction[], id: string): { tx: Transaction; balance: number }[] {
  let bal = 0;
  return accTx(txs, id).sort((a, b) => a.occurred_at.localeCompare(b.occurred_at) || a.created_at.localeCompare(b.created_at)).map((tx) => ({ tx, balance: (bal += tx.effect_cents) }));
}

export interface SavTotals { currency: Currency; accounts: number; held: number; interestPaid: number; depositsMonth: number; withdrawalsMonth: number }
export function savTotals(accounts: SavAccount[], txs: Transaction[], currency: Currency, month: string): SavTotals {
  const ids = new Set(accounts.filter((a) => a.currency === currency).map((a) => a.id));
  const mine = txs.filter((t) => t.sav_account_id && ids.has(t.sav_account_id));
  const inMonth = (t: Transaction) => haitiToday(Date.parse(t.occurred_at)).slice(0, 7) === month;
  return { currency, accounts: accounts.filter((a) => a.currency === currency && a.status === 'active').length, held: mine.reduce((a, t) => a + t.effect_cents, 0),
    interestPaid: mine.filter((t) => t.type === 'sav_int').reduce((a, t) => a + t.amount_cents, 0),
    depositsMonth: mine.filter((t) => t.type === 'sav_in' && inMonth(t)).reduce((a, t) => a + t.amount_cents, 0),
    withdrawalsMonth: mine.filter((t) => t.type === 'sav_out' && inMonth(t)).reduce((a, t) => a + t.amount_cents, 0) };
}
