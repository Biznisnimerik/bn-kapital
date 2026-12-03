import type { Currency, SabotayGroup, TikaneSession, Transaction } from './types';
import { reversedIds } from './ledger';
import { haitiToday } from './dates';

/** Organizer income = fees kept on deposits (Ti Kane) and on payouts (Sabotay), entries not reversed. */
export interface MonthPoint { month: string; tk: number; sb: number; collected: number }
export interface Slice { id: string; label: string; kind: 'tk' | 'sb' | 'other'; value: number }

const monthOf = (t: Transaction) => haitiToday(Date.parse(t.occurred_at)).slice(0, 7);
export function lastMonths(today: string, n: number): string[] {
  const [y, m] = today.split('-').map(Number), out: string[] = [];
  for (let k = n - 1; k >= 0; k--) { const d = new Date(Date.UTC(y, m - 1 - k, 1)); out.push(d.toISOString().slice(0, 7)); }
  return out;
}

export function monthlyRevenue(txs: Transaction[], currency: Currency, months: string[]): MonthPoint[] {
  const rev = reversedIds(txs), by = new Map(months.map((m) => [m, { month: m, tk: 0, sb: 0, collected: 0 }]));
  for (const t of txs) {
    if (t.currency !== currency || t.type === 'reversal' || rev.has(t.id)) continue;
    const p = by.get(monthOf(t)); if (!p) continue;
    if (t.type === 'deposit') { p.tk += t.fee_cents ?? 0; p.collected += t.amount_cents; }
    else if (t.type === 'payout') p.sb += t.fee_cents ?? 0;
    else if (t.type === 'contribution') p.collected += t.amount_cents;
  }
  return months.map((m) => by.get(m) as MonthPoint);
}

/** Revenue share by account over the given months: the 5 biggest, the rest folded into "other" (never a 6th hue). */
export function revenueByAccount(txs: Transaction[], currency: Currency, months: string[], sessions: TikaneSession[], groups: SabotayGroup[], otherLabel: string): Slice[] {
  const rev = reversedIds(txs), set = new Set(months), sums = new Map<string, Slice>();
  for (const t of txs) {
    if (t.currency !== currency || rev.has(t.id) || !(t.fee_cents ?? 0) || !set.has(monthOf(t))) continue;
    const id = t.session_id ?? t.group_id; if (!id) continue;
    const s = sums.get(id) ?? { id, kind: t.session_id ? 'tk' : 'sb', value: 0,
      label: t.session_id ? sessions.find((x) => x.id === id)?.name ?? '·' : groups.find((x) => x.id === id)?.name ?? '·' } as Slice;
    s.value += t.fee_cents ?? 0; sums.set(id, s);
  }
  const all = [...sums.values()].sort((a, b) => b.value - a.value);
  if (all.length <= 5) return all;
  return [...all.slice(0, 5), { id: 'other', label: otherLabel, kind: 'other', value: all.slice(5).reduce((a, s) => a + s.value, 0) }];
}
