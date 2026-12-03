import type { Currency, SolEvent, SolFund, SolMember, SolRequest, SolVote, Transaction } from './types';
import { reversedIds } from './ledger';
import { haitiToday } from './dates';

/** Kès Solidarite rules. Same rules as the SQL functions sol_* (supabase/migrations/20261203090000_modules_solidarity.sql). */
export const SOL_EVENTS: SolEvent[] = ['deces', 'maladi', 'aksidan', 'dife', 'katastwof', 'nesans', 'lekol', 'lot'];
export const COMMITTEE_ROLES = ['president', 'treasurer', 'secretary', 'controller'] as const;
export const isCommittee = (m: SolMember): boolean => m.role !== 'member' && m.status === 'active';

const fundTx = (txs: Transaction[], fundId: string) => txs.filter((t) => t.fund_id === fundId);
/** Money the fund holds now (contributions - help paid, reversals included). */
export const fundBalance = (txs: Transaction[], fundId: string): number => fundTx(txs, fundId).reduce((a, t) => a + t.effect_cents, 0);

/** Contributions of one member that were not reversed. */
export function memberContributions(txs: Transaction[], fundId: string, clientId: string): Transaction[] {
  const rev = reversedIds(txs);
  return txs.filter((t) => t.fund_id === fundId && t.client_id === clientId && t.type === 'sol_in' && !rev.has(t.id));
}

/** Number of contribution periods due from `since` to `today` (inclusive of the first period). */
export function periodsDue(fund: SolFund, since: string, today: string): number {
  const start = since > fund.start_date ? since : fund.start_date;
  const end = fund.end_date && fund.end_date < today ? fund.end_date : today;
  if (end < start) return 0;
  const days = Math.round((Date.parse(end) - Date.parse(start)) / 864e5);
  switch (fund.frequency) {
    case 'daily': return days + 1;
    case 'weekly': return Math.floor(days / 7) + 1;
    case 'custom': return Math.floor(days / (fund.frequency_days ?? 1)) + 1;
    case 'monthly': {
      const [y1, m1, d1] = start.split('-').map(Number), [y2, m2, d2] = end.split('-').map(Number);
      return (y2 - y1) * 12 + (m2 - m1) + (d2 >= d1 ? 1 : 0);
    }
  }
}
/** Up to date (a jou) or how many contributions are late. Information for the committee: it does not block a request. */
export function arrears(fund: SolFund, member: SolMember, txs: Transaction[], today: string): number {
  return Math.max(0, periodsDue(fund, member.joined_on, today) - memberContributions(txs, fund.id, member.client_id).length);
}

/** Day from which the member may ask for help (waiting period, "karans"). */
export const eligibleFrom = (fund: SolFund, m: SolMember): string =>
  new Date(Date.parse(m.joined_on) + fund.waiting_days * 864e5).toISOString().slice(0, 10);

export type SolCheck = { ok: true } | { ok: false; error: 'member_left' | 'account_closed' | 'event_not_covered' | 'waiting_period' | 'invalid_input' | 'invalid_amount' | 'above_max_aid' | 'request_open' | 'committee_too_small' };
export function checkRequest(a: { fund: SolFund; member: SolMember; members: SolMember[]; requests: SolRequest[]; event: SolEvent; eventDate: string; description: string; amount: number; today: string }): SolCheck {
  const { fund, member } = a;
  if (member.status !== 'active') return { ok: false, error: 'member_left' };
  if (fund.end_date && a.today > fund.end_date) return { ok: false, error: 'account_closed' };
  if (!fund.events.includes(a.event)) return { ok: false, error: 'event_not_covered' };
  if (a.today < eligibleFrom(fund, member)) return { ok: false, error: 'waiting_period' };
  if (!a.eventDate || a.eventDate > a.today || Date.parse(a.today) - Date.parse(a.eventDate) > 180 * 864e5 || a.description.trim().length < 3) return { ok: false, error: 'invalid_input' };
  if (!(a.amount > 0)) return { ok: false, error: 'invalid_amount' };
  if (fund.max_aid_cents && a.amount > fund.max_aid_cents) return { ok: false, error: 'above_max_aid' };
  if (a.requests.some((r) => r.member_id === member.id && ['submitted', 'verified', 'approved'].includes(r.status))) return { ok: false, error: 'request_open' };
  if (a.members.filter((m) => m.fund_id === fund.id && isCommittee(m) && m.client_id !== member.client_id).length < fund.approvals_required) return { ok: false, error: 'committee_too_small' };
  return { ok: true };
}

/** Committee members who may still vote on a request (never the person helped, never twice). */
export function voters(req: SolRequest, members: SolMember[], votes: SolVote[]): SolMember[] {
  const voted = new Set(votes.filter((v) => v.request_id === req.id).map((v) => v.member_id));
  return members.filter((m) => m.fund_id === req.fund_id && isCommittee(m) && m.client_id !== req.client_id && !voted.has(m.id));
}
export function tally(req: SolRequest, votes: SolVote[]): { yes: number; no: number } {
  const v = votes.filter((x) => x.request_id === req.id);
  return { yes: v.filter((x) => x.approve).length, no: v.filter((x) => !x.approve).length };
}

/** Report for one fund over a period [from, to] (Haiti dates): money in, money out, by event, by month. */
export interface SolReport { currency: Currency; opening: number; contributions: number; reversals: number; aid: number; closing: number;
  byEvent: { event: SolEvent; count: number; amount: number }[]; requests: Record<SolRequest['status'], number> }
export function solReport(fund: SolFund, txs: Transaction[], requests: SolRequest[], from: string, to: string): SolReport {
  const day = (t: Transaction) => haitiToday(Date.parse(t.occurred_at));
  const mine = fundTx(txs, fund.id);
  const before = mine.filter((t) => day(t) < from), inside = mine.filter((t) => day(t) >= from && day(t) <= to);
  const sum = (xs: Transaction[]) => xs.reduce((a, t) => a + t.effect_cents, 0);
  const opening = sum(before);
  const contributions = inside.filter((t) => t.type === 'sol_in').reduce((a, t) => a + t.amount_cents, 0);
  const reversals = inside.filter((t) => t.type === 'reversal').reduce((a, t) => a + t.effect_cents, 0);
  const aid = inside.filter((t) => t.type === 'sol_aid').reduce((a, t) => a + t.amount_cents, 0);
  const paidIn = new Map(inside.filter((t) => t.type === 'sol_aid' && t.sol_request_id).map((t) => [t.sol_request_id as string, t.amount_cents]));
  const byEvent = new Map<SolEvent, { event: SolEvent; count: number; amount: number }>();
  for (const r of requests) {
    const amt = paidIn.get(r.id); if (amt === undefined) continue;
    const e = byEvent.get(r.event) ?? { event: r.event, count: 0, amount: 0 };
    e.count++; e.amount += amt; byEvent.set(r.event, e);
  }
  const counts = { submitted: 0, verified: 0, approved: 0, rejected: 0, paid: 0, cancelled: 0 };
  for (const r of requests) if (r.fund_id === fund.id) counts[r.status]++;
  return { currency: fund.currency, opening, contributions, reversals, aid, closing: opening + contributions + reversals - aid,
    byEvent: [...byEvent.values()].sort((a, b) => b.amount - a.amount), requests: counts };
}
