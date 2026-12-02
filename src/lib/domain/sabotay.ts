import type { Client, RuleError, SabotayGroup, SabotayHand, Transaction } from './types';
import type { Check } from './tikane';
import { reversedIds } from './ledger';
import { addPeriod } from './dates';
import { payoutFee } from './fees';

export const handsOf = (hands: SabotayHand[], groupId: string): SabotayHand[] => hands.filter((h) => h.group_id === groupId).sort((a, b) => a.position - b.position);
export const pot = (g: SabotayGroup, nHands: number): number => g.amount_cents * nHands;
export const dueDate = (g: SabotayGroup, cycle: number): string => addPeriod(g.start_date, cycle - 1, g.frequency, g.frequency_days);
export const groupStarted = (txs: Transaction[], groupId: string): boolean => txs.some((t) => t.group_id === groupId && t.type === 'contribution');

/** Rounds already paid out (a payout that was not reversed). */
export function paidCycles(txs: Transaction[], groupId: string): Set<number> {
  const rev = reversedIds(txs);
  return new Set(txs.filter((t) => t.group_id === groupId && t.type === 'payout' && t.cycle != null && !rev.has(t.id)).map((t) => t.cycle as number));
}
/** Current round = first position not yet paid out. null = Sabotay finished (or no hands yet). */
export function currentCycle(hands: SabotayHand[], txs: Transaction[], groupId: string): number | null {
  const paid = paidCycles(txs, groupId);
  for (const h of handsOf(hands, groupId)) if (!paid.has(h.position)) return h.position;
  return null;
}
export function contributedHands(txs: Transaction[], groupId: string, cycle: number): Set<string> {
  const rev = reversedIds(txs);
  return new Set(txs.filter((t) => t.group_id === groupId && t.type === 'contribution' && t.cycle === cycle && !rev.has(t.id)).map((t) => t.hand_id as string));
}

export function checkContribution(a: { group: SabotayGroup; hand: SabotayHand | undefined; client: Client | undefined; hands: SabotayHand[]; txs: Transaction[]; today: string }): Check<{ amount: number; cycle: number; done: number; total: number }> {
  const { group: g, hand, client } = a;
  if (!hand || !client) return { ok: false, error: 'hand_not_found' };
  if (g.end_date && a.today > g.end_date) return { ok: false, error: 'group_ended' };
  const cycle = currentCycle(a.hands, a.txs, g.id);
  if (cycle == null) return { ok: false, error: 'group_finished' };
  if (client.status !== 'active') return { ok: false, error: 'client_suspended' };
  const paid = contributedHands(a.txs, g.id, cycle);
  if (paid.has(hand.id)) return { ok: false, error: 'already_paid' };
  return { ok: true, amount: g.amount_cents, cycle, done: paid.size + 1, total: handsOf(a.hands, g.id).length };
}

export function checkPayout(a: { group: SabotayGroup; hands: SabotayHand[]; txs: Transaction[] }): Check<{ amount: number; cycle: number; hand: SabotayHand; fee: number }> {
  const hands = handsOf(a.hands, a.group.id);
  const cycle = currentCycle(a.hands, a.txs, a.group.id);
  if (cycle == null) return { ok: false, error: 'group_finished' };
  if (contributedHands(a.txs, a.group.id, cycle).size < hands.length) return { ok: false, error: 'contributions_missing' };
  const amount = pot(a.group, hands.length);
  return { ok: true, amount, cycle, hand: hands[cycle - 1], fee: payoutFee(a.group, amount, a.group.amount_cents) };
}

export function checkAddHands(a: { group: SabotayGroup; client: Client; count: number; position?: number; nHands: number; started: boolean; today: string }): { ok: true } | { ok: false; error: RuleError } {
  if (a.group.end_date && a.today > a.group.end_date) return { ok: false, error: 'group_ended' };
  if (a.client.status !== 'active') return { ok: false, error: 'client_suspended' };
  if (!(Number.isInteger(a.count) && a.count >= 1 && a.count <= 20)) return { ok: false, error: 'invalid_count' };
  if (a.started) return { ok: false, error: 'group_started' };
  if (a.position !== undefined && !(Number.isInteger(a.position) && a.position >= 1 && a.position <= a.nHands + 1)) return { ok: false, error: 'invalid_position' };
  return { ok: true };
}

/** Swap with the neighbour. Already-paid positions are locked. */
export function checkMoveHand(a: { hands: SabotayHand[]; txs: Transaction[]; groupId: string; handId: string; dir: -1 | 1 }): { ok: true; to: number } | { ok: false; error: RuleError } {
  const hands = handsOf(a.hands, a.groupId), h = hands.find((x) => x.id === a.handId);
  if (!h) return { ok: false, error: 'hand_not_found' };
  const cycle = currentCycle(a.hands, a.txs, a.groupId);
  const paid = cycle == null ? hands.length : cycle - 1, to = h.position + a.dir;
  if (h.position <= paid || to <= paid || to > hands.length) return { ok: false, error: 'position_locked' };
  return { ok: true, to };
}
