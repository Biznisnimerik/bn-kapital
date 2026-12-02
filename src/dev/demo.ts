/**
 * DEV ONLY (`npm run dev`, then open /?demo): signed-in demo with sample data, to review every screen
 * without a real account. Never bundled in production: main.ts imports it behind import.meta.env.DEV.
 */
import { auth } from '../lib/state/auth.svelte';
import { lock } from '../lib/state/lock.svelte';
import { BnkDB } from '../lib/data/db';
import { addClient, addHands, addMember, createGroup, createSession, recordContribution, recordDeposit, recordPayout, type Ctx } from '../lib/data/repo';

export async function startDemo(): Promise<void> {
  const db = new BnkDB(`bnk-demo-${Date.now()}`);
  const ctx: Ctx = { db, workspaceId: 'demo', userId: 'demo', writable: () => true, isOnline: () => true, offlineAllowed: true, kick: () => {} };
  const names = ['Rose-Merline Pierre-Louis', 'Jean Baptiste', 'Marie Ange Dorvil', 'Wilner Joseph', 'Nadège Alexis', 'Frantz Saint-Fleur'];
  const people = [];
  for (const n of names) people.push(await addClient(ctx, { name: n, phone: '+509 3700 0000' }));
  const s = await createSession(ctx, { name: 'Kanè Desanm', kind: 'fixed', base_cents: 25000, currency: 'HTG', deposits_target: 31, frequency: 'daily', frequency_days: null, start_date: '2026-11-20', end_date: null, withdrawal_policy: 'completed', withdrawal_date: null, rules: 'Depo chak jou anvan 6è aswè.\nPremye depo a se frè òganizatè a.', fee_kind: 'deposits', fee_value: 1 });
  for (const p of people.slice(0, 4)) { await addMember(ctx, s.id, p.id); for (let i = 0; i < 3 + (p.name.length % 5); i++) await recordDeposit(ctx, s.id, p.id); }
  const g = await createGroup(ctx, { name: 'Sòl Machann Mache', amount_cents: 100000, currency: 'HTG', frequency: 'weekly', frequency_days: null, start_date: '2026-11-15', end_date: null, rules: 'Chak samdi.', fee_kind: 'percent', fee_value: 500 });
  for (const p of people.slice(1, 6)) await addHands(ctx, g.id, p.id, 1);
  const hs = await db.hands.where('group_id').equals(g.id).sortBy('position');
  for (const h of hs) await recordContribution(ctx, g.id, h.id);
  await recordPayout(ctx, g.id);
  for (const h of hs.slice(0, 3)) await recordContribution(ctx, g.id, h.id);
  await db.transactions.toCollection().modify({ sync: 'synced' });

  auth.init = async () => {
    auth.db = db;
    auth.session = { user: { id: 'demo' } } as never;
    auth.workspace = { id: 'demo', owner_id: 'demo', business_name: 'Kay Maryz Sèvis', plan: 'plus', trial_ends_at: new Date().toISOString(), plan_expires_at: new Date(Date.now() + 40 * 864e5).toISOString(), receipt_seq: 0, created_at: '' };
    auth.plan = { code: 'plus', name: 'Plus', price_htg: 500, max_tikane_month: 5, max_sabotay_month: 5, offline_enabled: true, participant_links: true };
    lock.attach('demo');
    auth.ready = true;
  };
}
