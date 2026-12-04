import type { BnkDB } from './db';
import type { Client, Currency, Frequency, Role, RuleError, TikaneSession, Transaction } from '../domain/types';
import { balance, activeDeposits, checkReversal, memberFees } from '../domain/ledger';
import { checkFee } from '../domain/fees';
import type { FeeKind } from '../domain/types';
import { checkDeposit, checkWithdrawal } from '../domain/tikane';
import { addPeriod, haitiToday } from '../domain/dates';

export type RepoErrorCode = RuleError | 'invalid_name' | 'duplicate_name' | 'offline_not_in_plan' | 'not_found' | 'already_member' | 'invalid_input' | 'account_closed'
  | 'member_left' | 'event_not_covered' | 'waiting_period' | 'above_max_aid' | 'request_open' | 'committee_too_small' | 'proof_note_required' | 'wrong_status'
  | 'invalid_fee' | 'invalid_rate' | 'invalid_date' | 'term_too_long' | 'invalid_guarantor' | 'loan_closed' | 'above_balance' | 'reason_required' | 'balance_not_zero' | 'month_not_finished' | 'goal_locked' | 'role_forbidden';
export class RepoError extends Error { constructor(public code: RepoErrorCode) { super(code); } }

export interface Ctx {
  db: BnkDB; workspaceId: string; userId: string;
  /** is the workspace writable now (trial / plan)? */ writable: () => boolean;
  isOnline: () => boolean; offlineAllowed: boolean; kick: () => void; now?: () => number;
  /** team role (absent = owner) */ role?: Role;
}
/** Separation of duties, same rules as the database (role_gate): a viewer writes nothing; money out, reversals, rules and closing need a manager or the owner. */
export function allow(c: Ctx, need: 'write' | 'boss' = 'write'): void {
  const r = c.role ?? 'owner';
  if (r === 'viewer' || (need === 'boss' && r === 'agent')) throw new RepoError('role_forbidden');
}
import { uuid } from '../uuid';
const nowMs = (c: Ctx) => (c.now ? c.now() : Date.now());

function guard(c: Ctx): void {
  allow(c);
  if (!c.writable()) throw new RepoError('workspace_readonly');
  if (!c.isOnline() && !c.offlineAllowed) throw new RepoError('offline_not_in_plan');
}
const queueUpsert = (c: Ctx, table: string, row: object, ignoreDuplicates = false) => c.db.outbox.add({ kind: 'upsert', table, payload: row, ignoreDuplicates, attempts: 0, failed: 0, created_at: nowMs(c) });

export async function addClient(c: Ctx, input: { name: string; phone?: string; note?: string; address?: string }): Promise<Client> {
  guard(c);
  const name = input.name.trim();
  if (name.length < 2 || name.length > 60) throw new RepoError('invalid_name');
  if ((await c.db.clients.toArray()).some((x) => x.name.trim().toLowerCase() === name.toLowerCase())) throw new RepoError('duplicate_name');
  const row: Client = { id: uuid(), workspace_id: c.workspaceId, name, phone: input.phone?.trim() || null, note: input.note?.trim() || null, address: input.address?.trim() || null, status: 'active', created_at: new Date(nowMs(c)).toISOString() };
  await c.db.transaction('rw', c.db.clients, c.db.outbox, async () => { await c.db.clients.put(row); await queueUpsert(c, 'clients', row); });
  c.kick();
  return row;
}

export async function setClientStatus(c: Ctx, id: string, status: Client['status']): Promise<void> {
  guard(c);
  const cur = await c.db.clients.get(id);
  if (!cur) throw new RepoError('not_found');
  const row = { ...cur, status };
  await c.db.transaction('rw', c.db.clients, c.db.outbox, async () => { await c.db.clients.put(row); await queueUpsert(c, 'clients', row); });
  c.kick();
}

export interface NewSession { name: string; kind: 'fixed' | 'increasing'; base_cents: number; currency: Currency; deposits_target: number; frequency: Frequency; frequency_days: number | null; start_date: string; end_date: string | null; withdrawal_policy: 'any' | 'completed' | 'date'; withdrawal_date: string | null; rules: string; fee_kind?: FeeKind; fee_value?: number }
export async function createSession(c: Ctx, input: NewSession): Promise<TikaneSession> {
  guard(c);
  if (input.name.trim().length < 2 || !(input.base_cents > 0) || !(input.deposits_target >= 1 && input.deposits_target <= 366)) throw new RepoError('invalid_input');
  const fee = { fee_kind: input.fee_kind ?? 'none', fee_value: input.fee_value ?? 0 } as const;
  const fc = checkFee(fee, input.deposits_target); if (!fc.ok) throw new RepoError(fc.error);
  const row: TikaneSession = { ...input, ...fee, name: input.name.trim(), id: uuid(), workspace_id: c.workspaceId, created_at: new Date(nowMs(c)).toISOString() };
  await c.db.transaction('rw', c.db.sessions, c.db.outbox, async () => { await c.db.sessions.put(row); await queueUpsert(c, 'tikane_sessions', row); });
  c.kick();
  return row;
}

