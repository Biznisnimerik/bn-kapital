import type { PlanRow, Workspace } from './types';
export const GRACE_DAYS = 7;
/** Mirrors SQL ws_is_writable(): trial for free, expiry + grace for paid plans. */
export function isWritable(ws: Workspace, now: number = Date.now()): boolean {
  if (ws.suspended) return false;                       // suspended by the platform admin
  if (ws.plan === 'free') return now < Date.parse(ws.trial_ends_at);
  if (!ws.plan_expires_at) return false;
  return now < Date.parse(ws.plan_expires_at) + GRACE_DAYS * 864e5;
}
export const trialDaysLeft = (ws: Workspace, now: number = Date.now()): number =>
  Math.max(0, Math.ceil((Date.parse(ws.trial_ends_at) - now) / 864e5));
export const remainingQuota = (plan: PlanRow, createdThisMonth: number): number => Math.max(0, plan.max_tikane_month - createdThisMonth);
