import { describe, expect, it } from 'vitest';
import { amountDueNow, apr, checkLoan, creditProfile, loanState, monthlyEquivalent, overBurden, portfolio, schedule, splitPayment, type Loan, type LoanPenalty } from './loans';
import type { Transaction } from './types';

const loan = (o: Partial<Loan> = {}): Loan => ({ id: 'L', workspace_id: 'w', client_id: 'c', guarantor_client_id: null, group_name: null, currency: 'HTG', principal_cents: 1000000, fee_cents: 20000,
  rate_bp: 300, method: 'declining', frequency: 'monthly', installments: 6, first_due: '2026-02-01', grace_days: 3, late_fee_cents: 25000, purpose: '', capacity_cents: null,
  status: 'active', closed_at: null, close_note: null, created_at: '', ...o });
const pay = (o: Partial<Transaction>): Transaction => ({ id: Math.random().toString(), workspace_id: 'w', client_id: 'c', type: 'loan_in', currency: 'HTG', amount_cents: 0, effect_cents: 0,
  session_id: null, group_id: null, hand_id: null, cycle: null, reverses_id: null, note: null, occurred_at: '2026-02-01T12:00:00Z', created_at: '', client_ref: null, receipt_no: 'x',
  verify_code: null, balance_after_cents: null, progress_done: null, progress_total: null, loan_id: 'L', ...o });

describe('Mikwo-kredi schedule (same numbers as SQL loan_build_schedule)', () => {
  it('declining 10 000 HTG, 3 %/month, 6 months', () => {
    const s = schedule(loan());
    expect(s.map((x) => [x.principal_cents, x.interest_cents])).toEqual([[154598, 30000], [159236, 25362], [164013, 20585], [168933, 15665], [174001, 10597], [179219, 5377]]);
    expect(s.reduce((a, x) => a + x.principal_cents, 0)).toBe(1000000);
    expect(s.map((x) => x.due_date)).toEqual(['2026-02-01', '2026-03-01', '2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01']);
  });
  it('flat weekly: same interest on the first amount', () => {
    const s = schedule(loan({ method: 'flat', frequency: 'weekly', installments: 4, principal_cents: 400000, rate_bp: 260 }));
    expect(s.every((x) => x.interest_cents === 2400 && x.principal_cents === 100000)).toBe(true);
    expect(s[1].due_date).toBe('2026-02-08');
  });
  it('0 % rate and rounding: the last installment takes the remainder', () => {
    const s = schedule(loan({ rate_bp: 0, principal_cents: 100000, installments: 3 }));
    expect(s.map((x) => x.principal_cents)).toEqual([33334, 33334, 33332]);
  });
});

describe('real cost (APR / TEG) — a flat rate never hides its cost', () => {
  it('declining 3 %/month without fee = 36 % per year', () => {
    expect(apr(1000000, 0, schedule(loan()), 'monthly')).toBeCloseTo(36, 1);
  });
  it('the same nominal rate costs more when flat, and the opening fee adds to it', () => {
    const flat = apr(1000000, 0, schedule(loan({ method: 'flat' })), 'monthly');
    const withFee = apr(1000000, 20000, schedule(loan()), 'monthly');
    expect(flat).toBeGreaterThan(36 + 20);        // flat 3 % ≈ 61 % per year
    expect(withFee).toBeGreaterThan(36);
  });
});

describe('checks, capacity', () => {
  const base = { principal: 1000000, fee: 20000, rateBp: 300, installments: 6, firstDue: '2026-02-01', today: '2026-01-10', frequency: 'monthly' as const };
  it('same limits as the server', () => {
    expect(checkLoan(base)).toBeNull();
    expect(checkLoan({ ...base, rateBp: 1100 })).toBe('invalid_rate');
    expect(checkLoan({ ...base, fee: 200000 })).toBe('invalid_fee');
    expect(checkLoan({ ...base, firstDue: '2026-01-01' })).toBe('invalid_date');
    expect(checkLoan({ ...base, installments: 104 })).toBe('term_too_long');
  });
  it('over-indebtedness warning above half of the free cash', () => {
    expect(monthlyEquivalent(10000, 'weekly')).toBe(43333);
    expect(overBurden(200000, 300000)).toBe(true);
    expect(overBurden(150000, 300000)).toBe(false);
    expect(overBurden(999999, null)).toBe(false);
  });
});

describe('repayments, lateness, portfolio (same order as SQL loan_pay)', () => {
  const l = loan(), rows = schedule(l);
  it('penalty first, then interest, then principal', () => {
    const pens: LoanPenalty[] = [{ id: 'p', workspace_id: 'w', loan_id: 'L', n: 1, amount_cents: 25000, created_at: '' }];
    expect(splitPayment(l, rows, pens, [], 30000)).toEqual({ penalty: 25000, interest: 5000, principal: 0 });
    expect(splitPayment(l, rows, [], [pay({ loan_interest_cents: 20000, loan_principal_cents: 0 })], 164598)).toEqual({ penalty: 0, interest: 10000, principal: 154598 });
    expect(splitPayment(l, rows, [], [], 99999999)).toBeNull();
  });
  it('state: installments paid, days late, amount due now', () => {
    const paid1 = [pay({ loan_interest_cents: 30000, loan_principal_cents: 154598 })];
    const s = loanState(l, rows, [], paid1, '2026-03-20');
    expect(s.paidInstallments).toBe(1);
    expect(s.daysLate).toBe(19);                         // installment 2 was due on 1 March
    expect(s.lateInstallments).toEqual([2]);
    expect(amountDueNow(s)).toBe(184598);
    expect(s.remaining).toBe(1107586 - 184598);
  });
  it('PAR30 counts the principal of loans more than 30 days late', () => {
    const late = loan({ id: 'A' }), ok = loan({ id: 'B', first_due: '2026-04-01' });
    const all = [...schedule(late), ...schedule(ok)];
    const p = portfolio([late, ok], all, [], [], '2026-03-15', 'HTG');
    expect(p.active).toBe(2);
    expect(p.outstanding).toBe(2000000);
    expect(p.par30).toBe(1000000);                       // loan A: 42 days late
    expect(p.par30Ratio).toBe(0.5);
  });
});

describe('credit history of a client (360° view)', () => {
  it('counts installments paid by their due date + grace days', () => {
    const l = loan(), rows = schedule(l);
    const p = (n: number, at: string) => pay({ loan_principal_cents: rows[n].principal_cents, loan_interest_cents: rows[n].interest_cents, occurred_at: `${at}T15:00:00Z` });
    const txs = [p(0, '2026-02-01'), p(1, '2026-03-10')];               // #1 on time, #2 9 days late (grace 3)
    const c = creditProfile('c', [l], rows, [], txs, '2026-03-15');
    expect(c).toMatchObject({ loans: 1, active: 1, installmentsDue: 2, onTime: 1, currentDaysLate: 0, level: 'watch' });
    expect(creditProfile('c', [l], rows, [], [p(0, '2026-02-02')], '2026-05-01').level).toBe('risk');   // 2 installments late, > 30 days
    expect(creditProfile('nobody', [l], rows, [], [], '2026-03-15').level).toBe('none');
  });
});
