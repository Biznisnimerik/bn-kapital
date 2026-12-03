import { supabase } from '../../lib/supabase';
import { ui, locale, errText } from '../../lib/state/ui.svelte';
import { deliver } from '../../lib/export/download';
import { a } from './i18n';

export type PlanCode = 'free' | 'basic' | 'pro' | 'plus';
export interface Stats {
  generated_at: string; businesses: number; by_plan: Partial<Record<PlanCode, number>>; active_paid: number; grace: number; expired_paid: number;
  expiring_7d: number; trial_running: number; trial_ending_3d: number; trial_over: number; suspended: number; new_this_month: number; new_last_month: number;
  ever_paid: number; active_7d: number; active_30d: number; clients: number; tikane: number; sabotay: number; transactions: number; tx_this_month: number; tx_last_month: number;
  volume: Record<string, number>; volume_month: Record<string, number>; fees: Record<string, number>; pending_payments: number; pending_htg: number;
  revenue_month_htg: number; revenue_last_month_htg: number; revenue_total_htg: number; active_methods: number;
  months: { month: string; signups: number; revenue_htg: number; transactions: number }[];
  days: { day: string; transactions: number; active: number; signups: number }[];
  top: { id: string; name: string; plan: PlanCode; transactions: number }[];
}

/** Error raised when the database does not have the admin-console migration yet (function missing). */
export class MissingMigration extends Error { constructor() { super('needs_migration'); } }

/** Call an admin RPC; throws a readable error. */
export async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    console.error(fn, error);
    if (error.code === 'PGRST202' || error.code === '42883') throw new MissingMigration();
    throw error;
  }
  return data as T;
}
export const errMsg = (e: unknown) => (e instanceof MissingMigration ? a('needs_migration') : errText(e));

const nf = (max = 0) => new Intl.NumberFormat(locale(), { maximumFractionDigits: max });
/** thin spaces so amounts never wrap */
export const num = (n: number | null | undefined, max = 0) => nf(max).format(Number(n ?? 0)).replace(/\s/g, ' ');
export const htg = (n: number | null | undefined) => `${num(n)} HTG`;
export const cents = (c: number | null | undefined, cur: string) => `${num(Number(c ?? 0) / 100)} ${cur}`;
export const compact = (n: number) => new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(n);
export const pct = (x: number, total: number) => (total > 0 ? Math.round((x / total) * 100) : 0);
export const delta = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 100) : now > 0 ? 100 : 0);

export const date = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Port-au-Prince' }) : '·');
export const dateTime = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Port-au-Prince' }) : '·');
export const monthLabel = (ym: string) => new Date(`${ym.slice(0, 7)}-15T12:00:00`).toLocaleDateString(locale(), { month: 'short', year: '2-digit' });
export const dayLabel = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
/** "3 days ago", "in 5 days" */
export function rel(iso: string | null | undefined): string {
  if (!iso) return a('b_never');
  const s = (Date.parse(iso) - Date.now()) / 1000, r = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' });
  const abs = Math.abs(s);
  if (abs < 3600) return r.format(Math.round(s / 60), 'minute');
  if (abs < 86400) return r.format(Math.round(s / 3600), 'hour');
  if (abs < 86400 * 60) return r.format(Math.round(s / 86400), 'day');
  return r.format(Math.round(s / (86400 * 30.4)), 'month');
}
/** end of that day, Haiti time, as ISO */
export const endOfDay = (d: string) => new Date(`${d}T23:59:59-05:00`).toISOString();
export const iso10 = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/Port-au-Prince' }) : '');
export const plusDays = (from: string | null, n: number) => {
  const base = from && Date.parse(from) > Date.now() ? Date.parse(from) : Date.now();
  return new Date(base + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Port-au-Prince' });
};

export type WsStatus = 'trial' | 'trial_over' | 'paid' | 'grace' | 'expired' | 'suspended';
export function wsStatus(w: { suspended: boolean; plan: string; trial_ends_at: string; plan_expires_at: string | null }): WsStatus {
  const now = Date.now();
  if (w.suspended) return 'suspended';
  if (w.plan === 'free') return Date.parse(w.trial_ends_at) > now ? 'trial' : 'trial_over';
  const e = w.plan_expires_at ? Date.parse(w.plan_expires_at) : 0;
  return e > now ? 'paid' : e > now - 7 * 864e5 ? 'grace' : 'expired';
}

export async function exportCsv(name: string, header: string[], rows: (string | number | null | undefined)[][]) {
  const esc = (v: string | number | null | undefined) => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = '﻿' + [header, ...rows, [], ["Biznis Nimerik Kapital · www.biznimerik.com"]].map((r) => r.map(esc).join(',')).join('\r\n');
  try { await deliver(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${name}-${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv'); }
  catch (e) { ui.say(errText(e)); }
}

/** platform numbers shared by the shell (badges, alerts) and the dashboard */
class AdminData {
  stats = $state.raw<Stats | null>(null);
  error = $state('');
  loading = $state(false);
  async load() {
    this.loading = true; this.error = '';
    try { this.stats = await rpc<Stats>('admin_stats'); }
    catch (e) { this.error = errMsg(e); }
    finally { this.loading = false; }
  }
}
export const adminData = new AdminData();
