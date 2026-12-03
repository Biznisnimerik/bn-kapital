import type { ModuleCode, PlanRow, Workspace } from './types';

/** The six BN Kapital modules, in menu order. `ready: false` = shown as "coming soon", never selectable (no fake feature). */
export const MODULES: { code: ModuleCode; ready: boolean }[] = [
  { code: 'tikane', ready: true },
  { code: 'sabotay', ready: true },
  { code: 'solidarite', ready: true },
  { code: 'kredi', ready: true },
  { code: 'epay', ready: true },
  { code: 'ekonomi', ready: true }
];
export const AVAILABLE: ModuleCode[] = MODULES.filter((m) => m.ready).map((m) => m.code);

/** Businesses created before the menu existed run Ti Kane + Sabotay. */
export const modulesOf = (ws: Workspace | null | undefined): ModuleCode[] => ws?.modules ?? ['tikane', 'sabotay'];
/** The calendar sits in the bottom bar only while it is not crowded (more than 3 modules: it moves to a link on the home page). */
export const calendarInNav = (ws: Workspace | null | undefined): boolean => modulesOf(ws).length <= 3;
export const hasModule = (ws: Workspace | null | undefined, m: ModuleCode): boolean => modulesOf(ws).includes(m);

/** Same rules as SQL set_modules() (20261204090000): Free trial = 2 modules, Basic = 1, Pro = 3, Plus = all.
 *  Keeping modules already on is always allowed; a module that holds data (`used`) can never be removed. */
export const FREE_MODULES = 2;
export function maxModules(ws: Workspace, plan: PlanRow | null): number {
  if (plan && plan.code === ws.plan && plan.max_modules) return plan.max_modules;
  return ws.plan === 'free' ? FREE_MODULES : ws.plan === 'basic' ? 1 : ws.plan === 'pro' ? 3 : 6;
}
export function canChoose(ws: Workspace, plan: PlanRow | null, next: ModuleCode[], used: ModuleCode[] = []): { ok: true } | { ok: false; error: 'invalid_input' | 'modules_limit' | 'module_has_data' } {
  const set = [...new Set(next)];
  if (!set.length || set.some((m) => !AVAILABLE.includes(m))) return { ok: false, error: 'invalid_input' };
  if (used.some((m) => !set.includes(m))) return { ok: false, error: 'module_has_data' };
  const cur = ws.modules ?? [];
  if (set.length > maxModules(ws, plan) && !set.every((m) => cur.includes(m))) return { ok: false, error: 'modules_limit' };
  return { ok: true };
}
