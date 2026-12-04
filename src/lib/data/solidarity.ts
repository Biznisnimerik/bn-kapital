import type { SupabaseClient } from '@supabase/supabase-js';
import type { Currency, Frequency, SolEvent, SolFund, SolMember, SolRequest, SolRole, SolVote, Transaction } from '../domain/types';
import { RepoError, allow, isClosed, type Ctx } from './repo';
import { memberContributions, fundBalance, checkRequest } from '../domain/solidarity';
import { haitiToday } from '../domain/dates';
import { uuid } from '../uuid';

/** Kès Solidarite writes.
 *  Offline (queued, like Ti Kane / Sabotay): create a fund, add / change members, record a contribution.
 *  Online only (the committee decision must be the server's): request, proof verification, vote, payout, cancel. */
const nowMs = (c: Ctx) => (c.now ? c.now() : Date.now());
function guard(c: Ctx): void {
  allow(c);
  if (!c.writable()) throw new RepoError('workspace_readonly');
  if (!c.isOnline() && !c.offlineAllowed) throw new RepoError('offline_not_in_plan');
}
const queueUpsert = (c: Ctx, table: string, row: object) => c.db.outbox.add({ kind: 'upsert', table, payload: row, attempts: 0, failed: 0, created_at: nowMs(c) });

export interface NewFund { name: string; currency: Currency; contribution_cents: number; frequency: Frequency; frequency_days: number | null; start_date: string; end_date: string | null;
  waiting_days: number; approvals_required: number; max_aid_cents: number | null; events: SolEvent[]; rules: string }
export async function createFund(c: Ctx, input: NewFund): Promise<SolFund> {
  guard(c);
  const name = input.name.trim();
  if (name.length < 2 || name.length > 60 || !(input.contribution_cents > 0) || !input.events.length
      || !(input.approvals_required >= 1 && input.approvals_required <= 9) || !(input.waiting_days >= 0 && input.waiting_days <= 365)
      || (input.max_aid_cents !== null && !(input.max_aid_cents > 0)) || (input.frequency === 'custom') !== (input.frequency_days !== null)) throw new RepoError('invalid_input');
  const row: SolFund = { ...input, name, rules: input.rules.trim(), id: uuid(), workspace_id: c.workspaceId, created_at: new Date(nowMs(c)).toISOString() };
  await c.db.transaction('rw', c.db.funds, c.db.outbox, async () => { await c.db.funds.put(row); await queueUpsert(c, 'sol_funds', row); });
  c.kick();
  return row;
}

export interface FundEdit { name: string; rules: string; end_date: string | null; waiting_days: number; approvals_required: number; max_aid_cents: number | null; events: SolEvent[] }
export async function updateFund(c: Ctx, id: string, e: FundEdit): Promise<SolFund> {
  allow(c, 'boss');
  guard(c);
  const cur = await c.db.funds.get(id); if (!cur) throw new RepoError('not_found');
  if (isClosed(cur, haitiToday(nowMs(c)))) throw new RepoError('account_closed');
  if (e.name.trim().length < 2 || e.rules.length > 2000 || !e.events.length || !(e.approvals_required >= 1 && e.approvals_required <= 9)) throw new RepoError('invalid_input');
  const row: SolFund = { ...cur, ...e, name: e.name.trim(), rules: e.rules.trim(), end_date: e.end_date || null };
  await c.db.transaction('rw', c.db.funds, c.db.outbox, async () => { await c.db.funds.put(row); await queueUpsert(c, 'sol_funds', row); });
  c.kick();
  return row;
}

export async function addSolMember(c: Ctx, fundId: string, clientId: string, role: SolRole = 'member'): Promise<SolMember> {
  guard(c);
  const [f, cl, existing] = await Promise.all([c.db.funds.get(fundId), c.db.clients.get(clientId), c.db.solMembers.where('fund_id').equals(fundId).toArray()]);
  if (!f || !cl) throw new RepoError('not_found');
  if (isClosed(f, haitiToday(nowMs(c)))) throw new RepoError('account_closed');
  if (cl.status !== 'active') throw new RepoError('client_suspended');
  if (existing.some((m) => m.client_id === clientId)) throw new RepoError('already_member');
  // joined_on is set again by the server (its own date): the waiting period cannot be shortened from a phone
  const row: SolMember = { id: uuid(), workspace_id: c.workspaceId, fund_id: fundId, client_id: clientId, role, joined_on: haitiToday(nowMs(c)), status: 'active', created_at: new Date(nowMs(c)).toISOString() };
  await c.db.transaction('rw', c.db.solMembers, c.db.outbox, async () => { await c.db.solMembers.put(row); await queueUpsert(c, 'sol_members', row); });
  c.kick();
  return row;
}

