import { describe, expect, it } from 'vitest';
import { arrears, checkRequest, eligibleFrom, fundBalance, periodsDue, solReport, tally, voters } from './solidarity';
import { billingAmount, billingSaving, checkAccount, groupDigits, usdCents } from './billing';
import { canChoose, hasModule, modulesOf } from './modules';
import type { PlanRow, SolEvent, SolFund, SolMember, SolRequest, SolVote, Transaction, Workspace } from './types';

const fund = (o: Partial<SolFund> = {}): SolFund => ({ id: 'f', workspace_id: 'w', name: 'Kès', currency: 'HTG', contribution_cents: 50000, frequency: 'monthly', frequency_days: null,
  start_date: '2026-01-01', end_date: null, waiting_days: 0, approvals_required: 2, max_aid_cents: 300000, events: ['deces', 'maladi'], rules: '', created_at: '', ...o });
const mem = (id: string, client: string, role: SolMember['role'] = 'member', o: Partial<SolMember> = {}): SolMember => ({ id, workspace_id: 'w', fund_id: 'f', client_id: client, role, joined_on: '2026-01-01', status: 'active', created_at: '', ...o });
const tx = (o: Partial<Transaction>): Transaction => ({ id: Math.random().toString(), workspace_id: 'w', client_id: 'c', type: 'sol_in', currency: 'HTG', amount_cents: 50000, effect_cents: 50000,
  session_id: null, group_id: null, hand_id: null, cycle: null, reverses_id: null, note: null, occurred_at: '2026-03-10T15:00:00Z', created_at: '', client_ref: null, receipt_no: 'x', verify_code: null,
  balance_after_cents: null, progress_done: null, progress_total: null, fund_id: 'f', ...o });
const req = (o: Partial<SolRequest> = {}): SolRequest => ({ id: 'r', workspace_id: 'w', fund_id: 'f', member_id: 'm3', client_id: 'c3', event: 'deces', event_date: '2026-03-01', description: 'Lanmò',
  amount_requested_cents: 100000, proof_note: null, status: 'verified', verified_at: null, verify_note: null, amount_approved_cents: null, decided_at: null, decision_note: null, paid_tx_id: null, created_at: '', ...o });
const members = [mem('m1', 'c1', 'president'), mem('m2', 'c2', 'treasurer'), mem('m3', 'c3'), mem('m4', 'c4', 'secretary')];

describe('Kès Solidarite: money (same rules as SQL sol_*)', () => {
  it('fund balance = contributions - help paid, reversals included', () => {
    const k = tx({ id: 'k1' });
    const txs = [k, tx({}), tx({}), tx({ type: 'sol_aid', amount_cents: 120000, effect_cents: -120000 }), tx({ type: 'reversal', reverses_id: 'k1', effect_cents: -50000 }), tx({ fund_id: 'other' })];
    expect(fundBalance(txs, 'f')).toBe(50000 * 3 - 120000 - 50000);
  });
  it('periods due per frequency, and arrears (a jou / an reta)', () => {
    expect(periodsDue(fund(), '2026-01-01', '2026-01-01')).toBe(1);
    expect(periodsDue(fund(), '2026-01-15', '2026-03-14')).toBe(2);      // Jan 15, Feb 15 (Mar 15 not yet)
    expect(periodsDue(fund(), '2026-01-15', '2026-03-15')).toBe(3);
    expect(periodsDue(fund({ frequency: 'weekly' }), '2026-01-01', '2026-01-14')).toBe(2);
    expect(periodsDue(fund({ frequency: 'custom', frequency_days: 10 }), '2026-01-01', '2026-01-21')).toBe(3);
    expect(periodsDue(fund({ end_date: '2026-01-31' }), '2026-01-01', '2026-06-01')).toBe(1);   // nothing due after the fund closed
    const txs = [tx({ client_id: 'c3' }), tx({ client_id: 'c3' })];
    expect(arrears(fund(), mem('m3', 'c3'), txs, '2026-04-02')).toBe(2);    // 4 months due, 2 paid
    expect(arrears(fund(), mem('m3', 'c3'), [...txs, tx({ client_id: 'c3' }), tx({ client_id: 'c3' }), tx({ client_id: 'c3' })], '2026-04-02')).toBe(0);
  });
  it('waiting period (karans)', () => {
    expect(eligibleFrom(fund({ waiting_days: 90 }), mem('m', 'c', 'member', { joined_on: '2026-01-01' }))).toBe('2026-04-01');
  });
});

