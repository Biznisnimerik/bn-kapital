import { describe, expect, it } from 'vitest';
import { parseAmountToCents, formatMoney } from './money';
import { addPeriod, haitiToday, haitiParts } from './dates';
import { balance, activeDeposits } from './ledger';
import { checkDeposit, checkWithdrawal, expectedDeposit, isLate } from './tikane';
import { isWritable, trialDaysLeft } from './plans';
import type { Client, TikaneSession, Transaction, Workspace } from './types';

const session = (o: Partial<TikaneSession> = {}): TikaneSession => ({ id: 's', workspace_id: 'w', name: 'T', kind: 'fixed', base_cents: 10000, currency: 'HTG', deposits_target: 3, frequency: 'daily', frequency_days: null, start_date: '2026-11-01', end_date: null, withdrawal_policy: 'any', withdrawal_date: null, rules: '', created_at: '', ...o });
const client = (o: Partial<Client> = {}): Client => ({ id: 'c', workspace_id: 'w', name: 'Rose', phone: null, note: null, status: 'active', created_at: '', ...o });
const tx = (o: Partial<Transaction>): Transaction => ({ id: Math.random().toString(), workspace_id: 'w', client_id: 'c', type: 'deposit', currency: 'HTG', amount_cents: 1, effect_cents: 1, session_id: 's', group_id: null, hand_id: null, cycle: null, reverses_id: null, note: null, occurred_at: '', created_at: '', client_ref: null, receipt_no: 'x', verify_code: null, balance_after_cents: null, progress_done: null, progress_total: null, ...o });

describe('money', () => {
  it('parses without floats', () => {
    expect(parseAmountToCents('1250.50')).toBe(125050);
    expect(parseAmountToCents('12,5')).toBe(1250);
    expect(parseAmountToCents('0.1')).toBe(10);
    expect(parseAmountToCents('0')).toBeNull();
    expect(parseAmountToCents('abc')).toBeNull();
    expect(parseAmountToCents('1.234')).toBeNull();
    expect(parseAmountToCents('0.07')).toBe(7);
  });
  it('formats cents', () => expect(formatMoney(125050, 'USD', 'en')).toBe('$1,250.50'));
});

describe('Haiti dates', () => {
  it('uses Haiti time, not UTC (UTC-5 in November)', () => {
    expect(haitiToday(Date.UTC(2026, 10, 30, 3, 5, 9))).toBe('2026-11-29');
    expect(haitiParts(Date.UTC(2026, 10, 30, 3, 5, 9)).hour).toBe(22);
  });
  it('adds periods', () => {
    expect(addPeriod('2026-01-31', 1, 'monthly')).toBe('2026-02-28');
    expect(addPeriod('2026-11-30', 1, 'weekly')).toBe('2026-12-07');
    expect(addPeriod('2026-11-30', 2, 'custom', 5)).toBe('2026-12-10');
    expect(addPeriod('2026-12-15', 2, 'monthly')).toBe('2027-02-15');
  });
});