export async function setSolMember(c: Ctx, id: string, patch: { role?: SolRole; status?: SolMember['status'] }): Promise<void> {
  allow(c, 'boss');
  guard(c);
  const cur = await c.db.solMembers.get(id); if (!cur) throw new RepoError('not_found');
  const row = { ...cur, ...patch };
  await c.db.transaction('rw', c.db.solMembers, c.db.outbox, async () => { await c.db.solMembers.put(row); await queueUpsert(c, 'sol_members', row); });
  c.kick();
}

async function provisionalReceipt(c: Ctx): Promise<string> {
  const n = (((await c.db.meta.get('prov_seq'))?.value as number) ?? 0) + 1;
  await c.db.meta.put({ key: 'prov_seq', value: n });
  return `PROV-${String(n).padStart(4, '0')}`;
}

/** Contribution: shown at once (pending), confirmed by the server with the final receipt number. Idempotent replay (client_ref). */
export async function contribute(c: Ctx, fundId: string, memberId: string): Promise<Transaction> {
  guard(c);
  const [f, m, txs] = await Promise.all([c.db.funds.get(fundId), c.db.solMembers.get(memberId), c.db.transactions.where('fund_id').equals(fundId).toArray()]);
  if (!f) throw new RepoError('not_found');
  if (!m || m.fund_id !== fundId) throw new RepoError('not_a_member');
  if (m.status !== 'active') throw new RepoError('member_left');
  if (isClosed(f, haitiToday(nowMs(c)))) throw new RepoError('account_closed');
  const cl = await c.db.clients.get(m.client_id);
  if (cl?.status !== 'active') throw new RepoError('client_suspended');
  const id = uuid(), at = new Date(nowMs(c)).toISOString();
  const row: Transaction = { id, workspace_id: c.workspaceId, client_id: m.client_id, type: 'sol_in', currency: f.currency, amount_cents: f.contribution_cents, effect_cents: f.contribution_cents, fee_cents: 0,
    session_id: null, group_id: null, hand_id: null, cycle: null, reverses_id: null, fund_id: fundId, sol_request_id: null, note: null, occurred_at: at, created_at: at, client_ref: id,
    receipt_no: await provisionalReceipt(c), verify_code: null, balance_after_cents: fundBalance(txs, fundId) + f.contribution_cents,
    progress_done: memberContributions(txs, fundId, m.client_id).length + 1, progress_total: null, sync: 'pending' };
  await c.db.transaction('rw', c.db.transactions, c.db.outbox, async () => {
    await c.db.transactions.put(row);
    await c.db.outbox.add({ kind: 'rpc', fn: 'sol_contribute', txId: id, attempts: 0, failed: 0, created_at: nowMs(c), payload: { p_fund: fundId, p_member: memberId, p_client_ref: id, p_occurred_at: at } });
  });
  c.kick();
  return row;
}

