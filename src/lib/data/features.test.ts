import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BnkDB } from './db';
import { pull, OVERLAP_MS } from './sync';
import { addClient, addHands, addMember, createGroup, createSession, recordContribution, recordDeposit, recordPayout, recordWithdrawal, reverseTransaction, updateSessionInfo, closeSession, closeGroup, isClosed, moveHand, RepoError, type Ctx } from './repo';
import { lock } from '../state/lock.svelte';

let n = 0; let db: BnkDB; let ctx: Ctx;
const code = async (p: Promise<unknown>) => { try { await p; return 'no error'; } catch (e) { return e instanceof RepoError ? e.code : String(e); } };
beforeEach(() => {
  db = new BnkDB(`f${++n}`);
  ctx = { db, workspaceId: 'w', userId: 'u', writable: () => true, isOnline: () => true, offlineAllowed: true, kick: vi.fn(), now: () => Date.UTC(2026, 10, 10, 15) };
});
const base = { kind: 'fixed' as const, base_cents: 10000, currency: 'HTG' as const, deposits_target: 4, frequency: 'daily' as const, frequency_days: null, start_date: '2026-11-01', end_date: null, withdrawal_policy: 'any' as const, withdrawal_date: null, rules: '' };

describe('closing a Ti Kane / Sabotay', () => {
  it('blocks new deposits and members but keeps withdrawals; works on the start day too', async () => {
    const rose = await addClient(ctx, { name: 'Rose Pierre' }), jean = await addClient(ctx, { name: 'Jean Baptiste' });
    const s = await createSession(ctx, { ...base, name: 'Kanè' });
    await addMember(ctx, s.id, rose.id); await recordDeposit(ctx, s.id, rose.id);
    const c = await closeSession(ctx, s.id);
    expect(c.end_date).toBe('2026-11-09');
    expect(isClosed(c, '2026-11-10')).toBe(true);
    expect(await code(recordDeposit(ctx, s.id, rose.id))).toBe('session_ended');
    expect(await code(addMember(ctx, s.id, jean.id))).toBe('session_ended');
    expect((await recordWithdrawal(ctx, s.id, rose.id, 10000)).balance_after_cents).toBe(0);
    // opened today, closed today: end date = the day before the start
    const t = await createSession(ctx, { ...base, name: 'Kanè 2', start_date: '2026-11-10' });
    expect((await closeSession(ctx, t.id)).end_date).toBe('2026-11-09');
    const g = await createGroup(ctx, { name: 'Sòl', amount_cents: 10000, currency: 'HTG', frequency: 'weekly', frequency_days: null, start_date: '2026-11-12', end_date: null, rules: '' });
    expect((await closeGroup(ctx, g.id)).end_date).toBe('2026-11-11');
  });
  it('a closed account is final: no edit, no reopening, no reversal, no reordering', async () => {
    const rose = await addClient(ctx, { name: 'Rose Pierre' }), jean = await addClient(ctx, { name: 'Jean Baptiste' });
    const s = await createSession(ctx, { ...base, name: 'Kanè' });
    await addMember(ctx, s.id, rose.id); const d = await recordDeposit(ctx, s.id, rose.id);
    await closeSession(ctx, s.id);
    expect(await code(updateSessionInfo(ctx, s.id, { name: 'Kanè', rules: '', end_date: null }))).toBe('account_closed');
    expect(await code(updateSessionInfo(ctx, s.id, { name: 'Lòt non', rules: '', end_date: '2026-11-09' }))).toBe('account_closed');
    expect(await code(closeSession(ctx, s.id))).toBe('account_closed');
    expect(await code(reverseTransaction(ctx, d.id))).toBe('account_closed');
    const g = await createGroup(ctx, { name: 'Sòl', amount_cents: 10000, currency: 'HTG', frequency: 'weekly', frequency_days: null, start_date: '2026-11-01', end_date: null, rules: '' });
    await addHands(ctx, g.id, rose.id, 1); await addHands(ctx, g.id, jean.id, 1);
    const hands = await db.hands.where('group_id').equals(g.id).sortBy('position');
    const ctb = await recordContribution(ctx, g.id, hands[0].id);
    await closeGroup(ctx, g.id);
    expect(await code(moveHand(ctx, g.id, hands[1].id, -1))).toBe('account_closed');
    expect(await code(reverseTransaction(ctx, ctb.id))).toBe('account_closed');
    // money owed still leaves: withdrawal from the closed Ti Kane
    expect((await recordWithdrawal(ctx, s.id, rose.id, 10000)).balance_after_cents).toBe(0);
  });
});

