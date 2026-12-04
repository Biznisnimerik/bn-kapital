import type { SupabaseClient } from '@supabase/supabase-js';
import type { Currency, Transaction } from '../domain/types';
import { RepoError, allow, type Ctx } from './repo';
import { checkLoan, loanState, splitPayment, type Loan, type LoanFrequency, type LoanMethod, type LoanPenalty } from '../domain/loans';
import { haitiToday } from '../domain/dates';
import { uuid } from '../uuid';

/** Mikwo-kredi writes.
 *  Online only: disbursing a loan (the server builds the schedule), penalty, write-off, cancel.
 *  Offline too: a repayment (queued, replayed with the same client_ref, split again by the server). */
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
/** the server's rows for one loan (after a write) */
async function refresh(c: Ctx, sb: SupabaseClient, loanId: string): Promise<void> {
  const [l, i, p, t] = await Promise.all([
    sb.from('loans').select('*').eq('id', loanId).maybeSingle(), sb.from('loan_installments').select('*').eq('loan_id', loanId),
    sb.from('loan_penalties').select('*').eq('loan_id', loanId), sb.from('transactions').select('*').eq('loan_id', loanId)]);
  await c.db.transaction('rw', [c.db.loans, c.db.installments, c.db.penalties, c.db.transactions], async () => {
    if (l.data) await c.db.loans.put(l.data as Loan);
    if (i.data) await c.db.installments.bulkPut(i.data as never[]);
    if (p.data) await c.db.penalties.bulkPut(p.data as never[]);
    if (t.data) await c.db.transactions.bulkPut((t.data as Transaction[]).map((x) => ({ ...x, sync: 'synced' as const })));
  });
}

export interface NewLoan { clientId: string; guarantorId: string | null; groupName: string; currency: Currency; principal: number; fee: number; rateBp: number;
  method: LoanMethod; frequency: LoanFrequency; installments: number; firstDue: string; graceDays: number; lateFee: number; purpose: string; capacity: number | null }
export async function createLoan(c: Ctx, sb: SupabaseClient, x: NewLoan): Promise<Loan> {
  allow(c, 'boss');
  onlineGuard(c);
  const bad = checkLoan({ principal: x.principal, fee: x.fee, rateBp: x.rateBp, installments: x.installments, firstDue: x.firstDue, today: haitiToday(nowMs(c)), frequency: x.frequency });
  if (bad) throw new RepoError(bad);
  if (x.guarantorId && x.guarantorId === x.clientId) throw new RepoError('invalid_guarantor');
  const id = uuid();
  const l = await call<Loan>(sb, 'loan_create', { p_id: id, p_client: x.clientId, p_guarantor: x.guarantorId, p_group_name: x.groupName.trim() || null, p_currency: x.currency,
    p_principal: x.principal, p_fee: x.fee, p_rate_bp: x.rateBp, p_method: x.method, p_frequency: x.frequency, p_installments: x.installments, p_first_due: x.firstDue,
    p_grace_days: x.graceDays, p_late_fee: x.lateFee, p_purpose: x.purpose.trim(), p_capacity: x.capacity });
  await refresh(c, sb, l.id);
  return l;
}

async function provisionalReceipt(c: Ctx): Promise<string> {
  const n = (((await c.db.meta.get('prov_seq'))?.value as number) ?? 0) + 1;
  await c.db.meta.put({ key: 'prov_seq', value: n });
  return `PROV-${String(n).padStart(4, '0')}`;
}
/** Repayment: shown at once (pending), split the same way the server will. */
export async function repay(c: Ctx, loanId: string, amount: number): Promise<Transaction> {
  allow(c);
  if (!c.writable()) throw new RepoError('workspace_readonly');
  if (!c.isOnline() && !c.offlineAllowed) throw new RepoError('offline_not_in_plan');
  const [l, rows, pens, txs] = await Promise.all([c.db.loans.get(loanId), c.db.installments.where('loan_id').equals(loanId).toArray(),
    c.db.penalties.where('loan_id').equals(loanId).toArray(), c.db.transactions.where('loan_id').equals(loanId).toArray()]);
  if (!l) throw new RepoError('not_found');
  if (l.status !== 'active') throw new RepoError('loan_closed');
  const split = splitPayment(l, rows, pens as LoanPenalty[], txs, amount);
  if (!split) throw new RepoError(amount > 0 ? ('above_balance' as never) : 'invalid_amount');
  const st = loanState(l, rows, pens, txs, haitiToday(nowMs(c)));
  const id = uuid(), at = new Date(nowMs(c)).toISOString();
  const row: Transaction = { id, workspace_id: c.workspaceId, client_id: l.client_id, type: 'loan_in', currency: l.currency, amount_cents: amount, effect_cents: amount, fee_cents: 0,
    session_id: null, group_id: null, hand_id: null, cycle: null, reverses_id: null, fund_id: null, loan_id: l.id, loan_principal_cents: split.principal, loan_interest_cents: split.interest,
    loan_penalty_cents: split.penalty, note: null, occurred_at: at, created_at: at, client_ref: id, receipt_no: await provisionalReceipt(c), verify_code: null,
    balance_after_cents: st.remaining - amount, progress_done: null, progress_total: l.installments, sync: 'pending' };
  await c.db.transaction('rw', c.db.transactions, c.db.outbox, async () => {
    await c.db.transactions.put(row);
    await c.db.outbox.add({ kind: 'rpc', fn: 'loan_pay', txId: id, attempts: 0, failed: 0, created_at: nowMs(c), payload: { p_loan: l.id, p_amount: amount, p_client_ref: id, p_occurred_at: at } });
  });
  c.kick();
  return row;
}

export async function addPenalty(c: Ctx, sb: SupabaseClient, loanId: string, n: number): Promise<void> {
  allow(c);
  onlineGuard(c); await call(sb, 'loan_add_penalty', { p_loan: loanId, p_n: n }); await refresh(c, sb, loanId);
}
export async function writeOff(c: Ctx, sb: SupabaseClient, loanId: string, note: string): Promise<void> {
  allow(c, 'boss');
  onlineGuard(c); if (note.trim().length < 5) throw new RepoError('reason_required');
  await call(sb, 'loan_write_off', { p_loan: loanId, p_note: note.trim() }); await refresh(c, sb, loanId);
}
export async function cancelLoan(c: Ctx, sb: SupabaseClient, loanId: string, note: string): Promise<void> {
  allow(c, 'boss');
  onlineGuard(c); if (note.trim().length < 5) throw new RepoError('reason_required');
  await call(sb, 'loan_cancel', { p_loan: loanId, p_note: note.trim() }); await refresh(c, sb, loanId);
}
/** after a repayment was confirmed or reversed, the loan status may have changed on the server (paid / reopened) */
export const refreshLoan = refresh;
