import { describe, expect, it } from 'vitest';
import { checkFee, depositFee, parsePercentToBp, payoutFee } from './fees';
import { checkDeposit } from './tikane';
import { checkPayout } from './sabotay';
import { checkReversal, feesEarned } from './ledger';
import { buildReport, monthBounds } from './report';
import { buildXlsx } from '../export/xlsx';
import { pdfSafe } from '../export/pdf';
import { unzipSync, strFromU8 } from 'fflate';
import type { Client, SabotayGroup, SabotayHand, TikaneSession, Transaction } from './types';

const session = (o: Partial<TikaneSession> = {}): TikaneSession => ({ id: 's', workspace_id: 'w', name: 'T', kind: 'fixed', base_cents: 10000, currency: 'HTG', deposits_target: 5, frequency: 'daily', frequency_days: null, start_date: '2026-11-01', end_date: null, withdrawal_policy: 'any', withdrawal_date: null, rules: '', created_at: '', ...o });
const client = (o: Partial<Client> = {}): Client => ({ id: 'c', workspace_id: 'w', name: 'Rose', phone: null, note: null, status: 'active', created_at: '', ...o });
const tx = (o: Partial<Transaction>): Transaction => ({ id: Math.random().toString(), workspace_id: 'w', client_id: 'c', type: 'deposit', currency: 'HTG', amount_cents: 1, effect_cents: 1, session_id: 's', group_id: null, hand_id: null, cycle: null, reverses_id: null, note: null, occurred_at: '2026-11-10T15:00:00Z', created_at: '', client_ref: null, receipt_no: 'x', verify_code: null, balance_after_cents: null, progress_done: null, progress_total: null, ...o });

describe('organizer fees (same formulas as SQL record_transaction)', () => {
  it('Ti Kane: first N deposits, percent, fixed spread over the first deposits', () => {
    const dep = { fee_kind: 'deposits' as const, fee_value: 1 };
    expect([1, 2, 3].map((n) => depositFee(dep, n, 10000, 0))).toEqual([10000, 0, 0]);
    const pct = { fee_kind: 'percent' as const, fee_value: 250 };          // 2.5 %
    expect(depositFee(pct, 1, 10000, 0)).toBe(250);
    expect(depositFee(pct, 1, 333, 0)).toBe(8);                             // 8.325 -> 8 (integer rounding)
    const fix = { fee_kind: 'fixed' as const, fee_value: 25000 };          // 250 HTG per member
    expect(depositFee(fix, 1, 10000, 0)).toBe(10000);
    expect(depositFee(fix, 2, 10000, 10000)).toBe(10000);
    expect(depositFee(fix, 3, 10000, 20000)).toBe(5000);
    expect(depositFee(fix, 4, 10000, 25000)).toBe(0);
    expect(depositFee({}, 1, 10000, 0)).toBe(0);                            // old cached rows: no fee
  });
  it('Sabotay: fee on each pot, never more than the pot', () => {
    expect(payoutFee({ fee_kind: 'fixed', fee_value: 50000 }, 300000, 10000)).toBe(50000);
    expect(payoutFee({ fee_kind: 'fixed', fee_value: 999999 }, 300000, 10000)).toBe(300000);
    expect(payoutFee({ fee_kind: 'percent', fee_value: 500 }, 300000, 10000)).toBe(15000);
    expect(payoutFee({ fee_kind: 'deposits', fee_value: 1 }, 300000, 10000)).toBe(10000);
  });
  it('validation mirrors the SQL constraints', () => {
    expect(checkFee({ fee_kind: 'none', fee_value: 0 }, 5).ok).toBe(true);
    expect(checkFee({ fee_kind: 'percent', fee_value: 5001 }, 5).ok).toBe(false);
    expect(checkFee({ fee_kind: 'deposits', fee_value: 5 }, 5).ok).toBe(false);   // must leave at least one deposit
    expect(checkFee({ fee_kind: 'fixed', fee_value: 0 }, 5).ok).toBe(false);
    expect(parsePercentToBp('2,5')).toBe(250); expect(parsePercentToBp('5 %')).toBe(500); expect(parsePercentToBp('60')).toBeNull(); expect(parsePercentToBp('abc')).toBeNull();
  });
  it('deposit check returns the fee; payout check returns the pot fee', () => {
    const r = checkDeposit({ session: session({ fee_kind: 'deposits', fee_value: 1 }), client: client(), isMember: true, made: 0, today: '2026-11-02' });
    expect(r).toEqual({ ok: true, amount: 10000, number: 1, fee: 10000 });
    const g: SabotayGroup = { id: 'g', workspace_id: 'w', name: 'S', amount_cents: 10000, currency: 'HTG', frequency: 'weekly', frequency_days: null, start_date: '2026-11-01', end_date: null, rules: '', created_at: '', fee_kind: 'percent', fee_value: 1000 };
    const hands: SabotayHand[] = [1, 2].map((p) => ({ id: 'h' + p, workspace_id: 'w', group_id: 'g', client_id: 'c', position: p, created_at: '' }));
    const ctb = hands.map((h) => tx({ type: 'contribution', session_id: null, group_id: 'g', hand_id: h.id, cycle: 1, amount_cents: 10000, effect_cents: 10000 }));
    expect(checkPayout({ group: g, hands, txs: ctb })).toMatchObject({ ok: true, amount: 20000, fee: 2000 });
  });
  it('reversal of a fee-bearing deposit uses the NET amount for the balance check; fees earned skip reversed entries', () => {
    const d = tx({ id: 'd', amount_cents: 10000, effect_cents: 9000, fee_cents: 1000 });
    expect(checkReversal(d, [d]).ok).toBe(true);
    const r = tx({ id: 'r', type: 'reversal', reverses_id: 'd', effect_cents: -9000, amount_cents: 10000 });
    expect(feesEarned([d])).toBe(1000);
    expect(feesEarned([d, r])).toBe(0);
  });
});