describe('Ti Kane rules', () => {
  it('fixed vs increasing amounts', () => {
    expect([0, 1, 2].map((m) => expectedDeposit(session({ kind: 'increasing' }), m))).toEqual([10000, 20000, 30000]);
    expect([0, 1, 2].map((m) => expectedDeposit(session(), m))).toEqual([10000, 10000, 10000]);
  });
  it('deposit checks', () => {
    const base = { session: session(), client: client(), isMember: true, made: 0, today: '2026-11-10' };
    expect(checkDeposit(base)).toEqual({ ok: true, amount: 10000, number: 1, fee: 0 });
    expect(checkDeposit({ ...base, amount: 5 })).toEqual({ ok: false, error: 'wrong_amount' });
    expect(checkDeposit({ ...base, made: 3 })).toEqual({ ok: false, error: 'deposits_complete' });
    expect(checkDeposit({ ...base, client: client({ status: 'suspended' }) })).toEqual({ ok: false, error: 'client_suspended' });
    expect(checkDeposit({ ...base, session: session({ end_date: '2026-11-09' }) })).toEqual({ ok: false, error: 'session_ended' });
    expect(checkDeposit({ ...base, isMember: false })).toEqual({ ok: false, error: 'not_a_member' });
  });
  it('withdrawal policies', () => {
    const b = { isMember: true, made: 1, balance: 5000, amount: 1000, today: '2026-11-10' };
    expect(checkWithdrawal({ ...b, session: session() }).ok).toBe(true);
    expect(checkWithdrawal({ ...b, session: session({ withdrawal_policy: 'completed' }) })).toEqual({ ok: false, error: 'withdrawal_not_allowed' });
    expect(checkWithdrawal({ ...b, made: 3, session: session({ withdrawal_policy: 'completed' }) }).ok).toBe(true);
    expect(checkWithdrawal({ ...b, session: session({ withdrawal_policy: 'date', withdrawal_date: '2026-12-01' }) })).toEqual({ ok: false, error: 'withdrawal_not_allowed' });
    expect(checkWithdrawal({ ...b, amount: 9000, session: session() })).toEqual({ ok: false, error: 'insufficient_balance' });
  });
  it('late detection', () => {
    expect(isLate(session(), 0, '2026-11-05')).toBe(true);
    expect(isLate(session(), 0, '2026-11-01')).toBe(false);
    expect(isLate(session({ end_date: '2026-11-02' }), 0, '2026-11-05')).toBe(false);
  });
});

describe('ledger', () => {
  it('reversals cancel balance and deposit count', () => {
    const d1 = tx({ id: 'a', amount_cents: 100, effect_cents: 100 }), d2 = tx({ id: 'b', amount_cents: 200, effect_cents: 200 });
    const r = tx({ id: 'r', type: 'reversal', reverses_id: 'b', effect_cents: -200, amount_cents: 200 });
    expect(balance([d1, d2, r], 's', 'c')).toBe(100);
    expect(activeDeposits([d1, d2, r], 's', 'c').map((t) => t.id)).toEqual(['a']);
  });
});

describe('plans', () => {
  const ws = (o: Partial<Workspace>): Workspace => ({ id: 'w', owner_id: 'u', business_name: 'Kay', plan: 'free', trial_ends_at: '2026-12-01T00:00:00Z', plan_expires_at: null, receipt_seq: 0, created_at: '', ...o });
  it('free trial then read-only', () => {
    expect(isWritable(ws({}), Date.parse('2026-11-30T00:00:00Z'))).toBe(true);
    expect(isWritable(ws({}), Date.parse('2026-12-02T00:00:00Z'))).toBe(false);
    expect(trialDaysLeft(ws({}), Date.parse('2026-11-28T00:00:00Z'))).toBe(3);
  });
  it('paid plan has 7 days grace', () => {
    const p = ws({ plan: 'basic', plan_expires_at: '2026-11-01T00:00:00Z' });
    expect(isWritable(p, Date.parse('2026-11-07T00:00:00Z'))).toBe(true);
    expect(isWritable(p, Date.parse('2026-11-09T00:00:00Z'))).toBe(false);
    expect(isWritable(ws({ plan: 'plus', plan_expires_at: null }))).toBe(false);
  });
});

import { checkAddHands, checkContribution, checkMoveHand, checkPayout, currentCycle, dueDate, groupStarted, pot } from './sabotay';
import { checkReversal } from './ledger';
import type { SabotayGroup, SabotayHand } from './types';