// ---------------------------------------------------------------- online steps (server decides)
function onlineGuard(c: Ctx): void {
  if (!c.writable()) throw new RepoError('workspace_readonly');
  if (!c.isOnline()) throw new Error('Failed to fetch');           // shown as "needs internet"
}
async function call<T>(sb: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export interface NewRequest { memberId: string; event: SolEvent; eventDate: string; description: string; amount: number; proofNote: string; /** compressed photo of the proof (optional) */ photo?: Blob | null }
export async function submitRequest(c: Ctx, sb: SupabaseClient, r: NewRequest): Promise<SolRequest> {
  allow(c);
  onlineGuard(c);
  const m = await c.db.solMembers.get(r.memberId); if (!m) throw new RepoError('not_a_member');
  const [f, members, requests] = await Promise.all([c.db.funds.get(m.fund_id), c.db.solMembers.where('fund_id').equals(m.fund_id).toArray(), c.db.solRequests.where('fund_id').equals(m.fund_id).toArray()]);
  if (!f) throw new RepoError('not_found');
  const ok = checkRequest({ fund: f, member: m, members, requests, event: r.event, eventDate: r.eventDate, description: r.description, amount: r.amount, today: haitiToday(nowMs(c)) });
  if (!ok.ok) throw new RepoError(ok.error);
  // photo first, into this business's private folder; the server checks the file really exists there
  let proofPath: string | null = null;
  if (r.photo) {
    proofPath = `${c.workspaceId}/${uuid()}.jpg`;
    const up = await sb.storage.from('sol-proofs').upload(proofPath, r.photo, { contentType: 'image/jpeg', upsert: false });
    if (up.error) { console.error('sol proof upload', up.error); throw new Error(/fetch|network/i.test(up.error.message) ? up.error.message : 'upload_failed'); }
  }
  const row = await call<SolRequest>(sb, 'sol_submit_request', { p_member: r.memberId, p_event: r.event, p_event_date: r.eventDate, p_description: r.description.trim(), p_amount_cents: r.amount, p_proof_note: r.proofNote.trim() || null, p_proof_path: proofPath });
  await c.db.solRequests.put(row);
  return row;
}
export async function verifyRequest(c: Ctx, sb: SupabaseClient, id: string, note: string): Promise<SolRequest> {
  allow(c, 'boss');
  onlineGuard(c);
  if (note.trim().length < 3) throw new RepoError('proof_note_required');
  const row = await call<SolRequest>(sb, 'sol_verify_request', { p_request: id, p_note: note.trim() });
  await c.db.solRequests.put(row);
  return row;
}
export async function vote(c: Ctx, sb: SupabaseClient, requestId: string, memberId: string, approve: boolean, note: string): Promise<SolRequest> {
  allow(c);
  onlineGuard(c);
  const row = await call<SolRequest>(sb, 'sol_vote', { p_request: requestId, p_member: memberId, p_approve: approve, p_note: note.trim() || null });
  const { data, error } = await sb.from('sol_votes').select('*').eq('request_id', requestId);
  if (!error) await c.db.solVotes.bulkPut((data ?? []) as SolVote[]);
  await c.db.solRequests.put(row);
  return row;
}
export async function cancelRequest(c: Ctx, sb: SupabaseClient, id: string, note: string): Promise<SolRequest> {
  allow(c, 'boss');
  onlineGuard(c);
  if (note.trim().length < 3) throw new RepoError('invalid_input');
  const row = await call<SolRequest>(sb, 'sol_cancel_request', { p_request: id, p_note: note.trim() });
  await c.db.solRequests.put(row);
  return row;
}
export async function payRequest(c: Ctx, sb: SupabaseClient, id: string): Promise<Transaction> {
  allow(c, 'boss');
  onlineGuard(c);
  const r = await c.db.solRequests.get(id); if (!r) throw new RepoError('not_found');
  const txs = await c.db.transactions.where('fund_id').equals(r.fund_id).toArray();
  if (r.status !== 'approved') throw new RepoError('wrong_status');
  if (fundBalance(txs, r.fund_id) < (r.amount_approved_cents ?? 0)) throw new RepoError('insufficient_balance');
  const tx = await call<Transaction>(sb, 'sol_pay_request', { p_request: id });
  await c.db.transaction('rw', c.db.transactions, c.db.solRequests, async () => {
    await c.db.transactions.put({ ...tx, sync: 'synced' });
    await c.db.solRequests.put({ ...r, status: 'paid', paid_tx_id: tx.id });
  });
  return tx;
}

/** Short-lived link to look at a proof photo (private bucket). */
export async function proofUrl(sb: SupabaseClient, path: string): Promise<string> {
  const { data, error } = await sb.storage.from('sol-proofs').createSignedUrl(path, 300);
  if (error || !data) throw error ?? new Error('not_found');
  return data.signedUrl;
}
