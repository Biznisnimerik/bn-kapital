import { auth } from './auth.svelte';
import { sync } from './sync.svelte';
import { ui } from './ui.svelte';
import { isWritable } from '../domain/plans';
import type { Ctx } from '../data/repo';

/** Everything a write needs, taken from the current session. Writes are refused by the same rules the server enforces. */
export function ctx(): Ctx {
  const ws = auth.workspace, db = auth.db, s = auth.session;
  if (!ws || !db || !s) throw new Error('not_ready');
  return { db, workspaceId: ws.id, userId: s.user.id, writable: () => isWritable(ws), isOnline: () => ui.online, offlineAllowed: auth.plan?.offline_enabled ?? false, kick: sync.kick, role: auth.role };
}
