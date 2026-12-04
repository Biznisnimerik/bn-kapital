import { describe, expect, it } from 'vitest';
import { person360, txModule } from './person';
import { schedule, type Loan } from './loans';
import type { SavAccount } from './savings';
import type { SolFund, SolMember, SolRequest, Transaction } from './types';

const tx = (o: Partial<Transaction>): Transaction => ({ id: Math.random().toString(), workspace_id: 'w', client_id: 'c', type: 'deposit', currency: 'HTG', amount_cents: 0, effect_cents: 0,
  session_id: null, group_id: null, hand_id: null, cycle: null, reverses_id: null, note: null, occurred_at: '2026-03-10T15:00:00Z', created_at: '', client_ref: null, receipt_no: 'x', verify_code: null,
  balance_after_cents: null, progress_done: null, progress_total: null, ...o });
const fund: SolFund = { id: 'f', workspace_id: 'w', name: 'Kès', currency: 'HTG', contribution_cents: 50000, frequency: 'monthly', frequency_days: null,
  start_date: '2026-01-01', end_date: null, waiting_days: 0, approvals_required: 2, max_aid_cents: null, events: ['deces'], rules: '', created_at: '' };
const member: SolMember = { id: 'm', workspace_id: 'w', fund_id: 'f', client_id: 'c', role: 'member', joined_on: '2026-01-01', status: 'active', created_at: '' };
const request = (status: SolRequest['status']): SolRequest => ({ id: Math.random().toString(), workspace_id: 'w', fund_id: 'f', member_id: 'm', client_id: 'c', event: 'deces', event_date: '2026-02-01',
  description: '', amount_requested_cents: 100000, proof_note: null, status, verified_at: null, verify_note: null, amount_approved_cents: null, decided_at: null, decision_note: null, paid_tx_id: null, created_at: '' });
const loan = (o: Partial<Loan> = {}): Loan => ({ id: 'L', workspace_id: 'w', client_id: 'c', guarantor_client_id: null, group_name: null, currency: 'HTG', principal_cents: 1000000, fee_cents: 0,
  rate_bp: 300, method: 'declining', frequency: 'monthly', installments: 6, first_due: '2026-02-01', grace_days: 3, late_fee_cents: 0, purpose: '', capacity_cents: null,
  status: 'active', closed_at: null, close_note: null, created_at: '2026-01-01', ...o });
const sav = (o: Partial<SavAccount>): SavAccount => ({ id: 'A', workspace_id: 'w', client_id: 'c', account_no: 'EP-1', currency: 'HTG', rate_bp: 0, min_interest_cents: 0,
  status: 'active', note: '', opened_at: '2026-01-01', closed_at: null, created_at: '', kind: 'epay', ...o });
const empty = { sessions: [], members: [], groups: [], hands: [], funds: [], solMembers: [], solRequests: [], loans: [], installments: [], penalties: [], savAccounts: [], txs: [] };

describe('360° file of one person (every service, one ledger)', () => {
  it('a person with no account has an empty, neutral file', () => {
    const p = person360({ ...empty, clientId: 'c', today: '2026-03-15' });
    expect(p.used).toEqual([]);
    expect(p.credit.level).toBe('none');
    expect(p.totals360.HTG).toEqual({ held: 0, owed: 0, sbIn: 0, sbOut: 0, kesIn: 0, kesAid: 0 });
  });

  it('adds Kès, loan, Epay and goal accounts, and keeps other people out', () => {
    const l = loan(), rows = schedule(l).map((r) => ({ ...r, loan_id: 'L' }));
    const k1 = tx({ type: 'sol_in', fund_id: 'f', amount_cents: 50000, effect_cents: 50000 });
    const txs = [
      k1, tx({ type: 'sol_in', fund_id: 'f', amount_cents: 50000, effect_cents: 50000 }),
      tx({ type: 'reversal', fund_id: 'f', reverses_id: k1.id, effect_cents: -50000 }),               // a reversed contribution does not count
      tx({ type: 'sol_aid', fund_id: 'f', amount_cents: 80000, effect_cents: -80000 }),
      tx({ type: 'loan_out', loan_id: 'L', amount_cents: 1000000, effect_cents: -1000000 }),
      tx({ type: 'loan_in', loan_id: 'L', loan_principal_cents: rows[0].principal_cents, loan_interest_cents: rows[0].interest_cents, occurred_at: '2026-02-01T12:00:00Z' }),
      tx({ type: 'sav_in', sav_account_id: 'A', amount_cents: 300000, effect_cents: 300000 }),
      tx({ type: 'sav_in', sav_account_id: 'G', amount_cents: 200000, effect_cents: 200000 }),
      tx({ type: 'sav_in', sav_account_id: 'X', client_id: 'other', amount_cents: 999999, effect_cents: 999999 })
    ];
    const p = person360({ ...empty, clientId: 'c', today: '2026-03-15', txs,
      funds: [fund], solMembers: [member], solRequests: [request('paid'), request('submitted')],
      loans: [l, loan({ id: 'L2', client_id: 'other', guarantor_client_id: 'c' })], installments: rows,
      savAccounts: [sav({ id: 'A' }), sav({ id: 'G', kind: 'goal', goal_name: 'Lekòl', target_cents: 1000000 }), sav({ id: 'X', client_id: 'other' })] });

    expect(p.used).toEqual(['solidarite', 'kredi', 'epay', 'ekonomi']);
    expect(p.kes[0]).toMatchObject({ contributions: 1, contributed: 50000, late: 2, requests: 2, open: 1, aid: 80000 });
    expect(p.loans).toHaveLength(1);                                         // the loan they guarantee is not theirs
    expect(p.guarantees).toBe(1);
    expect(p.epay[0].balance).toBe(300000);
    expect(p.goals[0].progress.pct).toBe(20);
    const owed = p.loans[0].state.remaining;
    expect(p.totals360.HTG).toMatchObject({ held: 500000, owed, kesIn: 50000, kesAid: 80000 });
    expect(p.credit).toMatchObject({ loans: 1, installmentsDue: 2, onTime: 1 });
  });

  it('labels each transaction with its service, goals apart from Epay', () => {
    const accs = [{ id: 'A', kind: 'epay' as const }, { id: 'G', kind: 'goal' as const }];
    expect(txModule(tx({ session_id: 's' }), accs)).toBe('tikane');
    expect(txModule(tx({ group_id: 'g' }), accs)).toBe('sabotay');
    expect(txModule(tx({ fund_id: 'f' }), accs)).toBe('solidarite');
    expect(txModule(tx({ loan_id: 'L' }), accs)).toBe('kredi');
    expect(txModule(tx({ sav_account_id: 'A' }), accs)).toBe('epay');
    expect(txModule(tx({ sav_account_id: 'G' }), accs)).toBe('ekonomi');
  });
});
