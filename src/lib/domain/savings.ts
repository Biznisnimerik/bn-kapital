import type { Currency, Transaction } from './types';
import { haitiToday } from './dates';

/** Epay. Same rules as the SQL functions sav_* (supabase/migrations/20261203150000_epay.sql). */
export interface SavAccount { id: string; workspace_id: string; client_id: string; account_no: string; currency: Currency; rate_bp: number; min_interest_cents: number;
  status: 'active' | 'closed'; note: string; opened_at: string; closed_at: string | null; created_at: string; updated_at?: string;
  /** Kès Ekonomi (goal savings): kind = 'goal' */ kind?: 'epay' | 'goal'; goal_name?: string; target_cents?: number | null; target_date?: string | null;
  plan_freq?: PlanFreq | null; plan_cents?: number | null; locked?: boolean; unlocked_at?: string | null; unlock_note?: string | null }
export type PlanFreq = 'daily' | 'weekly' | 'monthly';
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

// ---------- Kès Ekonomi (goal savings). Same rules as SQL eko_* (supabase/migrations/20261204090000_ekonomi_qr_repair.sql) ----------
export const isGoal = (a: Pick<SavAccount, 'kind'>): boolean => a.kind === 'goal';
/** Locked = the client chose "no withdrawal before the goal": until the target amount OR the target date is reached. */
export function goalLocked(a: SavAccount, balance: number, today: string): boolean {
  return isGoal(a) && !!a.locked && balance < (a.target_cents ?? 0) && (!a.target_date || today < a.target_date);
}
export interface GoalProgress { saved: number; target: number; left: number; pct: number; reached: boolean; daysLeft: number | null; perPeriod: number | null; onTrack: boolean | null }
const dayNum = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))) / 864e5;
const PERIOD_DAYS: Record<PlanFreq, number> = { daily: 1, weekly: 7, monthly: 30 };
/** Progress of a goal; perPeriod = what is still needed per planned period to reach the target on its date (rounded up). */
export function goalProgress(a: SavAccount, balance: number, today: string): GoalProgress {
  const target = a.target_cents ?? 0, saved = Math.max(0, balance), left = Math.max(0, target - saved), reached = target > 0 && saved >= target;
  const pct = target > 0 ? Math.min(100, Math.floor((saved * 100) / target)) : 0;
  const daysLeft = a.target_date ? Math.max(0, dayNum(a.target_date) - dayNum(today)) : null;
  let perPeriod: number | null = null, onTrack: boolean | null = null;
  if (daysLeft !== null && !reached) {
    const periods = Math.max(1, Math.ceil(daysLeft / PERIOD_DAYS[a.plan_freq ?? 'monthly']));
    perPeriod = Math.ceil(left / periods);
    if (a.plan_cents) onTrack = a.plan_cents >= perPeriod;
  }
  return { saved, target, left, pct, reached, daysLeft, perPeriod, onTrack };
}
