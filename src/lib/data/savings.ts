import type { SupabaseClient } from '@supabase/supabase-js';
import type { Currency, Transaction } from '../domain/types';
import { RepoError, allow, type Ctx } from './repo';
import { savBalance, goalLocked, MAX_RATE_BP, type PlanFreq, type SavAccount, type SavInterest } from '../domain/savings';
import { haitiToday } from '../domain/dates';
import { uuid } from '../uuid';

/** Epay writes. Online: open an account (number from the server), credit a month's interest, close.
 *  Offline too: deposits and withdrawals (queued, replayed with the same client_ref). */
const nowMs = (c: Ctx) => (c.now ? c.now() : Date.now());
function onlineGuard(c: Ctx): void {
  if (!c.writable()) throw new RepoError('workspace_readonly');
  if (!c.isOnline()) throw new Error('Failed to fetch');
}
async function call<T>(sb: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export async function openAccount(c: Ctx, sb: SupabaseClient, x: { clientId: string; currency: Currency; rateBp: number; minInterest: number; note: string }): Promise<SavAccount> {
  allow(c);
  onlineGuard(c);
  if (!(x.rateBp >= 0 && x.rateBp <= MAX_RATE_BP) || !(x.minInterest >= 0)) throw new RepoError('invalid_input');
  const a = await call<SavAccount>(sb, 'sav_open', { p_id: uuid(), p_client: x.clientId, p_currency: x.currency, p_rate_bp: x.rateBp, p_min_interest: x.minInterest, p_note: x.note.trim() });
  await c.db.savAccounts.put(a);
  return a;
}

async function provisionalReceipt(c: Ctx): Promise<string> {
  const n = (((await c.db.meta.get('prov_seq'))?.value as number) ?? 0) + 1;
  await c.db.meta.put({ key: 'prov_seq', value: n });
  return `PROV-${String(n).padStart(4, '0')}`;
}
export async function move(c: Ctx, accountId: string, kind: 'sav_in' | 'sav_out', amount: number, note = ''): Promise<Transaction> {
  allow(c, kind === 'sav_out' ? 'boss' : 'write');
  if (!c.writable()) throw new RepoError('workspace_readonly');
  if (!c.isOnline() && !c.offlineAllowed) throw new RepoError('offline_not_in_plan');
  const [a, txs] = await Promise.all([c.db.savAccounts.get(accountId), c.db.transactions.where('sav_account_id').equals(accountId).toArray()]);
  if (!a) throw new RepoError('not_found');
  if (a.status !== 'active') throw new RepoError('account_closed');
  if (!(amount > 0)) throw new RepoError('invalid_amount');
  if (kind === 'sav_in' && (await c.db.clients.get(a.client_id))?.status !== 'active') throw new RepoError('client_suspended');
  const bal = savBalance(txs, accountId);
  if (kind === 'sav_out' && goalLocked(a, bal, haitiToday(nowMs(c)))) throw new RepoError('goal_locked');
  const effect = kind === 'sav_in' ? amount : -amount;
  if (bal + effect < 0) throw new RepoError('insufficient_balance');
  const id = uuid(), at = new Date(nowMs(c)).toISOString();
  const row: Transaction = { id, workspace_id: c.workspaceId, client_id: a.client_id, type: kind, currency: a.currency, amount_cents: amount, effect_cents: effect, fee_cents: 0,
    session_id: null, group_id: null, hand_id: null, cycle: null, reverses_id: null, sav_account_id: a.id, note: note.trim() || null, occurred_at: at, created_at: at, client_ref: id,
    receipt_no: await provisionalReceipt(c), verify_code: null, balance_after_cents: bal + effect, progress_done: null, progress_total: null, sync: 'pending' };
  await c.db.transaction('rw', c.db.transactions, c.db.outbox, async () => {
    await c.db.transactions.put(row);
    await c.db.outbox.add({ kind: 'rpc', fn: 'sav_move', txId: id, attempts: 0, failed: 0, created_at: nowMs(c),
      payload: { p_account: a.id, p_type: kind, p_amount: amount, p_client_ref: id, p_occurred_at: at, p_note: note.trim() || null } });
  });
  c.kick();
  return row;
}

/** Credit the interest of a finished month for every active account (the server computes it; never twice). */
export async function postInterest(c: Ctx, sb: SupabaseClient, month: string): Promise<number> {
  allow(c, 'boss');
  onlineGuard(c);
  const n = await call<number>(sb, 'sav_post_interest', { p_month: month });
  const [i, t] = await Promise.all([sb.from('sav_interest').select('*').eq('month', month), sb.from('transactions').select('*').eq('type', 'sav_int').eq('note', month)]);
  await c.db.transaction('rw', c.db.savInterest, c.db.transactions, async () => {
    if (i.data) await c.db.savInterest.bulkPut(i.data as SavInterest[]);
    if (t.data) await c.db.transactions.bulkPut((t.data as Transaction[]).map((x) => ({ ...x, sync: 'synced' as const })));
  });
  return n;
}
export async function closeAccount(c: Ctx, sb: SupabaseClient, accountId: string): Promise<void> {
  allow(c, 'boss');
  onlineGuard(c);
  const txs = await c.db.transactions.where('sav_account_id').equals(accountId).toArray();
  if (savBalance(txs, accountId) !== 0) throw new RepoError('balance_not_zero');
  await c.db.savAccounts.put(await call<SavAccount>(sb, 'sav_close', { p_account: accountId }));
}

/** Kès Ekonomi: open a goal account (online; the EK- number comes from the server). */
export async function openGoal(c: Ctx, sb: SupabaseClient, x: { clientId: string; currency: Currency; goalName: string; target: number; targetDate: string | null;
  planFreq: PlanFreq | null; planCents: number | null; locked: boolean; rateBp: number; minInterest: number; note: string }): Promise<SavAccount> {
  allow(c);
  onlineGuard(c);
  if (x.goalName.trim().length < 2 || !(x.target > 0) || !(x.rateBp >= 0 && x.rateBp <= MAX_RATE_BP) || !(x.minInterest >= 0) || (!x.planFreq !== !x.planCents)) throw new RepoError('invalid_input');
  if (x.locked && !x.targetDate) throw new RepoError('invalid_date');
  const a = await call<SavAccount>(sb, 'eko_open', { p_id: uuid(), p_client: x.clientId, p_currency: x.currency, p_goal_name: x.goalName.trim(), p_target: x.target,
    p_target_date: x.targetDate, p_plan_freq: x.planFreq, p_plan_cents: x.planCents, p_locked: x.locked, p_rate_bp: x.rateBp, p_min_interest: x.minInterest, p_note: x.note.trim() });
  await c.db.savAccounts.put(a);
  return a;
}
/** Early unlock of a locked goal, with the reason (online, audited by the server). */
export async function unlockGoal(c: Ctx, sb: SupabaseClient, accountId: string, reason: string): Promise<void> {
  allow(c, 'boss');
  onlineGuard(c);
  if (reason.trim().length < 5) throw new RepoError('reason_required');
  await c.db.savAccounts.put(await call<SavAccount>(sb, 'eko_unlock', { p_account: accountId, p_note: reason.trim() }));
}