describe('Kès Solidarite: requests and committee', () => {
  const base = { fund: fund(), member: members[2], members, requests: [] as SolRequest[], event: 'deces' as SolEvent, eventDate: '2026-03-01', description: 'Lanmò manman l', amount: 100000, today: '2026-03-05' };
  it('accepts a valid request and refuses every broken rule', () => {
    expect(checkRequest(base).ok).toBe(true);
    const e = (o: Partial<typeof base>) => { const r = checkRequest({ ...base, ...o }); return r.ok ? 'ok' : r.error; };
    expect(e({ event: 'lekol' })).toBe('event_not_covered');
    expect(e({ amount: 400000 })).toBe('above_max_aid');
    expect(e({ amount: 0 })).toBe('invalid_amount');
    expect(e({ eventDate: '2026-03-06' })).toBe('invalid_input');                 // in the future
    expect(e({ fund: fund({ waiting_days: 90 }) })).toBe('waiting_period');
    expect(e({ requests: [req({ status: 'approved' })] })).toBe('request_open');
    expect(e({ requests: [req({ status: 'paid' })] })).toBe('ok');
    expect(e({ fund: fund({ end_date: '2026-03-01' }) })).toBe('account_closed');
    expect(e({ member: members[0], members: members.slice(0, 3) })).toBe('committee_too_small');   // president asks: only the treasurer can vote
  });
  it('voters never include the person helped nor someone who already voted', () => {
    const votes: SolVote[] = [{ id: 'v', workspace_id: 'w', request_id: 'r', member_id: 'm1', approve: true, note: null, created_at: '' }];
    expect(voters(req(), members, votes).map((m) => m.id)).toEqual(['m2', 'm4']);
    expect(voters(req({ member_id: 'm2', client_id: 'c2' }), members, []).map((m) => m.id)).toEqual(['m1', 'm4']);
    expect(tally(req(), votes)).toEqual({ yes: 1, no: 0 });
  });
  it('report: opening + in - out = closing, help by event', () => {
    const txs = [tx({ occurred_at: '2026-01-10T15:00:00Z' }), tx({}), tx({}), tx({ type: 'sol_aid', amount_cents: 80000, effect_cents: -80000, sol_request_id: 'r' })];
    const r = solReport(fund(), txs, [req({ status: 'paid' })], '2026-03-01', '2026-03-31');
    expect(r).toMatchObject({ opening: 50000, contributions: 100000, aid: 80000, closing: 70000 });
    expect(r.closing).toBe(fundBalance(txs, 'f'));
    expect(r.byEvent).toEqual([{ event: 'deces', count: 1, amount: 80000 }]);
    expect(r.requests.paid).toBe(1);
  });
});

describe('subscription price and payment accounts (same formula as SQL billing_amount)', () => {
  it('multi-month discounts', () => {
    expect([1, 3, 6, 12].map((m) => billingAmount(250, m))).toEqual([250, 713, 1350, 2500]);
    expect([1, 3, 6, 12].map((m) => billingAmount(600, m))).toEqual([600, 1710, 3240, 6000]);
    expect(billingSaving(600, 12)).toBe(1200);
  });
  it('phone number or 6-digit agent code', () => {
    expect(checkAccount('agent', '123 456', 'Biznis Nimerik')).toBeNull();
    expect(checkAccount('agent', '12345', 'Biznis Nimerik')).toBe('invalid_agent');
    expect(checkAccount('agent', '123456', '')).toBe('invalid_agent');
    expect(checkAccount('phone', '41 55 90 94', '')).toBeNull();
    expect(checkAccount('phone', '4155', '')).toBe('invalid_phone');
    expect(groupDigits('agent', '123456')).toBe('123 456');
    expect(groupDigits('phone', '41559094')).toBe('4155 9094');
    expect(checkAccount('pay_id', '123 456 789', 'Biznis Nimerik')).toBeNull();
    expect(checkAccount('pay_id', '12', 'Biznis Nimerik')).toBe('invalid_pay_id');
    expect(checkAccount('email', 'kont@meru.com', 'Remy')).toBeNull();
    expect(checkAccount('email', 'kont-meru', 'Remy')).toBe('invalid_email');
    expect(groupDigits('pay_id', '123456789')).toBe('123 456 789');
    expect(checkAccount('pay_id', '', 'Biznis Nimerik', 'https://s.binance.com/abc123')).toBeNull();   // link only
    expect(checkAccount('pay_id', '', 'Biznis Nimerik', '')).toBe('invalid_pay_id');
    expect(checkAccount('email', '', 'Remy', 'https://pay.getmeru.com/x1')).toBeNull();
  });
  it('dollar price at the BRH rate (same as SQL usd_cents)', () => {
    expect(usdCents(250, 130.8406)).toBe(191);         // $1.91
    expect(usdCents(2500, 130.8406)).toBe(1911);       // Basic 12 months: $19.11
    expect(usdCents(600, 130.8406)).toBe(459);         // Plus 1 month: $4.59
    expect(usdCents(6000, 130.8406)).toBe(4586);       // Plus 12 months: $45.86
  });
});

describe('modules', () => {
  const ws = (o: Partial<Workspace> = {}): Workspace => ({ id: 'w', owner_id: 'u', business_name: 'B', plan: 'basic', trial_ends_at: '', plan_expires_at: null, receipt_seq: 0, created_at: '', ...o });
  const basic = { code: 'basic', max_modules: 1 } as PlanRow;
  it('older businesses keep Ti Kane + Sabotay', () => {
    expect(modulesOf(ws())).toEqual(['tikane', 'sabotay']);
    expect(hasModule(ws({ modules: ['solidarite'] }), 'tikane')).toBe(false);
  });
  it('Basic = one module, trial = all, coming-soon modules refused, nothing taken away', () => {
    expect(canChoose(ws({ modules: null }), basic, ['solidarite']).ok).toBe(true);
    expect(canChoose(ws({ modules: ['solidarite'] }), basic, ['solidarite', 'tikane'])).toEqual({ ok: false, error: 'modules_limit' });
    expect(canChoose(ws({ plan: 'free' }), null, ['tikane', 'sabotay', 'solidarite'])).toEqual({ ok: false, error: 'modules_limit' });   // trial = 2 modules
    expect(canChoose(ws({ plan: 'free' }), null, ['tikane', 'solidarite']).ok).toBe(true);
    expect(canChoose(ws({ plan: 'free', modules: ['tikane'] }), null, ['sabotay'], ['tikane'])).toEqual({ ok: false, error: 'module_has_data' });   // data keeps a module on
    expect(canChoose(ws(), basic, ['bank' as never])).toEqual({ ok: false, error: 'invalid_input' });   // unknown module
    expect(canChoose(ws(), basic, ['ekonomi'])).toEqual({ ok: true });                              // Kès Ekonomi is ready (1 module on Basic)
    expect(canChoose(ws({ modules: ['tikane', 'sabotay'] }), basic, ['tikane', 'sabotay']).ok).toBe(true);
  });
});
