import type { Currency, Transaction } from './types';
import { addPeriod } from './dates';
import { reversedIds } from './ledger';

/** Mikwo-kredi. Same rules as the SQL functions loan_* (supabase/migrations/20261203130000_mikwo_kredi.sql).
 *  The server computes and stores the real schedule; this file gives the same numbers for the preview,
 *  plus what only the app shows: the real yearly cost (APR / TEG), lateness, portfolio at risk. */
export type LoanMethod = 'declining' | 'flat';
export type LoanFrequency = 'weekly' | 'biweekly' | 'monthly';
export type LoanStatus = 'active' | 'paid' | 'written_off' | 'cancelled';
export interface Loan {
  id: string; workspace_id: string; client_id: string; guarantor_client_id: string | null; group_name: string | null; currency: Currency;
  principal_cents: number; fee_cents: number; rate_bp: number; method: LoanMethod; frequency: LoanFrequency; installments: number; first_due: string;
  grace_days: number; late_fee_cents: number; purpose: string; capacity_cents: number | null; status: LoanStatus; closed_at: string | null; close_note: string | null;
  created_at: string; updated_at?: string;
}
export interface Installment { id?: string; workspace_id?: string; loan_id: string; n: number; due_date: string; principal_cents: number; interest_cents: number; updated_at?: string }
export interface LoanPenalty { id: string; workspace_id: string; loan_id: string; n: number; amount_cents: number; created_at: string; updated_at?: string }

export const LIMITS = { maxRateBp: 1000, maxFeeRatio: 0.1, maxInstallments: 104, maxFirstDueDays: 92, maxTermDays: 1100 } as const;
export const periodsPerYear = (f: LoanFrequency): number => (f === 'weekly' ? 52 : f === 'biweekly' ? 26 : 12);
export const dueDate = (firstDue: string, i: number, f: LoanFrequency): string =>
  f === 'monthly' ? addPeriod(firstDue, i - 1, 'monthly') : addPeriod(firstDue, (i - 1) * (f === 'weekly' ? 7 : 14), 'daily');

/** Repayment schedule (integer cents). Declining: equal installments, interest on the remaining balance. Flat: interest on the first amount. */
export function schedule(l: Pick<Loan, 'id' | 'principal_cents' | 'rate_bp' | 'method' | 'frequency' | 'installments' | 'first_due'>): Installment[] {
  const r = (l.rate_bp / 10000) * 12 / periodsPerYear(l.frequency), n = l.installments, p = l.principal_cents;
  const pmt = l.method === 'declining' ? (r === 0 ? Math.ceil(p / n) : Math.round((p * r) / (1 - Math.pow(1 + r, -n)))) : 0;
  let bal = p; const out: Installment[] = [];
  for (let i = 1; i <= n; i++) {
    let it: number, pr: number;
    if (l.method === 'declining') { it = Math.round(bal * r); pr = i === n ? bal : Math.min(bal, Math.max(0, pmt - it)); }
    else { it = Math.round(p * r); pr = i === n ? bal : Math.floor(p / n); }
    bal -= pr;
    out.push({ loan_id: l.id, n: i, due_date: dueDate(l.first_due, i, l.frequency), principal_cents: pr, interest_cents: it });
  }
  return out;
}

/** Real yearly cost (APR / TEG, %): the periodic rate at which the money actually handed over (amount - opening fee)
 *  equals the installments, times periods per year. Shown for EVERY loan so a flat rate never hides its true cost. */
export function apr(principal: number, fee: number, rows: Pick<Installment, 'principal_cents' | 'interest_cents'>[], f: LoanFrequency): number {
  const net = principal - fee, pay = rows.map((x) => x.principal_cents + x.interest_cents);
  if (net <= 0 || !pay.length) return 0;
  const pv = (r: number) => pay.reduce((a, c, i) => a + c / Math.pow(1 + r, i + 1), 0);
  let lo = 0, hi = 1;
  if (pv(0) <= net) return 0;
  for (let k = 0; k < 200; k++) { const mid = (lo + hi) / 2; if (pv(mid) > net) lo = mid; else hi = mid; }
  return Math.round(((lo + hi) / 2) * periodsPerYear(f) * 10000) / 100;      // 2 decimals
}

