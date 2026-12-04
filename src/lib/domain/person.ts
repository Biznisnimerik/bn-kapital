import type { Currency, ModuleCode, SabotayGroup, SabotayHand, SolFund, SolMember, SolRequest, TikaneMember, TikaneSession, Transaction } from './types';
import { activeDeposits, balance, memberFees, reversedIds } from './ledger';
import { isLate, nextDueDate } from './tikane';
import { currentCycle, dueDate, handsOf, paidCycles, contributedHands, pot } from './sabotay';
import { payoutFee } from './fees';
import { arrears, memberContributions } from './solidarity';
import { creditProfile, loanState, type CreditProfile, type Installment, type Loan, type LoanPenalty, type LoanState } from './loans';
import { goalProgress, isGoal, savBalance, type GoalProgress, type SavAccount } from './savings';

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

// ---------------------------------------------------------------- 360° profile: every service one person uses

export interface KesAccount { fund: SolFund; member: SolMember; contributions: number; contributed: number; late: number; requests: number; open: number; aid: number }
export interface LoanAccount { loan: Loan; state: LoanState }
export interface SavRow { account: SavAccount; balance: number }
export interface GoalRow extends SavRow { progress: GoalProgress }
/** Per currency: what the business holds for the person (assets) and what the person owes (loans). */
export interface Totals360 { held: number; owed: number; sbIn: number; sbOut: number; kesIn: number; kesAid: number }

/** Which module a transaction belongs to (one ledger, many services). */
export function txModule(t: Transaction, sav: Pick<SavAccount, 'id' | 'kind'>[]): ModuleCode | null {
  if (t.session_id) return 'tikane';
  if (t.group_id) return 'sabotay';
  if (t.fund_id) return 'solidarite';
  if (t.loan_id) return 'kredi';
  if (t.sav_account_id) return sav.find((a) => a.id === t.sav_account_id)?.kind === 'goal' ? 'ekonomi' : 'epay';
  return null;
}

/**
 * The 360° file of one person: Ti Kanè, Sabotay, Kès Solidarite, loans, Epay and goals, plus the credit history
 * indicator. Pure function, same ledger as every other screen, so the numbers always agree.
 */
export function person360(a: {
  clientId: string; sessions: TikaneSession[]; members: TikaneMember[]; groups: SabotayGroup[]; hands: SabotayHand[]; txs: Transaction[];
  funds: SolFund[]; solMembers: SolMember[]; solRequests: SolRequest[]; loans: Loan[]; installments: Installment[]; penalties: LoanPenalty[];
  savAccounts: SavAccount[]; today: string;
}) {
  const base = personAccounts(a);
  const rev = base.reversed;
  const id = a.clientId;

  const kes: KesAccount[] = a.solMembers.filter((m) => m.client_id === id).flatMap((m) => {
    const fund = a.funds.find((f) => f.id === m.fund_id); if (!fund) return [];
    const contribs = memberContributions(a.txs, fund.id, id);
    const reqs = a.solRequests.filter((r) => r.fund_id === fund.id && r.client_id === id);
    const aid = a.txs.filter((t) => t.fund_id === fund.id && t.client_id === id && t.type === 'sol_aid' && !rev.has(t.id)).reduce((s, t) => s + t.amount_cents, 0);
    return [{ fund, member: m, contributions: contribs.length, contributed: contribs.reduce((s, t) => s + t.amount_cents, 0),
      late: m.status === 'active' ? arrears(fund, m, a.txs, a.today) : 0, requests: reqs.length,
      open: reqs.filter((r) => r.status === 'submitted' || r.status === 'verified' || r.status === 'approved').length, aid }];
  });

  const order = { active: 0, paid: 1, written_off: 2, cancelled: 3 } as Record<string, number>;
  const loans: LoanAccount[] = a.loans.filter((l) => l.client_id === id)
    .map((loan) => ({ loan, state: loanState(loan, a.installments, a.penalties, a.txs, a.today) }))
    .sort((x, y) => (order[x.loan.status] ?? 9) - (order[y.loan.status] ?? 9) || y.loan.created_at.localeCompare(x.loan.created_at));
  const guarantees = a.loans.filter((l) => l.guarantor_client_id === id && l.status === 'active').length;

  const mineSav = a.savAccounts.filter((s) => s.client_id === id);
  const epay: SavRow[] = mineSav.filter((s) => !isGoal(s)).map((account) => ({ account, balance: savBalance(a.txs, account.id) }));
  const goals: GoalRow[] = mineSav.filter(isGoal).map((account) => { const balance = savBalance(a.txs, account.id); return { account, balance, progress: goalProgress(account, balance, a.today) }; });

  const credit: CreditProfile = creditProfile(id, a.loans, a.installments, a.penalties, a.txs, a.today);

  const zero = (): Totals360 => ({ held: 0, owed: 0, sbIn: 0, sbOut: 0, kesIn: 0, kesAid: 0 });
  const totals: Record<Currency, Totals360> = { HTG: zero(), USD: zero() };
  for (const t of base.tikane) totals[t.session.currency].held += t.balance;
  for (const s of base.sabotay) { totals[s.group.currency].sbIn += s.contributed; totals[s.group.currency].sbOut += s.received; }
  for (const k of kes) { totals[k.fund.currency].kesIn += k.contributed; totals[k.fund.currency].kesAid += k.aid; }
  for (const l of loans) if (l.loan.status === 'active') totals[l.loan.currency].owed += Math.max(0, l.state.remaining);
  for (const s of [...epay, ...goals]) if (s.account.status === 'active') totals[s.account.currency].held += s.balance;

  const used: ModuleCode[] = [];
  if (base.tikane.length) used.push('tikane');
  if (base.sabotay.length) used.push('sabotay');
  if (kes.length) used.push('solidarite');
  if (loans.length) used.push('kredi');
  if (epay.length) used.push('epay');
  if (goals.length) used.push('ekonomi');

  // loans the person guarantees are not theirs: their history keeps only their own transactions
  return { ...base, kes, loans, guarantees, epay, goals, credit, totals360: totals, used };
}
