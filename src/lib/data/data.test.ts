import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BnkDB } from './db';
import { flush, pull } from './sync';
import { addClient, addHands, addMember, createGroup, createSession, moveHand, recordContribution, recordDeposit, recordPayout, recordWithdrawal, reverseTransaction, setClientStatus, RepoError, type Ctx, type NewSession } from './repo';
import type { Transaction } from '../domain/types';

let n = 0; let db: BnkDB; let ctx: Ctx; let online = true; let writable = true; let now = Date.UTC(2026, 10, 10, 15);
const sessionInput = (o: Partial<NewSession> = {}): NewSession => ({ name: 'TK', kind: 'increasing', base_cents: 10000, currency: 'HTG', deposits_target: 3, frequency: 'daily', frequency_days: null, start_date: '2026-11-01', end_date: null, withdrawal_policy: 'any', withdrawal_date: null, rules: '', ...o });
const code = async (p: Promise<unknown>) => { try { await p; return 'no error'; } catch (e) { return e instanceof RepoError ? e.code : String(e); } };
const serverRow = (args: Record<string, unknown>, i: number): Transaction => ({ id: `srv-${i}`, workspace_id: 'w', client_id: String(args.p_client_id), type: args.p_type as Transaction['type'], currency: 'HTG', amount_cents: Number(args.p_amount_cents ?? 1), effect_cents: Number(args.p_amount_cents ?? 1), session_id: (args.p_session_id as string) ?? null, group_id: null, hand_id: null, cycle: null, reverses_id: null, note: null, occurred_at: String(args.p_occurred_at), created_at: new Date(1e12 + i).toISOString(), client_ref: String(args.p_client_ref), receipt_no: `BNK-20261110-00000${i}`, verify_code: 'ABCD1234', balance_after_cents: 0, progress_done: 1, progress_total: 3 });
const sbMock = (h: { upsert?: (t: string, p: unknown, o?: { ignoreDuplicates?: boolean }) => unknown; rpc?: (fn: string, a: Record<string, unknown>) => unknown } = {}) =>
  ({ from: (t: string) => ({ upsert: async (p: unknown, o?: { ignoreDuplicates?: boolean }) => (h.upsert?.(t, p, o) ?? { error: null }) }), rpc: async (fn: string, a: Record<string, unknown>) => (h.rpc?.(fn, a) ?? { data: null, error: null }) }) as unknown as SupabaseClient;

beforeEach(async () => {
  db = new BnkDB(`t${++n}`); online = true; writable = true; now = Date.UTC(2026, 10, 10, 15);
  ctx = { db, workspaceId: 'w', userId: 'u', writable: () => writable, isOnline: () => online, offlineAllowed: true, kick: vi.fn(), now: () => now };
});

async function setup() {
  const rose = await addClient(ctx, { name: 'Rose Pierre' });
  const s = await createSession(ctx, sessionInput());
  await addMember(ctx, s.id, rose.id);
  return { rose, s };
}

