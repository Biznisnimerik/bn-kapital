import type { SupabaseClient } from '@supabase/supabase-js';
import type { BnkDB } from './db';
import type { Transaction } from '../domain/types';

export interface FlushResult { sent: number; failed: number; offline: boolean }
const NETWORK = /failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout/i;
export const isNetworkError = (e: unknown): boolean => NETWORK.test(String((e as { message?: string })?.message ?? e));
const errMsg = (e: unknown): string => String((e as { message?: string })?.message ?? e);

/** Replace the provisional local row by the row the server confirmed (final receipt number + verify code). */
async function confirm(db: BnkDB, localId: string, server: Transaction) {
  await db.transaction('rw', db.transactions, async () => {
    await db.transactions.delete(localId);
    await db.transactions.put({ ...server, sync: 'synced' });
  });
}

/** Push the outbox in order. Network error: stop and keep everything (retry later). Server rejection: flag that item and continue. */
export async function flush(sb: SupabaseClient, db: BnkDB): Promise<FlushResult> {
  let sent = 0, failed = 0;
  const items = await db.outbox.where('failed').equals(0).sortBy('seq');
  for (const it of items) {
    try {
      if (it.kind === 'upsert') {
        const { error } = await sb.from(it.table as string).upsert(it.payload as never, it.ignoreDuplicates ? { ignoreDuplicates: true } : undefined);
        if (error) throw error;
      } else {
        const { data, error } = await sb.rpc(it.fn as string, it.payload as never);
        if (error) throw error;
        if (it.txId && data) await confirm(db, it.txId, data as Transaction);
      }
      await db.outbox.delete(it.seq as number);
      sent++;
    } catch (e) {
      if (isNetworkError(e)) return { sent, failed, offline: true };
      await db.outbox.update(it.seq as number, { failed: 1, error: errMsg(e), attempts: it.attempts + 1 });
      if (it.txId) await db.transactions.update(it.txId, { sync: 'failed', sync_error: errMsg(e) });
      failed++;
    }
  }
  return { sent, failed, offline: false };
}

const PAGE = 1000;
/** Rows committed late can carry a slightly older timestamp: always re-read a small window (bulkPut is idempotent). */
export const OVERLAP_MS = 5 * 60_000;
const back = (iso: string) => new Date(Math.max(0, Date.parse(iso) - OVERLAP_MS)).toISOString();
const EPOCH = '1970-01-01T00:00:00Z';
const missingColumn = (e: unknown) => /column .*does not exist|42703/i.test(String((e as { message?: string; code?: string })?.message ?? '') + String((e as { code?: string })?.code ?? ''));

const missingTable = (e: unknown) => /PGRST205|42P01|does not exist|schema cache/i.test(String((e as { message?: string })?.message ?? '') + String((e as { code?: string })?.code ?? ''));

/** Read only the rows changed since the last pull (updated_at cursor per table). Falls back to a full read on a server without updated_at. */
async function pullTable(sb: SupabaseClient, db: BnkDB, table: string, store: { bulkPut: (rows: never[]) => Promise<unknown> }): Promise<void> {
  const key = 'cur_' + table;
  let cursor = ((await db.meta.get(key))?.value as string) ?? EPOCH;
  let from = back(cursor);
  for (;;) {
    const { data, error } = await sb.from(table).select('*').gte('updated_at', from).order('updated_at').limit(PAGE);
    if (error) {
      if (!missingColumn(error)) throw error;
      const all = await sb.from(table).select('*');
      if (all.error) throw all.error;
      await store.bulkPut((all.data ?? []) as never[]);
      return;
    }
    const rows = (data ?? []) as Array<{ updated_at: string }>;
    if (rows.length) { await store.bulkPut(rows as never[]); const last = rows[rows.length - 1].updated_at; if (last > cursor) cursor = last; }
    if (rows.length < PAGE) break;
    // next page: from the last timestamp (a full page sharing one timestamp moves 1 ms past it, never loops)
    const last = rows[rows.length - 1].updated_at;
    from = last === rows[0].updated_at ? new Date(Date.parse(last) + 1).toISOString() : last;
  }
  await db.meta.put({ key, value: cursor });
}

/** Refresh local data from the server. Skipped while local changes are waiting (never overwrite unsent work). */
export async function pull(sb: SupabaseClient, db: BnkDB): Promise<{ skipped: boolean }> {
  if ((await db.outbox.where('failed').equals(0).count()) > 0) return { skipped: true };
  const small: Array<[string, { bulkPut: (rows: never[]) => Promise<unknown> }]> = [['clients', db.clients], ['tikane_sessions', db.sessions], ['tikane_members', db.members], ['sabotay_groups', db.groups], ['sabotay_hands', db.hands]];
  for (const [table, store] of small) await pullTable(sb, db, table, store);
  // Kès Solidarite: tables exist only once the 20261203090000 migration ran (an older server is skipped, never an error)
  const sol: Array<[string, { bulkPut: (rows: never[]) => Promise<unknown> }]> = [['sol_funds', db.funds], ['sol_members', db.solMembers], ['sol_requests', db.solRequests], ['sol_votes', db.solVotes],
    ['loans', db.loans], ['loan_installments', db.installments], ['loan_penalties', db.penalties],
    ['sav_accounts', db.savAccounts], ['sav_interest', db.savInterest]];
  for (const [table, store] of sol) {
    try { await pullTable(sb, db, table, store); }
    catch (e) { if (!missingTable(e)) throw e; }
  }
  let cursor = ((await db.meta.get('tx_cursor'))?.value as string) ?? EPOCH;
  let from = back(cursor);
  for (;;) {
    const { data, error } = await sb.from('transactions').select('*').gte('created_at', from).order('created_at').limit(PAGE);
    if (error) throw error;
    const rows = (data ?? []) as Transaction[];
    if (rows.length) { await db.transactions.bulkPut(rows.map((r) => ({ ...r, sync: 'synced' as const }))); const last = rows[rows.length - 1].created_at; if (last > cursor) cursor = last; }
    if (rows.length < PAGE) break;
    from = rows[rows.length - 1].created_at === rows[0].created_at ? new Date(Date.parse(rows[0].created_at) + 1).toISOString() : rows[rows.length - 1].created_at;
  }
  await db.meta.put({ key: 'tx_cursor', value: cursor });
  const confirmed = new Set((await db.transactions.where('sync').equals('synced').toArray()).map((t) => t.client_ref).filter(Boolean) as string[]);
  const stale = (await db.transactions.where('sync').equals('pending').toArray()).filter((t) => confirmed.has(t.id)).map((t) => t.id);
  if (stale.length) await db.transactions.bulkDelete(stale);
  return { skipped: false };
}
