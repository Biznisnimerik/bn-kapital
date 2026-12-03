import Dexie, { type Table } from 'dexie';
import type { Installment, Loan, LoanPenalty } from '../domain/loans';
import type { SavAccount, SavInterest } from '../domain/savings';
import type { Client, SabotayGroup, SabotayHand, SolFund, SolMember, SolRequest, SolVote, TikaneMember, TikaneSession, Transaction } from '../domain/types';

export interface OutboxItem {
  seq?: number; kind: 'upsert' | 'rpc'; table?: string; /** INSERT ... ON CONFLICT DO NOTHING (append-only tables the user can't UPDATE) */ ignoreDuplicates?: boolean; fn?: string; payload: unknown;
  /** local provisional transaction waiting for this call */ txId?: string;
  attempts: number; failed: 0 | 1; error?: string; created_at: number;
}

/** One local database per signed-in user, so two organizers on one phone never mix data. */
export class BnkDB extends Dexie {
  clients!: Table<Client, string>;
  sessions!: Table<TikaneSession, string>;
  members!: Table<TikaneMember, string>;
  groups!: Table<SabotayGroup, string>;
  hands!: Table<SabotayHand, string>;
  transactions!: Table<Transaction, string>;
  funds!: Table<SolFund, string>;
  solMembers!: Table<SolMember, string>;
  solRequests!: Table<SolRequest, string>;
  solVotes!: Table<SolVote, string>;
  loans!: Table<Loan, string>;
  installments!: Table<Installment, string>;
  penalties!: Table<LoanPenalty, string>;
  savAccounts!: Table<SavAccount, string>;
  savInterest!: Table<SavInterest, string>;
  outbox!: Table<OutboxItem, number>;
  meta!: Table<{ key: string; value: unknown }, string>;
  constructor(name: string) {
    super(name);
    this.version(1).stores({
      clients: 'id, workspace_id, name',
      sessions: 'id, workspace_id',
      members: 'id, session_id, client_id',
      transactions: 'id, client_id, session_id, occurred_at, client_ref, sync',
      outbox: '++seq, failed',
      meta: 'key'
    });
    this.version(2).stores({
      groups: 'id, workspace_id',
      hands: 'id, group_id, client_id',
      transactions: 'id, client_id, session_id, group_id, occurred_at, client_ref, sync'
    });
    // Kès Solidarite
    this.version(3).stores({
      funds: 'id, workspace_id',
      solMembers: 'id, fund_id, client_id',
      solRequests: 'id, fund_id, member_id, status',
      solVotes: 'id, request_id',
      transactions: 'id, client_id, session_id, group_id, fund_id, occurred_at, client_ref, sync'
    });
    // Mikwo-kredi
    this.version(4).stores({
      loans: 'id, client_id, status',
      installments: 'id, loan_id',
      penalties: 'id, loan_id',
      transactions: 'id, client_id, session_id, group_id, fund_id, loan_id, occurred_at, client_ref, sync'
    });
    // Epay
    this.version(5).stores({
      savAccounts: 'id, client_id, status',
      savInterest: 'id, account_id',
      transactions: 'id, client_id, session_id, group_id, fund_id, loan_id, sav_account_id, occurred_at, client_ref, sync'
    });
  }
}
let current: BnkDB | null = null;
export const openDb = (userId: string): BnkDB => (current = new BnkDB(`bnk-${userId}`));
export const getDb = (): BnkDB => { if (!current) throw new Error('db_not_open'); return current; };
