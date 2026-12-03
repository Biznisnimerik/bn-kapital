import type { ModuleCode, PlanRow, Workspace } from './types';

/** The six BN Kapital modules, in menu order. `ready: false` = shown as "coming soon", never selectable (no fake feature). */
export const MODULES: { code: ModuleCode; ready: boolean }[] = [
  { code: 'tikane', ready: true },
  { code: 'sabotay', ready: true },
  { code: 'solidarite', ready: true },
  { code: 'kredi', ready: false },
  { code: 'epay', ready: false },
  { code: 'ekonomi', ready: false }
];
export const AVAILABLE: ModuleCode[] = MODULES.filter((m) => m.ready).map((m) => m.code);

/** Businesses created before the menu existed run Ti Kane + Sabotay. */
export const modulesOf = (ws: Workspace | null | undefined): ModuleCode[] => ws?.modules ?? ['tikane', 'sabotay'];
export const hasModule = (ws: Workspace | null | undefined, m: ModuleCode): boolean => modulesOf(ws).includes(m);

/** Same rule as SQL set_modules(): trial = every module, paid plan = its limit; keeping (or reducing) what is already on is always allowed. */
export function maxModules(ws: Workspace, plan: PlanRow | null): number {
  if (ws.plan === 'free') return 6;
  return plan?.max_modules ?? 6;
}
export function canChoose(ws: Workspace, plan: PlanRow | null, next: ModuleCode[]): { ok: true } | { ok: false; error: 'invalid_input' | 'modules_limit' } {
  const set = [...new Set(next)];
  if (!set.length || set.some((m) => !AVAILABLE.includes(m))) return { ok: false, error: 'invalid_input' };
  const cur = ws.modules ?? [];
  if (set.length > maxModules(ws, plan) && !set.every((m) => cur.includes(m))) return { ok: false, error: 'modules_limit' };
  return { ok: true };
}