export interface NewLoanCheck { principal: number; fee: number; rateBp: number; installments: number; firstDue: string; today: string; frequency: LoanFrequency }
export function checkLoan(c: NewLoanCheck): 'invalid_amount' | 'invalid_fee' | 'invalid_rate' | 'invalid_input' | 'invalid_date' | 'term_too_long' | null {
  if (!(c.principal > 0)) return 'invalid_amount';
  if (c.fee < 0 || c.fee * 10 > c.principal) return 'invalid_fee';
  if (!(c.rateBp >= 0 && c.rateBp <= LIMITS.maxRateBp)) return 'invalid_rate';
  if (!(Number.isInteger(c.installments) && c.installments >= 1 && c.installments <= LIMITS.maxInstallments)) return 'invalid_input';
  const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  if (!c.firstDue || c.firstDue < c.today || days(c.today, c.firstDue) > LIMITS.maxFirstDueDays) return 'invalid_date';
  if (days(c.today, dueDate(c.firstDue, c.installments, c.frequency)) > LIMITS.maxTermDays) return 'term_too_long';
  return null;
}

/** Monthly burden of one installment (for the repayment capacity check). */
export const monthlyEquivalent = (installment: number, f: LoanFrequency): number => Math.round((installment * periodsPerYear(f)) / 12);
/** Over-indebtedness warning: installments (monthly equivalent, this loan + other active loans) above half of the client's declared free cash. */
export const overBurden = (monthlyPayments: number, capacity: number | null): boolean => capacity !== null && capacity > 0 && monthlyPayments * 2 > capacity;

// ---------------------------------------------------------------- state of a loan
const loanTx = (txs: Transaction[], id: string) => txs.filter((t) => t.loan_id === id);
/** Repayments not reversed. */
export function repayments(txs: Transaction[], id: string): Transaction[] {
  const rev = reversedIds(txs);
  return loanTx(txs, id).filter((t) => t.type === 'loan_in' && !rev.has(t.id));
}
export interface LoanState {
  total: number; paid: number; remaining: number; principalOut: number; interestPaid: number; penaltiesDue: number; penaltiesPaid: number;
  paidInstallments: number; next: Installment | null; nextDue: number; daysLate: number; overdue: number; lateInstallments: number[];
}
/** Where the loan stands today: same order as the server (penalties, then each installment's interest then principal). */
export function loanState(l: Loan, rows: Installment[], penalties: LoanPenalty[], txs: Transaction[], today: string): LoanState {
  const ins = [...rows].filter((x) => x.loan_id === l.id).sort((a, b) => a.n - b.n);
  const pens = penalties.filter((p) => p.loan_id === l.id);
  const pay = repayments(txs, l.id);
  const sum = (k: 'loan_principal_cents' | 'loan_interest_cents' | 'loan_penalty_cents') => pay.reduce((a, t) => a + (t[k] ?? 0), 0);
  const pPaid = sum('loan_principal_cents'), iPaid = sum('loan_interest_cents'), penPaid = sum('loan_penalty_cents');
  const penTotal = pens.reduce((a, p) => a + p.amount_cents, 0);
  const total = ins.reduce((a, x) => a + x.principal_cents + x.interest_cents, 0) + penTotal;
  let applied = pPaid + iPaid, paidInstallments = 0, next: Installment | null = null, nextDue = 0, overdue = 0; const late: number[] = [];
  for (const x of ins) {
    const amt = x.principal_cents + x.interest_cents, cover = Math.min(applied, amt); applied -= cover;
    if (cover >= amt) { paidInstallments++; continue; }
    if (!next) { next = x; nextDue = amt - cover; }
    if (today > x.due_date) { overdue += amt - cover; if (today > addPeriod(x.due_date, l.grace_days, 'daily')) late.push(x.n); }
  }
  const firstLate = ins.find((x) => x.n === (next?.n ?? 0) && today > x.due_date);
  const daysLate = l.status === 'active' && firstLate ? Math.round((Date.parse(today) - Date.parse(firstLate.due_date)) / 864e5) : 0;
  return { total, paid: pPaid + iPaid + penPaid, remaining: total - pPaid - iPaid - penPaid, principalOut: l.principal_cents - pPaid, interestPaid: iPaid,
    penaltiesDue: penTotal - penPaid, penaltiesPaid: penPaid, paidInstallments, next, nextDue, daysLate, overdue, lateInstallments: late };
}
/** Amount to ask today: penalties owed + everything already due (or the next installment if nothing is late yet). */
export const amountDueNow = (s: LoanState): number => s.penaltiesDue + (s.overdue > 0 ? s.overdue : s.nextDue);