export async function addMember(c: Ctx, sessionId: string, clientId: string): Promise<void> {
  guard(c);
  const [s, cl, existing] = await Promise.all([c.db.sessions.get(sessionId), c.db.clients.get(clientId), c.db.members.where('session_id').equals(sessionId).toArray()]);
  if (!s || !cl) throw new RepoError('not_found');
  if (cl.status !== 'active') throw new RepoError('client_suspended');
  if (s.end_date && haitiToday(nowMs(c)) > s.end_date) throw new RepoError('session_ended');
  if (existing.some((m) => m.client_id === clientId)) throw new RepoError('already_member');
  const row = { id: uuid(), workspace_id: c.workspaceId, session_id: sessionId, client_id: clientId, created_at: new Date(nowMs(c)).toISOString() };
  await c.db.transaction('rw', c.db.members, c.db.outbox, async () => { await c.db.members.put(row); await queueUpsert(c, 'tikane_members', row, true); });
  c.kick();
}

async function provisionalReceipt(c: Ctx): Promise<string> {
  const n = (((await c.db.meta.get('prov_seq'))?.value as number) ?? 0) + 1;
  await c.db.meta.put({ key: 'prov_seq', value: n });
  return `PROV-${String(n).padStart(4, '0')}`;
}

/** Write the transaction locally (shown at once, marked pending) and queue the server call. client_ref = local id makes the sync idempotent. */
async function writeTx(c: Ctx, tx: Omit<Transaction, 'id' | 'workspace_id' | 'created_at' | 'client_ref' | 'receipt_no' | 'verify_code' | 'sync'>, rpcArgs: Record<string, unknown>): Promise<Transaction> {
  const id = uuid();
  const row: Transaction = { ...tx, id, workspace_id: c.workspaceId, created_at: new Date(nowMs(c)).toISOString(), client_ref: id, receipt_no: await provisionalReceipt(c), verify_code: null, sync: 'pending' };
  await c.db.transaction('rw', c.db.transactions, c.db.outbox, async () => {
    await c.db.transactions.put(row);
    await c.db.outbox.add({ kind: 'rpc', fn: 'record_transaction', txId: id, attempts: 0, failed: 0, created_at: nowMs(c),
      payload: { ...rpcArgs, p_client_ref: id, p_occurred_at: row.occurred_at } });
  });
  c.kick();
  return row;
}
const blank = { group_id: null, hand_id: null, cycle: null, reverses_id: null, note: null };

export async function recordDeposit(c: Ctx, sessionId: string, clientId: string): Promise<Transaction> {
  guard(c);
  const [s, cl, members, txs] = await Promise.all([c.db.sessions.get(sessionId), c.db.clients.get(clientId), c.db.members.where('session_id').equals(sessionId).toArray(), c.db.transactions.toArray()]);
  if (!s || !cl) throw new RepoError('not_found');
  const made = activeDeposits(txs, sessionId, clientId).length;
  const r = checkDeposit({ session: s, client: cl, isMember: members.some((m) => m.client_id === clientId), made, today: haitiToday(nowMs(c)), feeSoFar: memberFees(txs, sessionId, clientId) });
  if (!r.ok) throw new RepoError(r.error);
  return writeTx(c, { ...blank, client_id: clientId, type: 'deposit', currency: s.currency, amount_cents: r.amount, effect_cents: r.amount - r.fee, fee_cents: r.fee, session_id: sessionId,
    occurred_at: new Date(nowMs(c)).toISOString(), balance_after_cents: balance(txs, sessionId, clientId) + r.amount - r.fee, progress_done: r.number, progress_total: s.deposits_target, note: `#${r.number}` },
    { p_type: 'deposit', p_client_id: clientId, p_session_id: sessionId, p_amount_cents: r.amount });
}