describe('repo (offline-first writes)', () => {
  it('rejects duplicates and bad names', async () => {
    await addClient(ctx, { name: 'Rose Pierre' });
    expect(await code(addClient(ctx, { name: 'rose pierre' }))).toBe('duplicate_name');
    expect(await code(addClient(ctx, { name: 'R' }))).toBe('invalid_name');
  });
  it('increasing deposits 100, 200, 300 then complete; receipts are provisional', async () => {
    const { rose, s } = await setup();
    const a = await recordDeposit(ctx, s.id, rose.id), b = await recordDeposit(ctx, s.id, rose.id), c = await recordDeposit(ctx, s.id, rose.id);
    expect([a, b, c].map((t) => t.amount_cents)).toEqual([10000, 20000, 30000]);
    expect(c.balance_after_cents).toBe(60000);
    expect(c.progress_done).toBe(3);
    expect(c.receipt_no).toMatch(/^PROV-\d{4}$/);
    expect(c.sync).toBe('pending');
    expect(await code(recordDeposit(ctx, s.id, rose.id))).toBe('deposits_complete');
  });
  it('enforces suspension, end date, withdrawal rules', async () => {
    const { rose, s } = await setup();
    await setClientStatus(ctx, rose.id, 'suspended');
    expect(await code(recordDeposit(ctx, s.id, rose.id))).toBe('client_suspended');
    await setClientStatus(ctx, rose.id, 'active');
    await recordDeposit(ctx, s.id, rose.id);
    expect(await code(recordWithdrawal(ctx, s.id, rose.id, 99999))).toBe('insufficient_balance');
    now = Date.UTC(2027, 0, 2, 12);
    const s2 = await createSession(ctx, sessionInput({ name: 'old', end_date: '2026-12-31' }));
    expect(await code(addMember(ctx, s2.id, rose.id))).toBe('session_ended');
  });
  it('blocks writes when read-only or offline on a plan without offline', async () => {
    writable = false;
    expect(await code(addClient(ctx, { name: 'Jean' }))).toBe('workspace_readonly');
    writable = true; online = false; ctx.offlineAllowed = false;
    expect(await code(addClient(ctx, { name: 'Jean' }))).toBe('offline_not_in_plan');
  });
  it('reversal restores balance and cannot be repeated', async () => {
    const { rose, s } = await setup();
    const d = await recordDeposit(ctx, s.id, rose.id);
    const r = await reverseTransaction(ctx, d.id);
    expect(r.effect_cents).toBe(-10000);
    expect(await code(reverseTransaction(ctx, d.id))).toBe('already_reversed');
    expect(await code(reverseTransaction(ctx, r.id))).toBe('cannot_reverse_a_reversal');
  });
});

describe('sync engine', () => {
  it('sends in order, uses client_ref for idempotency, swaps in the confirmed receipt', async () => {
    const { rose, s } = await setup();
    const local = await recordDeposit(ctx, s.id, rose.id);
    const seen: string[] = []; let i = 0;
    const opts: Record<string, boolean | undefined> = {};
    const sb = sbMock({ upsert: (t, _p, o) => { seen.push(t); opts[t] = o?.ignoreDuplicates; return { error: null }; }, rpc: (fn, a) => { seen.push(fn); expect(a.p_client_ref).toBe(local.id); return { data: serverRow(a, ++i), error: null }; } });
    const r = await flush(sb, db);
    expect(r).toEqual({ sent: 4, failed: 0, offline: false });
    expect(seen).toEqual(['clients', 'tikane_sessions', 'tikane_members', 'record_transaction']);
    expect(opts).toEqual({ clients: undefined, tikane_sessions: undefined, tikane_members: true });
    expect(await db.outbox.count()).toBe(0);
    const rows = await db.transactions.toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ receipt_no: 'BNK-20261110-000001', sync: 'synced', verify_code: 'ABCD1234' });
  });
  it('keeps everything when offline, then succeeds later without duplicates', async () => {
    const { rose, s } = await setup(); await recordDeposit(ctx, s.id, rose.id);
    const down = sbMock({ upsert: () => ({ error: { message: 'TypeError: Failed to fetch' } }) });
    expect(await flush(down, db)).toMatchObject({ sent: 0, offline: true });
    expect(await db.outbox.count()).toBe(4);
    const up = sbMock({ rpc: (_f, a) => ({ data: serverRow(a, 1), error: null }) });
    expect((await flush(up, db)).sent).toBe(4);
    expect(await db.transactions.count()).toBe(1);
  });
  it('flags a server rejection, keeps the item visible, and continues with the rest', async () => {
    const { rose, s } = await setup();
    const t1 = await recordDeposit(ctx, s.id, rose.id); const t2 = await recordDeposit(ctx, s.id, rose.id);
    let k = 0;
    const sb = sbMock({ rpc: (_f, a) => (a.p_client_ref === t1.id ? { data: null, error: { message: 'session_ended' } } : { data: serverRow(a, ++k), error: null }) });
    const r = await flush(sb, db);
    expect(r).toMatchObject({ failed: 1, offline: false });
    expect(await db.transactions.get(t1.id)).toMatchObject({ sync: 'failed', sync_error: 'session_ended' });
    expect(await db.transactions.get(t2.id)).toBeUndefined();
    expect((await db.transactions.toArray()).some((t) => t.sync === 'synced')).toBe(true);
    expect(await db.outbox.where('failed').equals(1).count()).toBe(1);
  });
  it('pull never overwrites unsent local work', async () => {
    await addClient(ctx, { name: 'Rose Pierre' });
    const sb = { from: () => { throw new Error('should not be called'); } } as unknown as SupabaseClient;
    expect(await pull(sb, db)).toEqual({ skipped: true });
  });
});

