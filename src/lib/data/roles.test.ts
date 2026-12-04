import { describe, it, expect } from 'vitest';
import { allow, RepoError, type Ctx } from './repo';

const c = (role?: Ctx['role']) => ({ role } as Ctx);
const code = (fn: () => void) => { try { fn(); return null; } catch (e) { return (e as RepoError).code; } };

describe('separation of duties (same rules as the database role_gate)', () => {
  it('owner and manager do everything', () => {
    for (const r of [undefined, 'owner', 'manager'] as const) { expect(code(() => allow(c(r)))).toBeNull(); expect(code(() => allow(c(r), 'boss'))).toBeNull(); }
  });
  it('an agent brings money in but never takes it out', () => {
    expect(code(() => allow(c('agent')))).toBeNull();
    expect(code(() => allow(c('agent'), 'boss'))).toBe('role_forbidden');
  });
  it('a viewer writes nothing', () => {
    expect(code(() => allow(c('viewer')))).toBe('role_forbidden');
    expect(code(() => allow(c('viewer'), 'boss'))).toBe('role_forbidden');
  });
});
