export type Currency = 'HTG' | 'USD';
export type PlanCode = 'free' | 'basic' | 'pro' | 'plus';
/** owner: everything · manager: every operation, not billing/team · agent: money in only · viewer: read only */
export type Role = 'owner' | 'manager' | 'agent' | 'viewer';
export type Frequency = 'daily' | 'weekly' | 'monthly' | 'custom';
export type FeeKind = 'none' | 'fixed' | 'percent' | 'deposits';
export interface Fee { fee_kind?: FeeKind; fee_value?: number }
export type TxType = 'deposit' | 'withdrawal' | 'contribution' | 'payout' | 'reversal' | 'sol_in' | 'sol_aid' | 'loan_out' | 'loan_in' | 'sav_in' | 'sav_out' | 'sav_int';
/** Modules a business can run (menu after sign-in). Only AVAILABLE_MODULES can be chosen today. */
export type ModuleCode = 'tikane' | 'sabotay' | 'kredi' | 'epay' | 'ekonomi' | 'solidarite';

export interface Workspace { id: string; owner_id: string; business_name: string; plan: PlanCode; trial_ends_at: string; plan_expires_at: string | null; receipt_seq: number; created_at: string;
  /** printed in the receipt header */ phone?: string | null; address?: string | null; /** set by the platform admin: read-only */ suspended?: boolean;
  /** message from the platform admin to this business (shown in a banner) */ admin_message?: string | null;
  /** null = not chosen yet: the module menu is shown first */ modules?: ModuleCode[] | null;
  /** storage path of the business logo (bucket biz-logos) */ logo_path?: string | null;
  /** the owner asked Biznis Nimerik to delete the account (Paramèt), null = no request */ deletion_requested_at?: string | null }
export interface PlanRow { code: PlanCode; name: string; price_htg: number; max_tikane_month: number; max_sabotay_month: number; offline_enabled: boolean; participant_links: boolean; /** Basic = 1, others = all */ max_modules?: number;
  /** written by the platform admin, per language (empty = the app lists the limits) */ features?: Partial<Record<'ht' | 'fr' | 'en', string[]>>; tagline?: Partial<Record<'ht' | 'fr' | 'en', string>>; recommended?: boolean;
  /** open items allowed inside a module (null = no limit) */ max_sol_funds?: number | null; max_loans?: number | null; max_epay?: number | null; max_goals?: number | null;
  /** people who can sign in to the business, owner included (null = no limit) */ max_users?: number | null }
export interface Client { id: string; workspace_id: string; name: string; phone: string | null; note: string | null; status: 'active' | 'suspended'; created_at: string; address?: string | null; erased_at?: string | null }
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
  /** Kès Solidarite */ fund_id?: string | null; sol_request_id?: string | null;
  /** Mikwo-kredi: loan, and how a repayment was split (set by the server) */ loan_id?: string | null; loan_principal_cents?: number | null; loan_interest_cents?: number | null; loan_penalty_cents?: number | null;
  /** Epay */ sav_account_id?: string | null;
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
  | 'invalid_count' | 'invalid_position' | 'hand_not_found' | 'group_not_found' | 'reverse_payout_first' | 'invalid_fee' | 'aid_cannot_be_reversed' | 'cancel_loan_instead' | 'reverse_last_payment_first' | 'interest_cannot_be_reversed';

// ---------------------------------------------------------------- Kès Solidarite
export type SolEvent = 'deces' | 'maladi' | 'aksidan' | 'dife' | 'katastwof' | 'nesans' | 'lekol' | 'lot';
export type SolRole = 'member' | 'president' | 'treasurer' | 'secretary' | 'controller';
export type SolStatus = 'submitted' | 'verified' | 'approved' | 'rejected' | 'paid' | 'cancelled';
export interface SolFund { id: string; workspace_id: string; name: string; currency: Currency; contribution_cents: number; frequency: Frequency; frequency_days: number | null;
  start_date: string; end_date: string | null; waiting_days: number; approvals_required: number; max_aid_cents: number | null; events: SolEvent[]; rules: string; created_at: string; updated_at?: string }
export interface SolMember { id: string; workspace_id: string; fund_id: string; client_id: string; role: SolRole; joined_on: string; status: 'active' | 'left'; created_at: string; updated_at?: string }
export interface SolRequest { id: string; workspace_id: string; fund_id: string; member_id: string; client_id: string; event: SolEvent; event_date: string; description: string;
  amount_requested_cents: number; proof_note: string | null; proof_path?: string | null; status: SolStatus; verified_at: string | null; verify_note: string | null; amount_approved_cents: number | null;
  decided_at: string | null; decision_note: string | null; paid_tx_id: string | null; created_at: string; updated_at?: string }
export interface SolVote { id: string; workspace_id: string; request_id: string; member_id: string; approve: boolean; note: string | null; created_at: string; updated_at?: string }