export async function recordWithdrawal(c: Ctx, sessionId: string, clientId: string, amountCents: number, note = ''): Promise<Transaction> {
  allow(c, 'boss');
  guard(c);
  const [s, members, txs] = await Promise.all([c.db.sessions.get(sessionId), c.db.members.where('session_id').equals(sessionId).toArray(), c.db.transactions.toArray()]);
  if (!s) throw new RepoError('not_found');
  const made = activeDeposits(txs, sessionId, clientId).length, bal = balance(txs, sessionId, clientId);
  const r = checkWithdrawal({ session: s, isMember: members.some((m) => m.client_id === clientId), made, balance: bal, amount: amountCents, today: haitiToday(nowMs(c)) });
  if (!r.ok) throw new RepoError(r.error);
  return writeTx(c, { ...blank, client_id: clientId, type: 'withdrawal', currency: s.currency, amount_cents: amountCents, effect_cents: -amountCents, session_id: sessionId,
    occurred_at: new Date(nowMs(c)).toISOString(), balance_after_cents: bal - amountCents, progress_done: made, progress_total: s.deposits_target, note: note.trim() || null },
    { p_type: 'withdrawal', p_client_id: clientId, p_session_id: sessionId, p_amount_cents: amountCents, p_note: note.trim() || null });
}

export async function reverseTransaction(c: Ctx, txId: string): Promise<Transaction> {
  allow(c, 'boss');
  guard(c);
  const all = await c.db.transactions.toArray();
  const orig = all.find((t) => t.id === txId);
  const r = checkReversal(orig, all);
  if (!r.ok) throw new RepoError(r.error);
  const o = orig as Transaction;
  await assertOpen(c, o.session_id, o.group_id);
  if (o.fund_id) { const f = await c.db.funds.get(o.fund_id); if (f && isClosed(f, haitiToday(nowMs(c)))) throw new RepoError('account_closed'); }
  if (o.sav_account_id && (await c.db.savAccounts.get(o.sav_account_id))?.status === 'closed') throw new RepoError('account_closed');
  const fundBal = o.fund_id ? all.filter((t) => t.fund_id === o.fund_id).reduce((a, t) => a + t.effect_cents, 0) - o.effect_cents : null;
  return writeTx(c, { ...blank, client_id: o.client_id, type: 'reversal', currency: o.currency, amount_cents: o.amount_cents, effect_cents: -o.effect_cents, session_id: o.session_id,
    group_id: o.group_id, hand_id: o.hand_id, cycle: o.cycle, reverses_id: o.id, fund_id: o.fund_id ?? null,
    loan_id: o.loan_id ?? null, sav_account_id: o.sav_account_id ?? null, loan_principal_cents: o.loan_principal_cents != null ? -o.loan_principal_cents : null, loan_interest_cents: o.loan_interest_cents != null ? -o.loan_interest_cents : null, loan_penalty_cents: o.loan_penalty_cents != null ? -o.loan_penalty_cents : null, occurred_at: new Date(nowMs(c)).toISOString(),
    balance_after_cents: o.session_id ? balance(all, o.session_id, o.client_id) - o.effect_cents : o.loan_id ? (o.balance_after_cents ?? 0) + o.amount_cents
      : o.sav_account_id ? all.filter((t) => t.sav_account_id === o.sav_account_id).reduce((a, t) => a + t.effect_cents, 0) - o.effect_cents : fundBal, progress_done: null, progress_total: null, note: null },
    { p_type: 'reversal', p_client_id: o.client_id, p_reverses_id: o.id });
}

// ---------------------------------------------------------------- Sabotay
import type { SabotayGroup } from '../domain/types';
import { checkAddHands, checkContribution, checkMoveHand, checkPayout, groupStarted, handsOf } from '../domain/sabotay';

export interface NewGroup { name: string; amount_cents: number; currency: Currency; frequency: Frequency; frequency_days: number | null; start_date: string; end_date: string | null; rules: string; fee_kind?: FeeKind; fee_value?: number }
export async function createGroup(c: Ctx, input: NewGroup): Promise<SabotayGroup> {
  guard(c);
  if (input.name.trim().length < 2 || !(input.amount_cents > 0)) throw new RepoError('invalid_input');
  const fee = { fee_kind: input.fee_kind ?? 'none', fee_value: input.fee_value ?? 0 } as const;
  const fc = checkFee(fee, 51); if (!fc.ok) throw new RepoError(fc.error);
  const row: SabotayGroup = { ...input, ...fee, name: input.name.trim(), id: uuid(), workspace_id: c.workspaceId, created_at: new Date(nowMs(c)).toISOString() };
  await c.db.transaction('rw', c.db.groups, c.db.outbox, async () => { await c.db.groups.put(row); await queueUpsert(c, 'sabotay_groups', row); });
  c.kick();
  return row;
}

