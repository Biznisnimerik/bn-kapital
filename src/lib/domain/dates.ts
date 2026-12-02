import type { Frequency } from './types';
export const HAITI_TZ = 'America/Port-au-Prince';
export interface Parts { year: number; month: number; day: number; hour: number; minute: number; second: number }
export function haitiParts(now: Date | number = new Date()): Parts {
  const o: Record<string, number> = {};
  new Intl.DateTimeFormat('en-US', { timeZone: HAITI_TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(now).forEach((p) => { if (p.type !== 'literal') o[p.type] = +p.value; });
  return o as unknown as Parts;
}
const z2 = (n: number) => String(n).padStart(2, '0');
export const isoDate = (y: number, m0: number, d: number) => `${y}-${z2(m0 + 1)}-${z2(d)}`;
/** YYYY-MM-DD in Haiti time */
export function haitiToday(now: Date | number = new Date()): string { const p = haitiParts(now); return isoDate(p.year, p.month - 1, p.day); }
export const haitiMonth = (now: Date | number): string => haitiToday(now).slice(0, 7);
export const formatDate = (iso: string) => iso.split('-').reverse().join('/');
export const isValidDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
/** Start date + k periods. Monthly keeps the day of month, clamped (31 Jan + 1 month = 28 Feb). */
export function addPeriod(start: string, k: number, freq: Frequency, customDays?: number | null): string {
  const [y, m, d] = start.split('-').map(Number);
  if (freq === 'monthly') {
    const t = m - 1 + k, yy = y + Math.floor(t / 12), mm = ((t % 12) + 12) % 12;
    const dim = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
    return isoDate(yy, mm, Math.min(d, dim));
  }
  const step = freq === 'daily' ? 1 : freq === 'weekly' ? 7 : (customDays || 1);
  const dt = new Date(Date.UTC(y, m - 1, d + k * step));
  return isoDate(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
}
