import type { Client, SabotayGroup, SabotayHand, TikaneMember, TikaneSession, Transaction } from './types';
import { activeDeposits } from './ledger';
import { nextDueDate } from './tikane';
import { contributedHands, currentCycle, dueDate, handsOf } from './sabotay';

export interface DueEvent {
  date: string; kind: 'deposit' | 'round'; late: boolean;
  person: string; label: string; n: number; total: number; href: string;
}
/** Dates to watch: each member's NEXT Ti Kane deposit, and every remaining Sabotay round (who receives when). */
export function dueEvents(a: { sessions: TikaneSession[]; members: TikaneMember[]; clients: Client[]; txs: Transaction[]; groups: SabotayGroup[]; hands: SabotayHand[]; today: string }): DueEvent[] {
  const out: DueEvent[] = [];
  for (const s of a.sessions) {
    if (s.end_date && a.today > s.end_date) continue;
    for (const m of a.members.filter((x) => x.session_id === s.id)) {
      const c = a.clients.find((x) => x.id === m.client_id); if (!c) continue;
      const made = activeDeposits(a.txs, s.id, c.id).length;
      if (made >= s.deposits_target) continue;
      const date = nextDueDate(s, made);
      out.push({ date, kind: 'deposit', late: date < a.today, person: c.name, label: s.name, n: made + 1, total: s.deposits_target, href: `/tikane/${s.id}` });
    }
  }
  for (const g of a.groups) {
    if (g.end_date && a.today > g.end_date) continue;
    const hs = handsOf(a.hands, g.id), cur = currentCycle(a.hands, a.txs, g.id);
    if (cur == null) continue;
    for (let r = cur; r <= hs.length; r++) {
      const who = a.clients.find((x) => x.id === hs[r - 1].client_id), date = dueDate(g, r);
      out.push({ date, kind: 'round', late: r === cur && date < a.today, person: who?.name ?? '', label: g.name, n: r, total: hs.length, href: `/sabotay/${g.id}` });
    }
  }
  return out.sort((x, y) => x.date.localeCompare(y.date));
}
export const groupByDate = <T extends { date: string }>(items: T[]): Map<string, T[]> => {
  const m = new Map<string, T[]>();
  for (const i of items) { const l = m.get(i.date); if (l) l.push(i); else m.set(i.date, [i]); }
  return m;
};
export const daysInMonth = (y: number, m0: number): number => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
export const firstWeekday = (y: number, m0: number): number => new Date(Date.UTC(y, m0, 1)).getUTCDay();