/** Adds `count` hands for a person at a payout position (default: end). Hand ids are created here so contributions can reference them offline. */
export async function addHands(c: Ctx, groupId: string, clientId: string, count: number, position?: number): Promise<void> {
  guard(c);
  const [g, cl, all, txs] = await Promise.all([c.db.groups.get(groupId), c.db.clients.get(clientId), c.db.hands.where('group_id').equals(groupId).toArray(), c.db.transactions.where('group_id').equals(groupId).toArray()]);
  if (!g || !cl) throw new RepoError('not_found');
  const r = checkAddHands({ group: g, client: cl, count, position, nHands: all.length, started: groupStarted(txs, groupId), today: haitiToday(nowMs(c)) });
  if (!r.ok) throw new RepoError(r.error);
  const pos = position ?? all.length + 1, ids = Array.from({ length: count }, uuid), at = new Date(nowMs(c)).toISOString();
  await c.db.transaction('rw', c.db.hands, c.db.outbox, async () => {
    for (const h of all.filter((x) => x.position >= pos)) await c.db.hands.update(h.id, { position: h.position + count });
    await c.db.hands.bulkPut(ids.map((id, i) => ({ id, workspace_id: c.workspaceId, group_id: groupId, client_id: clientId, position: pos + i, created_at: at })));
    await c.db.outbox.add({ kind: 'rpc', fn: 'sabotay_add_hands', payload: { p_group: groupId, p_client: clientId, p_count: count, p_position: pos, p_ids: ids }, attempts: 0, failed: 0, created_at: nowMs(c) });
  });
  c.kick();
}

export async function moveHand(c: Ctx, groupId: string, handId: string, dir: -1 | 1): Promise<void> {
  allow(c, 'boss');
  guard(c);
  await assertOpen(c, null, groupId);
  const [hands, txs] = await Promise.all([c.db.hands.where('group_id').equals(groupId).toArray(), c.db.transactions.where('group_id').equals(groupId).toArray()]);
  const r = checkMoveHand({ hands, txs, groupId, handId, dir });
  if (!r.ok) throw new RepoError(r.error);
  const a = hands.find((h) => h.id === handId) as { id: string; position: number }, b = hands.find((h) => h.position === r.to);
  await c.db.transaction('rw', c.db.hands, c.db.outbox, async () => {
    await c.db.hands.update(a.id, { position: r.to });
    if (b) await c.db.hands.update(b.id, { position: a.position });
    await c.db.outbox.add({ kind: 'rpc', fn: 'sabotay_move_hand', payload: { p_hand: handId, p_to: r.to }, attempts: 0, failed: 0, created_at: nowMs(c) });
  });
  c.kick();
}

const groupBalance = (txs: Transaction[]) => txs.reduce((a, t) => a + t.effect_cents, 0);

export async function recordContribution(c: Ctx, groupId: string, handId: string): Promise<Transaction> {
  guard(c);
  const [g, hands, txs] = await Promise.all([c.db.groups.get(groupId), c.db.hands.where('group_id').equals(groupId).toArray(), c.db.transactions.where('group_id').equals(groupId).toArray()]);
  if (!g) throw new RepoError('group_not_found');
  const hand = hands.find((h) => h.id === handId), client = hand ? await c.db.clients.get(hand.client_id) : undefined;
  const r = checkContribution({ group: g, hand, client, hands, txs, today: haitiToday(nowMs(c)) });
  if (!r.ok) throw new RepoError(r.error);
  const h = hand as { client_id: string };
  return writeTx(c, { ...blank, client_id: h.client_id, type: 'contribution', currency: g.currency, amount_cents: r.amount, effect_cents: r.amount, session_id: null, group_id: groupId, hand_id: handId, cycle: r.cycle,
    occurred_at: new Date(nowMs(c)).toISOString(), balance_after_cents: groupBalance(txs) + r.amount, progress_done: r.done, progress_total: r.total, note: null },
    { p_type: 'contribution', p_client_id: h.client_id, p_group_id: groupId, p_hand_id: handId });
}

export async function recordPayout(c: Ctx, groupId: string): Promise<Transaction> {
  allow(c, 'boss');
  guard(c);
  const [g, hands, txs] = await Promise.all([c.db.groups.get(groupId), c.db.hands.where('group_id').equals(groupId).toArray(), c.db.transactions.where('group_id').equals(groupId).toArray()]);
  if (!g) throw new RepoError('group_not_found');
  const r = checkPayout({ group: g, hands, txs });
  if (!r.ok) throw new RepoError(r.error);
  return writeTx(c, { ...blank, client_id: r.hand.client_id, type: 'payout', currency: g.currency, amount_cents: r.amount, effect_cents: -r.amount, fee_cents: r.fee, session_id: null, group_id: groupId, hand_id: r.hand.id, cycle: r.cycle,
    occurred_at: new Date(nowMs(c)).toISOString(), balance_after_cents: groupBalance(txs) - r.amount, progress_done: r.cycle, progress_total: handsOf(hands, groupId).length, note: null },
    { p_type: 'payout', p_client_id: r.hand.client_id, p_group_id: groupId });
}

