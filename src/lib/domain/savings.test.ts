import { describe, expect, it } from 'vitest';
import { avgDailyBalance, monthInterest, previousMonth, savBalance, statement, savTotals, type SavAccount } from './savings';
import type { Transaction } from './types';

const tx = (o: Partial<Transaction>): Transaction => ({ id: Math.random().toString(), workspace_id: 'w', client_id: 'c', type: 'sav_in', currency: 'HTG', amount_cents: 0, effect_cents: 0,
  session_id: null, group_id: null, hand_id: null, cycle: null, reverses_id: null, note: null, occurred_at: '2026-11-01T17:00:00Z', created_at: '', client_ref: null, receipt_no: 'x', verify_code: null,
  balance_after_cents: null, progress_done: null, progress_total: null, sav_account_id: 'A', ...o });
const acc = (o: Partial<SavAccount> = {}): SavAccount => ({ id: 'A', workspace_id: 'w', client_id: 'c', account_no: 'EP-000001', currency: 'HTG', rate_bp: 600, min_interest_cents: 100000,
  status: 'active', note: '', opened_at: '', closed_at: null, created_at: '', ...o });

describe('Epay (same rules as SQL sav_*)', () => {
  const txs = [tx({ amount_cents: 1000000, effect_cents: 1000000, occurred_at: '2026-11-01T17:00:00Z' }), tx({ amount_cents: 1000000, effect_cents: 1000000, occurred_at: '2026-11-16T17:00:00Z' })];
  it('average daily balance and monthly interest (same as the SQL test: 73.97 HTG)', () => {
    expect(avgDailyBalance(txs, 'A', '2026-11')).toBe(1500000);
    expect(monthInterest(acc(), 1500000, '2026-11')).toBe(7397);
    expect(monthInterest(acc({ min_interest_cents: 5000000 }), 1500000, '2026-11')).toBe(0);
    expect(monthInterest(acc({ rate_bp: 0 }), 1500000, '2026-11')).toBe(0);
  });
  it('balance, statement with running balance, previous month', () => {
    const all = [...txs, tx({ type: 'sav_out', amount_cents: 500000, effect_cents: -500000, occurred_at: '2026-11-20T17:00:00Z' })];
    expect(savBalance(all, 'A')).toBe(1500000);
    expect(statement(all, 'A').map((x) => x.balance)).toEqual([1000000, 2000000, 1500000]);
    expect(previousMonth('2026-01-05')).toBe('2025-12');
    expect(savTotals([acc()], all, 'HTG', '2026-11')).toMatchObject({ accounts: 1, held: 1500000, depositsMonth: 2000000, withdrawalsMonth: 500000 });
  });
});