describe('Sabotay rules', () => {
  const g: SabotayGroup = { id: 'g', workspace_id: 'w', name: 'Sol', amount_cents: 10000, currency: 'HTG', frequency: 'weekly', frequency_days: null, start_date: '2026-11-30', end_date: null, rules: '', created_at: '' };
  const hand = (id: string, position: number, client_id = 'c'): SabotayHand => ({ id, workspace_id: 'w', group_id: 'g', client_id, position, created_at: '' });
  const hands = [hand('h1', 1, 'rose'), hand('h2', 2, 'jean'), hand('h3', 3, 'rose')];
  const ctb = (h: string, cycle: number, id = `ctb-${h}-${cycle}`): Transaction => tx({ id, type: 'contribution', session_id: null, group_id: 'g', hand_id: h, cycle, amount_cents: 10000, effect_cents: 10000 });
  const pay = (cycle: number, id = `pay-${cycle}`): Transaction => tx({ id, type: 'payout', session_id: null, group_id: 'g', hand_id: `h${cycle}`, cycle, amount_cents: 30000, effect_cents: -30000 });
  const rose = client({ id: 'rose' });

  it('pot, due dates and the current round', () => {
    expect(pot(g, 3)).toBe(30000);
    expect(dueDate(g, 2)).toBe('2026-12-07');
    expect(currentCycle(hands, [], 'g')).toBe(1);
    expect(currentCycle(hands, [pay(1)], 'g')).toBe(2);
    expect(currentCycle(hands, [pay(1), pay(2), pay(3)], 'g')).toBeNull();
    const rev = tx({ id: 'r', type: 'reversal', reverses_id: 'pay-1', session_id: null, group_id: 'g' });
    expect(currentCycle(hands, [pay(1), rev], 'g')).toBe(1);
  });
  it('contribution: once per hand per round, counts progress', () => {
    const base = { group: g, client: rose, hands, today: '2026-12-01' };
    expect(checkContribution({ ...base, hand: hands[0], txs: [] })).toEqual({ ok: true, amount: 10000, cycle: 1, done: 1, total: 3 });
    expect(checkContribution({ ...base, hand: hands[0], txs: [ctb('h1', 1)] })).toEqual({ ok: false, error: 'already_paid' });
    expect(checkContribution({ ...base, hand: hands[1], txs: [ctb('h1', 1)] })).toMatchObject({ ok: true, done: 2 });
    expect(checkContribution({ ...base, client: client({ id: 'rose', status: 'suspended' }), hand: hands[0], txs: [] })).toEqual({ ok: false, error: 'client_suspended' });
    expect(checkContribution({ ...base, group: { ...g, end_date: '2026-11-30' }, hand: hands[0], txs: [] })).toEqual({ ok: false, error: 'group_ended' });
    expect(checkContribution({ ...base, hand: undefined, txs: [] })).toEqual({ ok: false, error: 'hand_not_found' });
  });
  it('payout needs every contribution, goes to the hand at the round position', () => {
    expect(checkPayout({ group: g, hands, txs: [ctb('h1', 1), ctb('h2', 1)] })).toEqual({ ok: false, error: 'contributions_missing' });
    const all = [ctb('h1', 1), ctb('h2', 1), ctb('h3', 1)];
    expect(checkPayout({ group: g, hands, txs: all })).toMatchObject({ ok: true, amount: 30000, cycle: 1, hand: { id: 'h1' } });
    expect(checkPayout({ group: g, hands, txs: [...all, pay(1), ctb('h1', 2), ctb('h2', 2), ctb('h3', 2)] })).toMatchObject({ ok: true, cycle: 2, hand: { id: 'h2' } });
    expect(checkPayout({ group: g, hands, txs: [pay(1), pay(2), pay(3)] })).toEqual({ ok: false, error: 'group_finished' });
  });
  it('hands can only be added before the first contribution', () => {
    const a = { group: g, client: rose, count: 2, nHands: 3, started: false, today: '2026-12-01' };
    expect(checkAddHands(a)).toEqual({ ok: true });
    expect(checkAddHands({ ...a, started: true })).toEqual({ ok: false, error: 'group_started' });
    expect(checkAddHands({ ...a, count: 0 })).toEqual({ ok: false, error: 'invalid_count' });
    expect(checkAddHands({ ...a, position: 5 })).toEqual({ ok: false, error: 'invalid_position' });
    expect(checkAddHands({ ...a, position: 4 })).toEqual({ ok: true });
    expect(groupStarted([ctb('h1', 1)], 'g')).toBe(true);
  });
  it('paid positions are locked, unpaid ones can be swapped', () => {
    const m = (id: string, dir: -1 | 1, txs: Transaction[]) => checkMoveHand({ hands, txs, groupId: 'g', handId: id, dir });
    expect(m('h3', -1, [])).toEqual({ ok: true, to: 2 });
    expect(m('h1', 1, [])).toEqual({ ok: true, to: 2 });
    expect(m('h3', 1, [])).toEqual({ ok: false, error: 'position_locked' });
    expect(m('h2', -1, [pay(1)])).toEqual({ ok: false, error: 'position_locked' });
    expect(m('h1', 1, [pay(1)])).toEqual({ ok: false, error: 'position_locked' });
    expect(m('h3', -1, [pay(1)])).toEqual({ ok: true, to: 2 });
  });
  it('a contribution of a paid round cannot be reversed until the payout is', () => {
    const c1 = ctb('h1', 1);
    expect(checkReversal(c1, [c1, pay(1)])).toEqual({ ok: false, error: 'reverse_payout_first' });
    expect(checkReversal(c1, [c1]).ok).toBe(true);
    expect(checkReversal(pay(1), [pay(1)]).ok).toBe(true);
  });
});