// ---------------------------------------------------------------- edit (name, rules, end date)
/** Only these fields can change after creation (the server refuses any other change: 'field_locked'). Every change is kept in rule_history. */
export interface InfoEdit { name: string; rules: string; end_date: string | null; withdrawal_date?: string | null }
function checkEdit(e: InfoEdit, start: string): void {
  if (e.name.trim().length < 2 || e.name.trim().length > 60 || e.rules.length > 2000) throw new RepoError('invalid_input');
  // the day before the start is allowed: that is how a Ti Kanè / Sabotay opened today gets closed today
  if (e.end_date && e.end_date < addPeriod(start, -1, 'daily')) throw new RepoError('invalid_input');
}
/** Closing = end date set to yesterday (Haiti). Once closed (today > end date) the account is FINAL, on the phone and on the server:
 *  no deposit / contribution / new member / hand, no edit of name, rules or dates (no reopening), no reversal, no reordering.
 *  Only money owed can still leave: Ti Kane withdrawals and Sabotay pot payouts. */
export const closingDate = (c: Ctx): string => addPeriod(haitiToday(nowMs(c)), -1, 'daily');
export const isClosed = (x: { end_date: string | null }, today: string): boolean => !!x.end_date && today > x.end_date;
async function assertOpen(c: Ctx, sessionId: string | null, groupId: string | null): Promise<void> {
  const x = sessionId ? await c.db.sessions.get(sessionId) : groupId ? await c.db.groups.get(groupId) : undefined;
  if (x && isClosed(x, haitiToday(nowMs(c)))) throw new RepoError('account_closed');
}
export async function closeSession(c: Ctx, id: string): Promise<TikaneSession> {
  allow(c, 'boss');
  const cur = await c.db.sessions.get(id); if (!cur) throw new RepoError('not_found');
  const end = closingDate(c);
  return updateSessionInfo(c, id, { name: cur.name, rules: cur.rules, end_date: end < cur.start_date ? addPeriod(cur.start_date, -1, 'daily') : end, withdrawal_date: cur.withdrawal_date });
}
export async function closeGroup(c: Ctx, id: string): Promise<SabotayGroup> {
  allow(c, 'boss');
  const cur = await c.db.groups.get(id); if (!cur) throw new RepoError('not_found');
  const end = closingDate(c);
  return updateGroupInfo(c, id, { name: cur.name, rules: cur.rules, end_date: end < cur.start_date ? addPeriod(cur.start_date, -1, 'daily') : end });
}
export async function updateSessionInfo(c: Ctx, id: string, e: InfoEdit): Promise<TikaneSession> {
  allow(c, 'boss');
  guard(c);
  const cur = await c.db.sessions.get(id); if (!cur) throw new RepoError('not_found');
  if (isClosed(cur, haitiToday(nowMs(c)))) throw new RepoError('account_closed');
  checkEdit(e, cur.start_date);
  if (cur.withdrawal_policy === 'date' && !e.withdrawal_date) throw new RepoError('invalid_input');
  const row: TikaneSession = { ...cur, name: e.name.trim(), rules: e.rules.trim(), end_date: e.end_date || null, withdrawal_date: cur.withdrawal_policy === 'date' ? (e.withdrawal_date ?? cur.withdrawal_date) : null };
  await c.db.transaction('rw', c.db.sessions, c.db.outbox, async () => { await c.db.sessions.put(row); await queueUpsert(c, 'tikane_sessions', row); });
  c.kick();
  return row;
}
export async function updateGroupInfo(c: Ctx, id: string, e: InfoEdit): Promise<SabotayGroup> {
  allow(c, 'boss');
  guard(c);
  const cur = await c.db.groups.get(id); if (!cur) throw new RepoError('not_found');
  if (isClosed(cur, haitiToday(nowMs(c)))) throw new RepoError('account_closed');
  checkEdit(e, cur.start_date);
  const row: SabotayGroup = { ...cur, name: e.name.trim(), rules: e.rules.trim(), end_date: e.end_date || null };
  await c.db.transaction('rw', c.db.groups, c.db.outbox, async () => { await c.db.groups.put(row); await queueUpsert(c, 'sabotay_groups', row); });
  c.kick();
  return row;
}
