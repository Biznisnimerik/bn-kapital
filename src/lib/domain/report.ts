import type { Client, Currency, SabotayGroup, SabotayHand, TikaneMember, TikaneSession, Transaction } from './types';
import { activeDeposits, balance, reversedIds } from './ledger';
import { currentCycle, handsOf, pot } from './sabotay';
import { haitiToday } from './dates';

/** Period in Haiti dates, inclusive. null bounds = open. */
export interface Period { from: string | null; to: string | null }
export interface Totals { deposits: number; withdrawals: number; contributions: number; payouts: number; fees: number; count: number }
export interface SessionRow { name: string; currency: Currency; members: number; target: number; collected: number; withdrawn: number; fees: number; balance: number; complete: number }
export interface MemberRow { session: string; person: string; currency: Currency; done: number; target: number; fees: number; balance: number }
export interface GroupRow { name: string; currency: Currency; hands: number; round: string; pot: number; contributions: number; payouts: number; fees: number }
export interface TxRow { date: string; receipt: string; person: string; account: string; type: Transaction['type']; currency: Currency; amount: number; fee: number; effect: number; reversed: boolean }
export interface Report { period: Period; totals: Record<Currency, Totals>; sessions: SessionRow[]; members: MemberRow[]; groups: GroupRow[]; txs: TxRow[] }

const zero = (): Totals => ({ deposits: 0, withdrawals: 0, contributions: 0, payouts: 0, fees: 0, count: 0 });
export const txDate = (t: Transaction): string => haitiToday(Date.parse(t.occurred_at));
const inPeriod = (d: string, p: Period) => (!p.from || d >= p.from) && (!p.to || d <= p.to);

/**
 * Business report for a period (optionally one person). Period totals count only entries that were NOT reversed;
 * balances are "as of now" (the whole ledger), like a bank statement.
 */
export function buildReport(a: { period: Period; clientId?: string | null; clients: Client[]; sessions: TikaneSession[]; members: TikaneMember[]; groups: SabotayGroup[]; hands: SabotayHand[]; txs: Transaction[]; /** Kès Solidarite names (optional) */ funds?: { id: string; name: string }[]; /** Epay account numbers (optional) */ savs?: { id: string; account_no: string }[] }): Report {
  const rev = reversedIds(a.txs);
  const name = (id: string) => a.clients.find((c) => c.id === id)?.name ?? '';
  const mine = (t: Transaction) => !a.clientId || t.client_id === a.clientId;
  const period = a.txs.filter((t) => mine(t) && inPeriod(txDate(t), a.period));
  const live = period.filter((t) => t.type !== 'reversal' && !rev.has(t.id));
  const totals: Record<Currency, Totals> = { HTG: zero(), USD: zero() };
  for (const t of live) {
    const x = totals[t.currency]; x.count++;
    if (t.type === 'deposit') x.deposits += t.amount_cents;
    else if (t.type === 'withdrawal') x.withdrawals += t.amount_cents;
    else if (t.type === 'contribution') x.contributions += t.amount_cents;
    else if (t.type === 'payout') x.payouts += t.amount_cents;
    if (t.type === 'deposit' || t.type === 'payout') x.fees += t.fee_cents ?? 0;
  }
  const sum = (l: Transaction[], f: (t: Transaction) => number) => l.reduce((s, t) => s + f(t), 0);

  const members: MemberRow[] = [];
  const sessions: SessionRow[] = a.sessions.map((s) => {
    const ms = a.members.filter((m) => m.session_id === s.id && (!a.clientId || m.client_id === a.clientId));
    const lt = live.filter((t) => t.session_id === s.id);
    let complete = 0, bal = 0;
    for (const m of ms) {
      const done = activeDeposits(a.txs, s.id, m.client_id).length, b = balance(a.txs, s.id, m.client_id);
      if (done >= s.deposits_target) complete++;
      bal += b;
      members.push({ session: s.name, person: name(m.client_id), currency: s.currency, done, target: s.deposits_target, balance: b,
        fees: sum(activeDeposits(a.txs, s.id, m.client_id), (t) => t.fee_cents ?? 0) });
    }
    return { name: s.name, currency: s.currency, members: ms.length, target: s.deposits_target, complete, balance: bal,
      collected: sum(lt.filter((t) => t.type === 'deposit'), (t) => t.amount_cents),
      withdrawn: sum(lt.filter((t) => t.type === 'withdrawal'), (t) => t.amount_cents),
      fees: sum(lt.filter((t) => t.type === 'deposit'), (t) => t.fee_cents ?? 0) };
  }).filter((r) => !a.clientId || r.members > 0);

  const groups: GroupRow[] = a.groups.filter((g) => !a.clientId || a.hands.some((h) => h.group_id === g.id && h.client_id === a.clientId)).map((g) => {
    const hs = handsOf(a.hands, g.id), cur = currentCycle(a.hands, a.txs, g.id), lt = live.filter((t) => t.group_id === g.id);
    return { name: g.name, currency: g.currency, hands: hs.length, round: cur ? `${cur}/${hs.length}` : hs.length ? `${hs.length}/${hs.length} ✓` : '—', pot: pot(g, hs.length),
      contributions: sum(lt.filter((t) => t.type === 'contribution'), (t) => t.amount_cents),
      payouts: sum(lt.filter((t) => t.type === 'payout'), (t) => t.amount_cents),
      fees: sum(lt.filter((t) => t.type === 'payout'), (t) => t.fee_cents ?? 0) };
  });

  const account = (t: Transaction) => t.session_id ? a.sessions.find((s) => s.id === t.session_id)?.name ?? ''
    : t.group_id ? `${a.groups.find((g) => g.id === t.group_id)?.name ?? ''}${t.cycle ? ` #${t.cycle}` : ''}`
    : t.fund_id ? a.funds?.find((f) => f.id === t.fund_id)?.name ?? ''
    : t.sav_account_id ? a.savs?.find((s) => s.id === t.sav_account_id)?.account_no ?? '' : '';
  const txs: TxRow[] = [...period].sort((x, y) => x.occurred_at.localeCompare(y.occurred_at)).map((t) => ({
    date: txDate(t), receipt: t.receipt_no, person: name(t.client_id), account: account(t), type: t.type, currency: t.currency,
    amount: t.amount_cents, fee: t.fee_cents ?? 0, effect: t.effect_cents, reversed: rev.has(t.id) }));
  return { period: a.period, totals, sessions, members, groups, txs };
}

/** Haiti-date bounds of the current / previous month. */
export function monthBounds(today: string, back = 0): Period {
  const [y, m] = today.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 - back, 1)), last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  return { from: iso(d), to: iso(last) };
}