/** How a repayment will be split (same as SQL loan_pay): penalties, then interest / principal installment by installment. */
export function splitPayment(l: Loan, rows: Installment[], penalties: LoanPenalty[], txs: Transaction[], amount: number): { penalty: number; interest: number; principal: number } | null {
  const s = loanState(l, rows, penalties, txs, '9999-12-31');
  if (!(amount > 0) || amount > s.remaining) return null;
  let left = amount; const penalty = Math.min(left, Math.max(0, s.penaltiesDue)); left -= penalty;
  let applied = s.paid - s.penaltiesPaid, interest = 0, principal = 0;
  for (const x of [...rows].filter((r) => r.loan_id === l.id).sort((a, b) => a.n - b.n)) {
    for (const [part, need0] of [['i', x.interest_cents], ['p', x.principal_cents]] as const) {
      let need = need0;
      if (applied >= need) { applied -= need; continue; }
      need -= applied; applied = 0;
      const take = Math.min(left, need); left -= take;
      if (part === 'i') interest += take; else principal += take;
    }
    if (left === 0) break;
  }
  return { penalty, interest, principal };
}

// ---------------------------------------------------------------- portfolio (the business's view)
export interface Portfolio { currency: Currency; active: number; outstanding: number; par30: number; par30Ratio: number; disbursed: number; interestEarned: number; penaltiesEarned: number; writtenOff: number }
/** PAR30 = principal still out on loans more than 30 days late / all principal still out (5 % is the usual alarm level). */
export function portfolio(loans: Loan[], rows: Installment[], penalties: LoanPenalty[], txs: Transaction[], today: string, currency: Currency): Portfolio {
  let active = 0, outstanding = 0, par30 = 0, disbursed = 0, interestEarned = 0, penaltiesEarned = 0, writtenOff = 0;
  for (const l of loans.filter((x) => x.currency === currency)) {
    const s = loanState(l, rows, penalties, txs, today);
    if (l.status !== 'cancelled') disbursed += l.principal_cents;
    interestEarned += s.interestPaid; penaltiesEarned += s.penaltiesPaid;
    if (l.status === 'written_off') writtenOff += s.principalOut;
    if (l.status !== 'active') continue;
    active++; outstanding += s.principalOut;
    if (s.daysLate > 30) par30 += s.principalOut;
  }
  return { currency, active, outstanding, par30, par30Ratio: outstanding ? par30 / outstanding : 0, disbursed, interestEarned, penaltiesEarned, writtenOff };
}

// ---------------------------------------------------------------- client credit history (360° view)
/** How a person repaid: each installment is "on time" when the repayments covered it by its due date + grace days.
 *  An indicator to help the decision, never an automatic refusal. */
export interface CreditProfile { loans: number; active: number; paidOff: number; writtenOff: number; installmentsDue: number; onTime: number; currentDaysLate: number; level: 'none' | 'good' | 'watch' | 'risk' }
export function creditProfile(clientId: string, loans: Loan[], rows: Installment[], penalties: LoanPenalty[], txs: Transaction[], today: string): CreditProfile {
  const mine = loans.filter((l) => l.client_id === clientId && l.status !== 'cancelled');
  let installmentsDue = 0, onTime = 0, currentDaysLate = 0;
  for (const l of mine) {
    const ins = rows.filter((x) => x.loan_id === l.id).sort((a, b) => a.n - b.n);
    const pays = repayments(txs, l.id).sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
    let paidSoFar = 0, need = 0, k = 0;
    const coveredOn: string[] = [];
    for (const p of pays) {
      paidSoFar += (p.loan_principal_cents ?? 0) + (p.loan_interest_cents ?? 0);
      while (k < ins.length && paidSoFar >= need + ins[k].principal_cents + ins[k].interest_cents) { need += ins[k].principal_cents + ins[k].interest_cents; coveredOn.push(p.occurred_at.slice(0, 10)); k++; }
    }
    for (const [i, x] of ins.entries()) {
      if (x.due_date > today) continue;                                   // not due yet: not judged
      installmentsDue++;
      const limit = addPeriod(x.due_date, l.grace_days, 'daily');
      if (coveredOn[i] && coveredOn[i] <= limit) onTime++;
    }
    if (l.status === 'active') currentDaysLate = Math.max(currentDaysLate, loanState(l, rows, penalties, txs, today).daysLate);
  }
  const writtenOff = mine.filter((l) => l.status === 'written_off').length;
  const ratio = installmentsDue ? onTime / installmentsDue : 1;
  const level = !mine.length ? 'none' : writtenOff > 0 || currentDaysLate > 30 ? 'risk' : ratio < 0.9 || currentDaysLate > 0 ? 'watch' : 'good';
  return { loans: mine.length, active: mine.filter((l) => l.status === 'active').length, paidOff: mine.filter((l) => l.status === 'paid').length, writtenOff, installmentsDue, onTime, currentDaysLate, level };
}
