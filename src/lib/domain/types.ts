export type Currency = 'HTG' | 'USD';
export type PlanCode = 'free' | 'basic' | 'plus';
export type Frequency = 'daily' | 'weekly' | 'monthly' | 'custom';
export type FeeKind = 'none' | 'fixed' | 'percent' | 'deposits';
export interface Fee { fee_kind?: FeeKind; fee_value?: number }
export type TxType = 'deposit' | 'withdrawal' | 'contribution' | 'payout' | 'reversal';

export interface Workspace { id: string; owner_id: string; business_name: string; plan: PlanCode; trial_ends_at: string; plan_expires_at: string | null; receipt_seq: number; created_at: string;
  /** printed in the receipt header */ phone?: string | null; address?: string | null; /** set by the platform admin: read-only */ suspended?: boolean;
  /** message from the platform admin to this business (shown in a banner) */ admin_message?: string | null }
export interface PlanRow { code: PlanCode; name: string; price_htg: number; max_tikane_month: number; max_sabotay_month: number; offline_enabled: boolean; participant_links: boolean }
export interface Client { id: string; workspace_id: string; name: string; phone: string | null; note: string | null; status: 'active' | 'suspended'; created_at: string; address?: string | null }
export interface TikaneSession {
  id: string; workspace_id: string; name: string; kind: 'fixed' | 'increasing'; base_cents: number; currency: Currency;
  deposits_target: number; frequency: Frequency; frequency_days: number | null; start_date: string; end_date: string | null;
  withdrawal_policy: 'any' | 'completed' | 'date'; withdrawal_date: string | null; rules: string; created_at: string; fee_kind?: FeeKind; fee_value?: number; updated_at?: string;
}
export interface TikaneMember { id: string; workspace_id: string; session_id: string; client_id: string; created_at: string }
export interface SabotayGroup { id: string; workspace_id: string; name: string; amount_cents: number; currency: Currency; frequency: Frequency; frequency_days: number | null; start_date: string; end_date: string | null; rules: string; created_at: string; fee_kind?: FeeKind; fee_value?: number; updated_at?: string }
export interface SabotayHand { id: string; workspace_id: string; group_id: string; client_id: string; position: number; created_at: string }
export interface Transaction {
  id: string; workspace_id: string; client_id: string; type: TxType; currency: Currency; amount_cents: number; effect_cents: number;
  /** organizer fee kept on this deposit / payout (0 when none) */ fee_cents?: number;
  session_id: string | null; group_id: string | null; hand_id: string | null; cycle: number | null; reverses_id: string | null;
  note: string | null; occurred_at: string; created_at: string; client_ref: string | null; receipt_no: string; verify_code: string | null;
  balance_after_cents: number | null; progress_done: number | null; progress_total: number | null;
  /** local-only: pending = not yet confirmed by the server */
  sync?: 'pending' | 'synced' | 'failed'; sync_error?: string;
}
/** Error codes shared with the SQL function record_transaction */
export type RuleError =
  | 'session_ended' | 'client_suspended' | 'deposits_complete' | 'wrong_amount' | 'withdrawal_not_allowed'
  | 'insufficient_balance' | 'invalid_amount' | 'not_a_member' | 'workspace_readonly' | 'quota_exceeded'
  | 'original_not_found' | 'already_reversed' | 'cannot_reverse_a_reversal' | 'balance_too_low'
  | 'contributions_missing' | 'already_paid' | 'group_finished' | 'group_started' | 'group_ended' | 'position_locked'
  | 'invalid_count' | 'invalid_position' | 'hand_not_found' | 'group_not_found' | 'reverse_payout_first' | 'invalid_fee';