describe('reports', () => {
  it('period totals exclude reversed entries; balances and fees per member', () => {
    const s = session({ id: 's', name: 'Kanè', fee_kind: 'deposits', fee_value: 1 });
    const d1 = tx({ id: 'd1', amount_cents: 10000, effect_cents: 0, fee_cents: 10000, occurred_at: '2026-11-03T15:00:00Z' });
    const d2 = tx({ id: 'd2', amount_cents: 10000, effect_cents: 10000, occurred_at: '2026-11-04T15:00:00Z' });
    const d3 = tx({ id: 'd3', amount_cents: 10000, effect_cents: 10000, occurred_at: '2026-11-05T15:00:00Z' });
    const rv = tx({ id: 'rv', type: 'reversal', reverses_id: 'd3', amount_cents: 10000, effect_cents: -10000, occurred_at: '2026-11-05T16:00:00Z' });
    const old = tx({ id: 'old', amount_cents: 500, effect_cents: 500, occurred_at: '2026-10-20T15:00:00Z' });
    const r = buildReport({ period: monthBounds('2026-11-15'), clients: [client()], sessions: [s], members: [{ id: 'm', workspace_id: 'w', session_id: 's', client_id: 'c', created_at: '' }], groups: [], hands: [], txs: [old, d1, d2, d3, rv] });
    expect(r.totals.HTG).toMatchObject({ deposits: 20000, fees: 10000, count: 2 });
    expect(r.members[0]).toMatchObject({ person: 'Rose', done: 3, fees: 10000, balance: 10500 });
    expect(r.txs.map((x) => x.receipt === 'x' && x.reversed)).toEqual([false, false, true, false]);
    expect(monthBounds('2026-01-15', 1)).toEqual({ from: '2025-12-01', to: '2025-12-31' });
  });
});

describe('exports', () => {
  it('xlsx is a valid zip with escaped text, real numbers, and formula injection neutralised', () => {
    const z = unzipSync(buildXlsx([{ name: 'Rapò/1', columns: ['Non', 'Montan'], rows: [['=HYPERLINK("x")', { m: 125050 }], ['A & <B>', 3]] }]));
    expect(Object.keys(z)).toContain('xl/worksheets/sheet1.xml');
    const xml = strFromU8(z['xl/worksheets/sheet1.xml']);
    expect(xml).toContain("'=HYPERLINK(&quot;x&quot;)");
    expect(xml).toContain('<v>1250.50</v>');
    expect(xml).toContain('A &amp; &lt;B&gt;');
    expect(strFromU8(z['xl/workbook.xml'])).toContain('name="Rapò 1"');
  });
  it('pdf text keeps Kreyol accents and drops what the PDF font cannot draw', () => {
    expect(pdfSafe('Kanè − 1 250,00 HTG ✓')).toBe('Kanè - 1 250,00 HTG OK');
  });
});