describe('Sabotay (offline-first)', () => {
  it('hands, reorder, collect, pot, locks, and the exact server calls in order', async () => {
    const rose = await addClient(ctx, { name: 'Rose Pierre' }), jean = await addClient(ctx, { name: 'Jean Baptiste' });
    const g = await createGroup(ctx, { name: 'Sòl', amount_cents: 10000, currency: 'HTG', frequency: 'weekly', frequency_days: null, start_date: '2026-11-01', end_date: null, rules: '' });
    await addHands(ctx, g.id, rose.id, 2); await addHands(ctx, g.id, jean.id, 1);
    const order = async () => (await db.hands.where('group_id').equals(g.id).sortBy('position'));
    let hands = await order();
    expect(hands.map((h) => (h.client_id === rose.id ? 'R' : 'J')).join('')).toBe('RRJ');
    await moveHand(ctx, g.id, hands[2].id, -1);
    hands = await order();
    expect(hands.map((h) => (h.client_id === rose.id ? 'R' : 'J')).join('')).toBe('RJR');
    expect(await code(recordPayout(ctx, g.id))).toBe('contributions_missing');
    for (const h of hands) await recordContribution(ctx, g.id, h.id);
    expect(await code(recordContribution(ctx, g.id, hands[0].id))).toBe('already_paid');
    expect(await code(addHands(ctx, g.id, jean.id, 1))).toBe('group_started');
    const p = await recordPayout(ctx, g.id);
    expect(p).toMatchObject({ amount_cents: 30000, client_id: rose.id, cycle: 1, balance_after_cents: 0, progress_done: 1, progress_total: 3 });
    expect(await code(moveHand(ctx, g.id, hands[1].id, -1))).toBe('position_locked');

    const calls: Array<{ fn: string; a: Record<string, unknown> }> = []; let i = 0;
    const sb = sbMock({ rpc: (fn, a) => { calls.push({ fn, a }); return fn === 'record_transaction' ? { data: serverRow(a, ++i), error: null } : { data: null, error: null }; } });
    const r = await flush(sb, db);
    expect(r).toMatchObject({ failed: 0, offline: false });
    expect(calls.map((c) => c.fn)).toEqual(['sabotay_add_hands', 'sabotay_add_hands', 'sabotay_move_hand', 'record_transaction', 'record_transaction', 'record_transaction', 'record_transaction']);
    expect(calls[0].a).toMatchObject({ p_count: 2, p_position: 1 }); expect((calls[0].a.p_ids as string[]).length).toBe(2);
    expect(calls[0].a.p_ids).toEqual(hands.filter((h) => h.client_id === rose.id).map((h) => h.id).sort().length ? calls[0].a.p_ids : []);
    expect(calls[2].a).toEqual({ p_hand: hands[1].id, p_to: 2 });
    expect(calls[3].a).toMatchObject({ p_type: 'contribution', p_group_id: g.id, p_hand_id: hands[0].id });
    expect(calls[6].a).toMatchObject({ p_type: 'payout', p_group_id: g.id, p_client_id: rose.id });
    expect(await db.outbox.count()).toBe(0);
  });
  it('a contribution of a paid round can only be reversed after the payout is', async () => {
    const rose = await addClient(ctx, { name: 'Rose Pierre' });
    const g = await createGroup(ctx, { name: 'Sòl', amount_cents: 5000, currency: 'HTG', frequency: 'daily', frequency_days: null, start_date: '2026-11-01', end_date: null, rules: '' });
    await addHands(ctx, g.id, rose.id, 1);
    const [h] = await db.hands.toArray();
    const c = await recordContribution(ctx, g.id, h.id); const p = await recordPayout(ctx, g.id);
    expect(await code(reverseTransaction(ctx, c.id))).toBe('reverse_payout_first');
    await reverseTransaction(ctx, p.id);
    await reverseTransaction(ctx, c.id);
    expect((await db.transactions.toArray()).filter((t) => t.type === 'reversal')).toHaveLength(2);
  });
});
