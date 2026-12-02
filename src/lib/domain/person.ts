import type { Currency, SabotayGroup, SabotayHand, TikaneMember, TikaneSession, Transaction } from './types';
import { activeDeposits, balance, memberFees, reversedIds } from './ledger';
import { isLate, nextDueDate } from './tikane';
import { currentCycle, dueDate, handsOf, paidCycles, contributedHands, pot } from './sabotay';
import { payoutFee } from './fees';

/**
 * Everything one person has with the business, Ti Kane AND Sabotay, from the same ledger:
 * a person can be in one service, the other, or both — one record, one history, full transparency.
 */
export interface TkAccount { session: TikaneSession; done: number; target: number; balance: number; fees: number; nextDue: string | null; late: boolean; complete: boolean }
export interface SbHand { hand: SabotayHand; position: number; received: boolean; receivesNow: boolean; date: string; netPayout: number }
export interface SbAccount { group: SabotayGroup; hands: SbHand[]; round: number | null; totalHands: number; paidThisRound: number; owedThisRound: number; contributed: number; received: number }
export interface PersonTotals { saved: number; tkFees: number; contributed: number; received: number }

export function personAccounts(a: { clientId: string; sessions: TikaneSession[]; members: TikaneMember[]; groups: SabotayGroup[]; hands: SabotayHand[]; txs: Transaction[]; today: string }) {
  const rev = reversedIds(a.txs);
  const live = (t: Transaction) => t.type !== 'reversal' && !rev.has(t.id);

  const tikane: TkAccount[] = a.members.filter((m) => m.client_id === a.clientId).flatMap((m) => {
    const s = a.sessions.find((x) => x.id === m.session_id); if (!s) return [];
    const done = activeDeposits(a.txs, s.id, a.clientId).length, complete = done >= s.deposits_target;
    return [{ session: s, done, target: s.deposits_target, balance: balance(a.txs, s.id, a.clientId), fees: memberFees(a.txs, s.id, a.clientId),
      nextDue: complete ? null : nextDueDate(s, done), late: isLate(s, done, a.today), complete }];
  });

  const sabotay: SbAccount[] = a.groups.filter((g) => a.hands.some((h) => h.group_id === g.id && h.client_id === a.clientId)).map((g) => {
    const all = handsOf(a.hands, g.id), round = currentCycle(a.hands, a.txs, g.id), paid = paidCycles(a.txs, g.id);
    const potC = pot(g, all.length), net = potC - payoutFee(g, potC, g.amount_cents);
    const mine = all.filter((h) => h.client_id === a.clientId);
    const collected = round ? contributedHands(a.txs, g.id, round) : new Set<string>();
    const gtx = a.txs.filter((t) => t.group_id === g.id && t.client_id === a.clientId && live(t));
    return {
      group: g, round, totalHands: all.length,
      hands: mine.map((h) => ({ hand: h, position: h.position, received: paid.has(h.position), receivesNow: round === h.position, date: dueDate(g, h.position), netPayout: net })),
      paidThisRound: round ? mine.filter((h) => collected.has(h.id)).length : 0,
      owedThisRound: round ? mine.filter((h) => !collected.has(h.id)).length * g.amount_cents : 0,
      contributed: gtx.filter((t) => t.type === 'contribution').reduce((s, t) => s + t.amount_cents, 0),
      received: gtx.filter((t) => t.type === 'payout').reduce((s, t) => s + t.amount_cents - (t.fee_cents ?? 0), 0)
    };
  });

  const totals: Record<Currency, PersonTotals> = { HTG: { saved: 0, tkFees: 0, contributed: 0, received: 0 }, USD: { saved: 0, tkFees: 0, contributed: 0, received: 0 } };
  for (const t of tikane) { totals[t.session.currency].saved += t.balance; totals[t.session.currency].tkFees += t.fees; }
  for (const s of sabotay) { totals[s.group.currency].contributed += s.contributed; totals[s.group.currency].received += s.received; }

  const history = a.txs.filter((t) => t.client_id === a.clientId).sort((x, y) => y.occurred_at.localeCompare(x.occurred_at));
  return { tikane, sabotay, totals, history, reversed: rev };
}