import { personAccounts } from './person';
describe('one person, both services (transparency)', () => {
  it('shows every Ti Kane and Sabotay account of a person, and only theirs', () => {
    const s = session({ id: 's', name: 'Kanè', deposits_target: 3, fee_kind: 'deposits', fee_value: 1 });
    const g: SabotayGroup = { id: 'g', workspace_id: 'w', name: 'Sòl', amount_cents: 10000, currency: 'HTG', frequency: 'weekly', frequency_days: null, start_date: '2026-11-01', end_date: null, rules: '', created_at: '', fee_kind: 'fixed', fee_value: 1000 };
    const hands: SabotayHand[] = [{ id: 'h1', workspace_id: 'w', group_id: 'g', client_id: 'rose', position: 1, created_at: '' }, { id: 'h2', workspace_id: 'w', group_id: 'g', client_id: 'jean', position: 2, created_at: '' }];
    const txs = [
      tx({ id: 'd1', client_id: 'rose', amount_cents: 10000, effect_cents: 0, fee_cents: 10000 }),
      tx({ id: 'd2', client_id: 'rose', amount_cents: 10000, effect_cents: 10000 }),
      tx({ id: 'c1', client_id: 'rose', type: 'contribution', session_id: null, group_id: 'g', hand_id: 'h1', cycle: 1, amount_cents: 10000, effect_cents: 10000 }),
      tx({ id: 'c2', client_id: 'jean', type: 'contribution', session_id: null, group_id: 'g', hand_id: 'h2', cycle: 1, amount_cents: 10000, effect_cents: 10000 }),
      tx({ id: 'p1', client_id: 'rose', type: 'payout', session_id: null, group_id: 'g', hand_id: 'h1', cycle: 1, amount_cents: 20000, effect_cents: -20000, fee_cents: 1000 })
    ];
    const base = { sessions: [s], members: [{ id: 'm', workspace_id: 'w', session_id: 's', client_id: 'rose', created_at: '' }], groups: [g], hands, txs, today: '2026-11-02' };
    const rose = personAccounts({ ...base, clientId: 'rose' });
    expect(rose.tikane).toHaveLength(1); expect(rose.sabotay).toHaveLength(1);
    expect(rose.tikane[0]).toMatchObject({ done: 2, balance: 10000, fees: 10000 });
    expect(rose.sabotay[0]).toMatchObject({ round: 2, contributed: 10000, received: 19000 });
    expect(rose.sabotay[0].hands[0]).toMatchObject({ position: 1, received: true, netPayout: 19000 });
    expect(rose.totals.HTG).toEqual({ saved: 10000, tkFees: 10000, contributed: 10000, received: 19000 });
    expect(rose.history.map((x) => x.id).sort()).toEqual(['c1', 'd1', 'd2', 'p1']);
    const jean = personAccounts({ ...base, clientId: 'jean' });              // only in the Sabotay
    expect(jean.tikane).toHaveLength(0);
    expect(jean.sabotay[0]).toMatchObject({ owedThisRound: 10000, contributed: 10000, received: 0 });
    expect(jean.sabotay[0].hands[0]).toMatchObject({ position: 2, receivesNow: true, received: false });
  });
});

import { parseVerifyText, verifyUrl, qrSvgPath } from '../qr';
import { continueList, ruleItems } from '../ui/rules';
import { lastMonths, monthlyRevenue } from './stats';
describe('receipt QR, rules list, revenue stats', () => {
  it('QR encodes a link that opens the check page with the receipt filled in', () => {
    const url = verifyUrl('BNK-20261202-000032', 'A13385B4', 'https://kapital.biznimerik.com');
    expect(url).toBe('https://kapital.biznimerik.com/#/verify?no=BNK-20261202-000032&code=A13385B4');
    expect(parseVerifyText(url)).toEqual({ no: 'BNK-20261202-000032', code: 'A13385B4' });
    expect(parseVerifyText('https://evil.example/#/verify?no=x&code=y')).toBeNull();
    expect(parseVerifyText('not a url')).toBeNull();
    const q = qrSvgPath(url); expect(q.size).toBeGreaterThan(25); expect(q.d.length).toBeGreaterThan(100);
  });
  it('rules number themselves', () => {
    expect(continueList('1. Depo chak jou', 16)).toEqual({ text: '1. Depo chak jou\n2. ', caret: 20 });
    expect(continueList('1. A\n2. ', 8)).toEqual({ text: '1. A\n', caret: 5 });          // Enter on an empty item stops the list
    expect(continueList('Lib', 3)).toBeNull();
    expect(ruleItems('1. Depo chak jou\n2. Pa gen reta')).toEqual({ list: true, items: ['Depo chak jou', 'Pa gen reta'] });
    expect(ruleItems('Tèks lib')).toEqual({ list: false, items: ['Tèks lib'] });
  });
  it('revenue by month = fees not reversed, split Ti Kanè / Sabotay', () => {
    const months = lastMonths('2026-12-15', 6);
    expect(months).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
    const txs = [
      tx({ id: 'a', occurred_at: '2026-12-03T15:00:00Z', amount_cents: 10000, effect_cents: 0, fee_cents: 10000 }),
      tx({ id: 'b', occurred_at: '2026-11-03T15:00:00Z', type: 'payout', session_id: null, group_id: 'g', amount_cents: 50000, effect_cents: -50000, fee_cents: 2500 }),
      tx({ id: 'c', occurred_at: '2026-12-04T15:00:00Z', amount_cents: 10000, effect_cents: 0, fee_cents: 10000 }),
      tx({ id: 'r', occurred_at: '2026-12-04T16:00:00Z', type: 'reversal', reverses_id: 'c', amount_cents: 10000, effect_cents: 0 })
    ];
    const p = monthlyRevenue(txs, 'HTG', months);
    expect(p[5]).toMatchObject({ tk: 10000, sb: 0, collected: 10000 });
    expect(p[4]).toMatchObject({ tk: 0, sb: 2500 });
  });
});