import { dueEvents, groupByDate, daysInMonth, firstWeekday } from './calendar';
describe('calendar', () => {
  it('month geometry (Sunday first)', () => {
    expect(daysInMonth(2026, 1)).toBe(28); expect(daysInMonth(2028, 1)).toBe(29); expect(daysInMonth(2026, 11)).toBe(31);
    expect(firstWeekday(2026, 11)).toBe(2); // 1 Dec 2026 is a Tuesday
  });
  it('lists the next Ti Kane deposit per member and every remaining Sabotay round', () => {
    const s = session({ start_date: '2026-11-25', deposits_target: 3 });
    const rose = client({ id: 'rose', name: 'Rose' }), jean = client({ id: 'jean', name: 'Jean' });
    const members = ['rose', 'jean'].map((c) => ({ id: 'm' + c, workspace_id: 'w', session_id: 's', client_id: c, created_at: '' }));
    const dep = tx({ id: 'd1', client_id: 'rose', session_id: 's', amount_cents: 10000, effect_cents: 10000 });
    const g: SabotayGroup = { id: 'g', workspace_id: 'w', name: 'Sol', amount_cents: 10000, currency: 'HTG', frequency: 'weekly', frequency_days: null, start_date: '2026-11-24', end_date: null, rules: '', created_at: '' };
    const hs: SabotayHand[] = [1, 2, 3].map((p) => ({ id: 'h' + p, workspace_id: 'w', group_id: 'g', client_id: p === 2 ? 'jean' : 'rose', position: p, created_at: '' }));
    const paid1 = tx({ id: 'p1', type: 'payout', session_id: null, group_id: 'g', hand_id: 'h1', cycle: 1, amount_cents: 1, effect_cents: -1 });
    const ev = dueEvents({ sessions: [s], members, clients: [rose, jean], txs: [dep, paid1], groups: [g], hands: hs, today: '2026-12-01' });
    expect(ev.filter((e) => e.kind === 'deposit').map((e) => [e.person, e.date, e.n, e.late])).toEqual([['Rose', '2026-11-26', 2, true], ['Jean', '2026-11-25', 1, true]].sort((a, b) => String(a[1]).localeCompare(String(b[1]))));
    expect(ev.filter((e) => e.kind === 'round').map((e) => [e.n, e.person, e.date, e.late])).toEqual([[2, 'Jean', '2026-12-01', false], [3, 'Rose', '2026-12-08', false]]);
    expect(dueEvents({ sessions: [{ ...s, end_date: '2026-11-30' }], members, clients: [rose, jean], txs: [], groups: [], hands: [], today: '2026-12-01' })).toEqual([]);
    expect(groupByDate(ev).get('2026-12-01')?.length).toBe(1);
  });
});

describe('French money format', () => {
  it('groups thousands with a space the app font can draw (no U+202F)', () => {
    const s = formatMoney(8440000, 'HTG', 'fr');
    expect(s).not.toMatch(/ /);
    expect(s.replace(/ /g, ' ')).toBe('84 400,00 HTG');
  });
});