describe('repo with organizer fees', () => {
  it('Ti Kane "first deposit" fee: balance gets the net, withdrawals limited to the net, receipt shows the fee', async () => {
    const rose = await addClient(ctx, { name: 'Rose Pierre' });
    const s = await createSession(ctx, { ...base, name: 'Kanè', fee_kind: 'deposits', fee_value: 1 });
    await addMember(ctx, s.id, rose.id);
    const a = await recordDeposit(ctx, s.id, rose.id), b = await recordDeposit(ctx, s.id, rose.id);
    expect([a.fee_cents, a.effect_cents, a.balance_after_cents]).toEqual([10000, 0, 0]);
    expect([b.fee_cents, b.effect_cents, b.balance_after_cents]).toEqual([0, 10000, 10000]);
    expect(await code(recordWithdrawal(ctx, s.id, rose.id, 20000))).toBe('insufficient_balance');
    const out = await recordWithdrawal(ctx, s.id, rose.id, 10000);
    expect(out.balance_after_cents).toBe(0);
    // reversing the free deposit is allowed (net 0); the server-side check uses the same rule
    expect((await reverseTransaction(ctx, a.id)).effect_cents).toBe(-0);
  });
  it('refuses an invalid fee and never lets the money terms be edited', async () => {
    expect(await code(createSession(ctx, { ...base, name: 'Kanè X', fee_kind: 'deposits', fee_value: 4 }))).toBe('invalid_fee');
    const s = await createSession(ctx, { ...base, name: 'Kanè', fee_kind: 'percent', fee_value: 300 });
    const e = await updateSessionInfo(ctx, s.id, { name: 'Kanè Desanm', rules: 'Depo chak maten', end_date: '2026-12-31' });
    expect(e).toMatchObject({ name: 'Kanè Desanm', rules: 'Depo chak maten', end_date: '2026-12-31', fee_kind: 'percent', fee_value: 300, base_cents: 10000 });
    expect(await code(updateSessionInfo(ctx, s.id, { name: 'K', rules: '', end_date: null }))).toBe('invalid_input');
    expect(await code(updateSessionInfo(ctx, s.id, { name: 'Kanè', rules: '', end_date: '2026-10-01' }))).toBe('invalid_input');
    const last = (await db.outbox.toArray()).pop();
    expect(last).toMatchObject({ kind: 'upsert', table: 'tikane_sessions' });
  });
  it('Sabotay fee is kept on the payout: receiver gets pot - fee', async () => {
    const rose = await addClient(ctx, { name: 'Rose Pierre' }), jean = await addClient(ctx, { name: 'Jean Baptiste' });
    const g = await createGroup(ctx, { name: 'Sòl', amount_cents: 10000, currency: 'HTG', frequency: 'weekly', frequency_days: null, start_date: '2026-11-01', end_date: null, rules: '', fee_kind: 'fixed', fee_value: 2500 });
    await addHands(ctx, g.id, rose.id, 1); await addHands(ctx, g.id, jean.id, 1);
    for (const h of await db.hands.where('group_id').equals(g.id).sortBy('position')) await recordContribution(ctx, g.id, h.id);
    const p = await recordPayout(ctx, g.id);
    expect([p.amount_cents, p.fee_cents, p.effect_cents]).toEqual([20000, 2500, -20000]);
  });
});

describe('incremental pull', () => {
  it('asks only for rows changed since the last cursor (minus a safety overlap) and falls back on old servers', async () => {
    const calls: Array<[string, string]> = [];
    const rows: Record<string, unknown[]> = { clients: [{ id: 'c1', workspace_id: 'w', name: 'Rose', phone: null, note: null, status: 'active', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-02T00:00:00Z' }] };
    const q = (table: string) => {
      const b = { col: '', from: '', select: () => b, gte: (c: string, v: string) => { b.col = c; b.from = v; return b; }, order: () => b,
        limit: async () => { calls.push([table, b.from]); return { data: rows[table] ?? [], error: null }; } };
      return b;
    };
    const sb = { from: q } as unknown as SupabaseClient;
    await pull(sb, db);
    expect(calls.find((c) => c[0] === 'clients')?.[1]).toBe('1970-01-01T00:00:00.000Z');
    expect(await db.clients.get('c1')).toBeTruthy();
    calls.length = 0; await pull(sb, db);
    expect(calls.find((c) => c[0] === 'clients')?.[1]).toBe(new Date(Date.parse('2026-11-02T00:00:00Z') - OVERLAP_MS).toISOString());

    // server without updated_at (migration not applied yet): full read, no crash
    const mk = (table: string) => {
      const b: Record<string, unknown> = {};
      Object.assign(b, { select: () => b, gte: () => b, order: () => b,
        limit: async () => (table === 'transactions' ? { data: [], error: null } : { data: null, error: { message: `column ${table}.updated_at does not exist`, code: '42703' } }),
        then: (res: (v: unknown) => unknown) => res({ data: table === 'clients' ? [{ id: 'z', name: 'Jean' }] : [], error: null }) });
      return b;
    };
    const db2 = new BnkDB(`old${n}`);
    await expect(pull({ from: mk } as unknown as SupabaseClient, db2)).resolves.toEqual({ skipped: false });
    expect(await db2.clients.get('z')).toBeTruthy();
  });
});

describe('PIN lock', () => {
  it('stores only a hash, checks the PIN, and erases it after 5 wrong tries', async () => {
    const out = vi.fn(); lock.onLockout = out;
    lock.attach('user-1');
    expect(lock.enabled).toBe(false);
    await lock.setPin('4826');
    expect(localStorage.getItem('bnk-pin-user-1')).not.toContain('4826');
    lock.attach('user-1');
    expect(lock.locked).toBe(true);
    expect(await lock.unlock('1111')).toBe(false);
    expect(await lock.unlock('4826')).toBe(true);
    expect(lock.locked).toBe(false);
    for (let i = 0; i < 5; i++) await lock.check('0000');
    expect(out).toHaveBeenCalledOnce();
    expect(lock.enabled).toBe(false);
    expect(await lock.confirm()).toBe(true);           // no PIN anymore: actions are not blocked
  }, 20000);
});
